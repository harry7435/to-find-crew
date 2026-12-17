import type { Player } from '@/hooks/useGameManager';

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
    if (Number.isNaN(ms)) continue;
    if (ms < bestMs) {
      bestMs = ms;
      best = p.waitingSince;
    }
  }
  return best;
}
