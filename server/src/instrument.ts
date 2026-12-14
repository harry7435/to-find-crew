// main.ts의 맨 첫 줄에서 import해야 Sentry가 다른 모듈보다 먼저 계측한다.
import * as Sentry from '@sentry/nestjs';

Sentry.init({
  // DSN이 비어 있으면 SDK가 꺼진다(로컬 개발).
  dsn: process.env.SENTRY_DSN || undefined,
  environment: process.env.NODE_ENV ?? 'development',
});
