import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const withPWA = require('next-pwa')({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  // Sentry가 업로드 후 클라이언트 소스맵을 삭제하므로 프리캐시 목록에서 빼야 SW 설치가 404로 실패하지 않는다
  buildExcludes: [/\.map$/],
});

// NEST_API_URL이 있을 때만 Nest 서버로 넘긴다. 비우면 기존 Next 라우트가 그대로 응답하므로 롤백 스위치로 쓴다.
// 같은 출처 rewrite라 브라우저의 Supabase 쿠키가 그대로 Nest까지 전달된다.
const NEST_API_URL = process.env.NEST_API_URL?.replace(/\/+$/, '');

const nextConfig: NextConfig = {
  async rewrites() {
    if (!NEST_API_URL) return [];
    // 배열로 반환하면 afterFiles라서 같은 경로의 기존 route.ts가 먼저 응답하고 rewrite는 적용되지 않는다.
    // 기존 라우트 파일을 남겨둔 채로 Nest가 가로채야 하므로 beforeFiles에 둔다.
    return {
      beforeFiles: [
        {
          source: '/api/badminton/sessions/my-sessions',
          destination: `${NEST_API_URL}/api/badminton/sessions/my-sessions`,
        },
        {
          source: '/api/badminton/sessions/leave',
          destination: `${NEST_API_URL}/api/badminton/sessions/leave`,
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default withSentryConfig(withPWA(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // 광고 차단기가 sentry.io 요청을 막지 않도록 같은 출처로 우회한다
  tunnelRoute: '/monitoring',
  silent: !process.env.CI,
  widenClientFileUpload: true,
  suppressOnRouterTransitionStartWarning: true,
});
