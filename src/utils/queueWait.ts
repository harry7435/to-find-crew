import type { Player } from '@/hooks/useGameManager';
import { STALE_WAITING_MS } from '@/utils/formatElapsed';

/**
 * 대기열 항목 멤버 중 가장 오래 쉰 사람의 waitingSince(가장 이른 시각)를 돌려준다.
 * 코트에서 게임중인 멤버(다음 대기로 들어간 경우)와 waitingSince가 없는 멤버는 제외한다.
 * 해당하는 멤버가 없으면 null.
 */
export function getLongestRestSince(
  playerIds: readonly string[],
  getPlayer: (id: string) => Pick<Player, 'status' | 'waitingSince'>,
): string | null {
  let best: string | null = null;
  let bestMs = Infinity;
  for (const id of playerIds) {
    const p = getPlayer(id);
    if (p.status === 'playing' || !p.waitingSince) continue;
    const ms = new Date(p.waitingSince).getTime();
    // 지난 모임에서 남은 오래된 값은 후보에서 뺀다 (formatWaiting이 어차피 숨기는 값이라 배지 전체가 사라지는 걸 막는다)
    if (Number.isNaN(ms) || Date.now() - ms >= STALE_WAITING_MS) continue;
    if (ms < bestMs) {
      bestMs = ms;
      best = p.waitingSince;
    }
  }
  return best;
}
