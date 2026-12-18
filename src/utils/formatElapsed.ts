export function formatElapsed(fromIso: string | null | undefined, nowMs: number = Date.now()): string | null {
  if (!fromIso) return null;
  const fromMs = new Date(fromIso).getTime();
  if (Number.isNaN(fromMs)) return null;
  const diffMs = nowMs - fromMs;
  if (diffMs < 0) return '방금';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 0) return `${hours}시간`;
  return `${hours}시간 ${remainder}분`;
}

/** 이보다 오래된 waiting_since는 지난 모임에서 남은 값으로 본다. */
export const STALE_WAITING_MS = 12 * 60 * 60_000;

/** 대기 시간 표시용. 전날 등에서 남은 오래된 waiting_since(12시간 이상)는 의미가 없어 숨긴다. 게임 타이머에는 쓰지 않는다. */
export function formatWaiting(fromIso: string | null | undefined, nowMs: number = Date.now()): string | null {
  if (!fromIso) return null;
  const fromMs = new Date(fromIso).getTime();
  if (Number.isNaN(fromMs)) return null;
  if (nowMs - fromMs >= STALE_WAITING_MS) return null;
  return formatElapsed(fromIso, nowMs);
}
