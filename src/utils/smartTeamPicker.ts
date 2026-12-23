import { Player } from '@/hooks/useGameManager';
import { STALE_WAITING_MS } from '@/utils/formatElapsed';
import type { PairHistory } from '@/utils/pairHistory';

// Fisher-Yates shuffle
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 팀 뽑기에서 고를 수 있는 선수. 쉬는(active) 선수 + (includePlaying이면) 아직 대기 게임에 없는 게임중 선수.
 * 직접 선택 목록과 랜덤 채우기가 같은 기준을 쓰도록 한 곳에 둔다.
 */
export function getPickCandidates(players: Player[], includePlaying: boolean, queuedPlayerIds: Set<string>): Player[] {
  return players.filter(
    (p) => p.status === 'active' || (includePlaying && p.status === 'playing' && !queuedPlayerIds.has(p.id)),
  );
}

/**
 * fixed(필수 포함)는 그대로 넣고 남은 자리를 candidates에서 무작위로 채워 4명을 돌려준다. 자리 순서도 섞는다.
 * fixed가 0명이면 완전 랜덤, 4명이면 채울 게 없다. 조건을 못 맞추면 Error를 던진다.
 */
export function fillRandomTeam(candidates: Player[], fixed: Player[]): [Player, Player, Player, Player] {
  if (fixed.length > 4) {
    throw new Error('필수 포함 선수는 최대 4명까지 가능합니다');
  }
  if (candidates.length < 4) {
    throw new Error('최소 4명의 선수가 필요합니다');
  }
  const fixedIds = new Set(fixed.map((p) => p.id));
  const rest = shuffleArray(candidates.filter((p) => !fixedIds.has(p.id)));
  const team = shuffleArray([...fixed, ...rest.slice(0, 4 - fixed.length)]);
  if (team.length < 4) {
    throw new Error('최소 4명의 선수가 필요합니다');
  }
  return [team[0], team[1], team[2], team[3]];
}

/** 후보 우선순위용 대기 시작 시각. 유효하지 않거나 12시간 넘게 남은 값이면 null. */
export function validWaitingMs(waitingSince: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!waitingSince) return null;
  const t = new Date(waitingSince).getTime();
  if (Number.isNaN(t) || nowMs - t >= STALE_WAITING_MS) return null;
  return t;
}

function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const cur: T[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      cur.push(items[i]);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/**
 * 추천 채우기. fixed는 그대로 넣고, 오래 기다린 선수를 우선하면서 서로 같이 친 적이 적은 조합으로 남는 자리를 채운다.
 * 후보를 우선순위(대기 오래된 active → 대기 정보 없는 active → 게임중)로 줄 세운 뒤 앞쪽 need+3명 안에서 전수 비교한다.
 */
export function fillRecommendedTeam(
  candidates: Player[],
  fixed: Player[],
  history: PairHistory,
  nowMs: number = Date.now(),
): [Player, Player, Player, Player] {
  if (fixed.length > 4) {
    throw new Error('필수 포함 선수는 최대 4명까지 가능합니다');
  }
  if (candidates.length < 4) {
    throw new Error('최소 4명의 선수가 필요합니다');
  }
  const fixedIds = new Set(fixed.map((p) => p.id));
  const need = 4 - fixed.length;
  const tier = (p: Player) => (p.status === 'playing' ? 2 : validWaitingMs(p.waitingSince, nowMs) !== null ? 0 : 1);
  const pool = candidates
    .filter((p) => !fixedIds.has(p.id))
    .map((p) => ({ p, tier: tier(p), t: validWaitingMs(p.waitingSince, nowMs) ?? 0, r: Math.random() }))
    .sort((a, b) => a.tier - b.tier || a.t - b.t || a.r - b.r)
    .map((x) => x.p);
  if (pool.length < need) {
    throw new Error('최소 4명의 선수가 필요합니다');
  }

  const rank = new Map(pool.map((p, i) => [p.id, i]));
  const windowed = pool.slice(0, Math.min(pool.length, need + 3));
  const scoreOf = (members: Player[]) => {
    let score = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const t = history.together(members[i].id, members[j].id);
        score += t * t * 10 + (history.lastTogether(members[i].id, members[j].id) ? 100 : 0);
      }
    }
    // 대기 순위 한 칸(12) > 같은 게임 1번(10): 한 번 겹친 정도로는 대기 순서를 건너뛰지 않고,
    // 여러 번 겹치거나(2번 = 40) 직전 게임을 같이 쳤을 때(100)만 덜 기다린 사람으로 바꾼다.
    members.forEach((m) => {
      score += (rank.get(m.id) ?? 0) * 12;
    });
    return score;
  };

  let best: Player[] = [];
  let bestScore = Number.POSITIVE_INFINITY;
  let ties = 0;
  combinations(windowed, need).forEach((combo) => {
    const members = [...fixed, ...combo];
    const s = scoreOf(members);
    if (s < bestScore) {
      bestScore = s;
      best = members;
      ties = 1;
    } else if (s === bestScore) {
      ties++;
      if (Math.random() < 1 / ties) best = members;
    }
  });

  // 3가지 편 가르기 중 같은 편 짝 횟수 합이 가장 적은 것
  const [m0, m1, m2, m3] = best;
  const splits: [Player, Player, Player, Player][] = [
    [m0, m1, m2, m3],
    [m0, m2, m1, m3],
    [m0, m3, m1, m2],
  ];
  let bestSplit = splits[0];
  let bestSplitScore = Number.POSITIVE_INFINITY;
  let splitTies = 0;
  splits.forEach((sp) => {
    const s = history.partner(sp[0].id, sp[1].id) + history.partner(sp[2].id, sp[3].id);
    if (s < bestSplitScore) {
      bestSplitScore = s;
      bestSplit = sp;
      splitTies = 1;
    } else if (s === bestSplitScore) {
      splitTies++;
      if (Math.random() < 1 / splitTies) bestSplit = sp;
    }
  });
  // 편 안의 좌우 순서는 의미가 없어 섞는다
  const [a0, a1, b0, b1] = bestSplit;
  const left = Math.random() < 0.5 ? [a0, a1] : [a1, a0];
  const right = Math.random() < 0.5 ? [b0, b1] : [b1, b0];
  const swap = Math.random() < 0.5;
  const [x, y] = swap ? [right, left] : [left, right];
  return [x[0], x[1], y[0], y[1]];
}
