import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface AuthedUser {
  userId: string;
}

export type AuthedRequest = Request & { user?: AuthedUser };

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthedUser => {
  const request = ctx.switchToHttp().getRequest<AuthedRequest>();
  // 가드를 거치지 않은 라우트에서 쓰면 개발 실수이므로 조용히 넘기지 않는다.
  if (!request.user) throw new Error('@CurrentUser() used on a route without SupabaseAuthGuard');
  return request.user;
});
