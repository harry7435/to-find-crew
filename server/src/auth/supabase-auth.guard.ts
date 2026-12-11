import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { combineChunks, parseCookieHeader, stringFromBase64URL } from '@supabase/ssr';
import { createClient, isAuthError, SupabaseClient } from '@supabase/supabase-js';
import { reportError } from '../monitoring';
import type { AuthedRequest } from './current-user.decorator';

const AUTH_COOKIE = /^(sb-.+-auth-token)(?:\.\d+)?$/;
const BASE64_PREFIX = 'base64-';

function unauthorized(): HttpException {
  // 기존 Next 라우트와 같은 본문 모양을 유지한다.
  return new HttpException({ error: 'Authentication required' }, 401);
}

/** 토큰 자체가 잘못된 경우(만료, 형식, 서명, Auth의 4xx)인지. 아니면 Auth 장애나 네트워크 실패로 본다. */
function isTokenRejection(error: unknown): boolean {
  if (isAuthError(error)) {
    // AuthRetryableFetchError(네트워크·5xx)는 status가 0이거나 5xx다.
    return typeof error.status === 'number' && error.status >= 400 && error.status < 500;
  }
  // auth-js의 validateExp는 AuthError가 아닌 plain Error를 던진다.
  return error instanceof Error && /^(JWT has expired|Missing exp claim)$/.test(error.message);
}

/**
 * Supabase 로그인 쿠키(@supabase/ssr 형식) 또는 Authorization: Bearer 토큰으로 사용자를 확인한다.
 *
 * 쿠키 경로에서 createServerClient().getUser()/getSession()을 쓰지 않는 이유: access token이 만료돼 있으면
 * 클라이언트가 refresh token을 소모해 토큰을 회전시키는데, Nest는 새 쿠키를 브라우저에 돌려줄 수 없다
 * (rewrite 뒤 API라 setAll이 의미 없다). 그러면 브라우저가 가진 refresh token이 무효가 되어 로그아웃될 수 있다.
 * 그래서 쿠키에서 access token만 꺼내 getClaims(jwt)로 검증만 하고, 만료면 401을 준다.
 * 갱신은 브라우저의 Supabase 클라이언트가 맡는다.
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly supabase: SupabaseClient;

  constructor(config: ConfigService) {
    this.supabase = createClient(
      config.getOrThrow<string>('SUPABASE_URL'),
      config.getOrThrow<string>('SUPABASE_ANON_KEY'),
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = this.extractBearer(request) ?? (await this.extractCookieToken(request));
    if (!token) throw unauthorized();

    // getClaims는 토큰 문제를 error로 돌려주기도 하고 throw하기도 한다(만료는 plain Error "JWT has expired").
    // 또 HS256 키이거나 JWKS에 없는 kid면 Supabase Auth를 네트워크로 부르므로, Auth 장애도 같은 경로로 올라온다.
    // 토큰 문제만 401로 바꾸고, 장애는 Sentry에 남긴 뒤 503으로 돌려준다(전부 401이면 장애가 "로그아웃됨"으로 가려진다).
    let userId: string | undefined;
    try {
      const { data, error } = await this.supabase.auth.getClaims(token);
      if (error) throw error;
      userId = data?.claims?.sub;
    } catch (cause) {
      if (!isTokenRejection(cause)) {
        reportError('[api] auth guard: Failed to verify token', cause, { route: request.url });
        throw new HttpException({ error: 'Authentication unavailable' }, 503);
      }
    }
    if (!userId) throw unauthorized();

    request.user = { userId };
    return true;
  }

  private extractBearer(request: AuthedRequest): string | null {
    const header = request.headers.authorization;
    if (!header) return null;
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : null;
  }

  private async extractCookieToken(request: AuthedRequest): Promise<string | null> {
    const cookies = parseCookieHeader(request.headers.cookie ?? '');
    const baseNames = new Set<string>();
    for (const { name } of cookies) {
      const match = AUTH_COOKIE.exec(name);
      if (match) baseNames.add(match[1]);
    }

    for (const baseName of baseNames) {
      // 큰 세션은 `<name>.0`, `<name>.1`…로 쪼개져 있다.
      const raw = await combineChunks(
        baseName,
        (chunkName) => cookies.find((c) => c.name === chunkName)?.value ?? null,
      );
      if (!raw) continue;
      try {
        const json = raw.startsWith(BASE64_PREFIX) ? stringFromBase64URL(raw.slice(BASE64_PREFIX.length)) : raw;
        const session = JSON.parse(json) as { access_token?: unknown };
        if (typeof session.access_token === 'string') return session.access_token;
      } catch {
        // 깨진 쿠키는 로그인 안 된 것으로 취급한다.
      }
    }
    return null;
  }
}
