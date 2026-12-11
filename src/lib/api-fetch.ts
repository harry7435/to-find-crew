import { supabase } from '@/lib/supabase';

/**
 * Nest로 옮긴(또는 옮길) API를 부를 때 쓰는 fetch.
 *
 * Nest는 쿠키의 access token을 검증만 하고 갱신하지 않는다(갱신하면 refresh token이 회전되는데 새 쿠키를
 * 브라우저에 돌려줄 수 없다). 그래서 쿠키만 믿으면 탭을 오래 열어뒀거나 다시 열었을 때 만료된 토큰이 가서 401이 난다.
 * getSession()은 만료된 토큰이면 먼저 갱신해서 돌려주므로, 그 토큰을 Authorization 헤더로 직접 보낸다.
 * 기존 Next 라우트는 Authorization 헤더를 무시하고 쿠키로 인증하니, rewrite를 꺼도 그대로 동작한다.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers = new Headers(init.headers);
  if (session?.access_token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.access_token}`);
  }
  return fetch(input, { ...init, headers });
}
