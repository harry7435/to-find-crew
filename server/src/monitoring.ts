import * as Sentry from '@sentry/nestjs';

export type MonitoringContext = Record<string, string | number | boolean | null | undefined>;

/**
 * throw를 따로 처리하는 곳(try/catch 후 500 응답 등)에서 Sentry에 보고한다.
 * 루트 src/lib/monitoring.ts의 reportError와 같은 의도다: message가 이슈 제목이자 그룹 기준이라
 * 같은 실패에는 같은 문자열을 쓰고, 원인은 cause로 붙인다.
 * Prisma 에러는 메시지에 쿼리 인자(사용자 id 등)가 섞일 수 있어 extra로 따로 싣지 않고 cause에만 둔다.
 */
export function reportError(message: string, cause: unknown, context: MonitoringContext = {}): void {
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(context)) {
      if (value !== undefined) scope.setTag(key, String(value));
    }
    scope.setFingerprint([message]);
    Sentry.captureException(new Error(message, { cause }));
  });
}
