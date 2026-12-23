import type { Court, GameRecord } from '@/hooks/useGameManager';

/**
 * 두 선수가 같은 게임에 속한 이력. 끝난 게임(games) + 지금 코트에서 진행 중인 게임을 센다.
 * 대기열(queued) 게임은 넣지 않는다 — 대기 중인 선수는 팀 뽑기 후보가 아니다.
 * 위치 0,1 = 한 편, 2,3 = 다른 편. 같은 편이면 짝, 아니면 상대로 센다.
 */
export interface PairHistory {
  /** 같은 게임에 속한 횟수(짝 + 상대) */
  together(a: string, b: string): number;
  partner(a: string, b: string): number;
  opponent(a: string, b: string): number;
  /** 두 선수 각자의 가장 최근 이력 게임이 같은 게임이면 true */
  lastTogether(a: string, b: string): boolean;
}

type FourIds = readonly [string, string, string, string];

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function buildPairHistory(games: GameRecord[], courts: Court[]): PairHistory {
  const partnerMap = new Map<string, number>();
  const opponentMap = new Map<string, number>();
  const lastGame = new Map<string, { time: number; ref: string }>();

  const add = (players: FourIds, time: number, ref: string, onCourt: boolean) => {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const sameSide = i < 2 === j < 2;
        const map = sameSide ? partnerMap : opponentMap;
        const key = pairKey(players[i], players[j]);
        map.set(key, (map.get(key) ?? 0) + 1);
      }
    }
    // 코트 위 게임은 항상 가장 최근으로 본다
    const t = onCourt ? Number.POSITIVE_INFINITY : time;
    players.forEach((id) => {
      const cur = lastGame.get(id);
      if (!cur || t >= cur.time) lastGame.set(id, { time: t, ref });
    });
  };

  // 체험판(useGameManager)은 코트 배정 때 이미 games에 기록을 넣고, 실시간 보드는 끝난 게임만 넣는다.
  // 같은 게임을 두 번 세지 않도록 games에 있는 코트 게임은 코트 쪽을 건너뛰고 "진행 중"으로만 표시한다.
  const onCourtGameIds = new Set(courts.flatMap((c) => (c.playerIds && c.gameId ? [c.gameId] : [])));
  const gameIds = new Set(games.map((g) => g.id));

  games.forEach((g) => {
    const t = new Date(g.confirmedAt).getTime();
    add(g.players, Number.isNaN(t) ? 0 : t, `g:${g.id}`, onCourtGameIds.has(g.id));
  });
  courts.forEach((c) => {
    if (!c.playerIds || (c.gameId && gameIds.has(c.gameId))) return;
    add(c.playerIds, 0, `c:${c.id}:${c.gameId ?? c.gameStartedAt ?? ''}`, true);
  });

  return {
    together: (a, b) => (partnerMap.get(pairKey(a, b)) ?? 0) + (opponentMap.get(pairKey(a, b)) ?? 0),
    partner: (a, b) => partnerMap.get(pairKey(a, b)) ?? 0,
    opponent: (a, b) => opponentMap.get(pairKey(a, b)) ?? 0,
    lastTogether: (a, b) => {
      const la = lastGame.get(a);
      const lb = lastGame.get(b);
      return !!la && !!lb && la.ref === lb.ref;
    },
  };
}
