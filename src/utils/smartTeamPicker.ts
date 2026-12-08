import { Player, GameRecord } from '@/hooks/useGameManager';

interface PlayerWithStats {
  player: Player;
  gameCount: number;
  partners: Set<string>; // IDs of players they've played with
}

interface TeamPair {
  teamA: [Player, Player];
  teamB: [Player, Player];
  score: number; // Lower is better
}

// Fisher-Yates shuffle
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 두 선수가 함께 게임한 횟수 계산
function getPartnerCount(playerId1: string, playerId2: string, games: GameRecord[]): number {
  let count = 0;
  games.forEach((game) => {
    const [a0, a1, b0, b1] = game.players;

    if (
      (a0 === playerId1 && a1 === playerId2) ||
      (a1 === playerId1 && a0 === playerId2) ||
      (b0 === playerId1 && b1 === playerId2) ||
      (b1 === playerId1 && b0 === playerId2)
    ) {
      count++;
    }
  });
  return count;
}

// 선수별 통계 생성
function getPlayerStats(players: Player[], games: GameRecord[]): Map<string, PlayerWithStats> {
  const statsMap = new Map<string, PlayerWithStats>();

  players.forEach((player) => {
    const gameCount = games.filter((game) => game.players.includes(player.id)).length;

    const partners = new Set<string>();
    games.forEach((game) => {
      const [a0, a1, b0, b1] = game.players;
      if (a0 === player.id) partners.add(a1);
      if (a1 === player.id) partners.add(a0);
      if (b0 === player.id) partners.add(b1);
      if (b1 === player.id) partners.add(b0);
    });

    statsMap.set(player.id, {
      player,
      gameCount,
      partners,
    });
  });

  return statsMap;
}

// 팀 조합의 점수 계산 (낮을수록 좋음)
function calculateTeamScore(
  teamA: [Player, Player],
  teamB: [Player, Player],
  statsMap: Map<string, PlayerWithStats>,
  games: GameRecord[],
): number {
  let score = 0;

  // 1. 게임 수 편차 (게임을 적게 한 선수들이 우선)
  const gameCounts = [teamA[0], teamA[1], teamB[0], teamB[1]].map((p) => statsMap.get(p.id)?.gameCount || 0);
  const avgGames = gameCounts.reduce((a, b) => a + b, 0) / 4;
  const gameVariance = gameCounts.reduce((sum, count) => sum + Math.pow(count - avgGames, 2), 0);
  score += gameVariance * 10; // 게임 수 편차에 높은 가중치

  // 2. 파트너 중복 페널티 (같이 플레이한 적 있으면 높은 점수)
  const partnerPenalty = (p1: Player, p2: Player) => {
    const count = getPartnerCount(p1.id, p2.id, games);
    return count * count * 50; // 제곱으로 페널티 증가
  };

  score += partnerPenalty(teamA[0], teamA[1]); // Team A 페어
  score += partnerPenalty(teamB[0], teamB[1]); // Team B 페어

  // 3. 대전 상대 중복 페널티 (맞상대로 플레이한 적 있으면 페널티)
  games.forEach((game) => {
    const aIds = [teamA[0].id, teamA[1].id];
    const bIds = [teamB[0].id, teamB[1].id];
    const [ga0, ga1, gb0, gb1] = game.players;
    const gTeamA = [ga0, ga1];
    const gTeamB = [gb0, gb1];

    const isExactMatch =
      (gTeamA.every((id) => aIds.includes(id)) && gTeamB.every((id) => bIds.includes(id))) ||
      (gTeamA.every((id) => bIds.includes(id)) && gTeamB.every((id) => aIds.includes(id)));

    if (isExactMatch) {
      score += 100; // 정확히 같은 매치업이면 큰 페널티
    }
  });

  return score;
}

// 스마트 팀 매칭
export function smartTeamPicker(
  players: Player[],
  games: GameRecord[],
): { teamA: [Player, Player]; teamB: [Player, Player] } {
  // 활성 상태인 선수만 필터링
  const activePlayers = players.filter((p) => p.status === 'active');

  if (activePlayers.length < 4) {
    throw new Error('최소 4명의 활성 선수가 필요합니다');
  }

  const statsMap = getPlayerStats(activePlayers, games);

  // 게임 수가 적은 선수들에게 우선순위 부여
  const sortedByGames = [...activePlayers].sort((a, b) => {
    const aGames = statsMap.get(a.id)?.gameCount || 0;
    const bGames = statsMap.get(b.id)?.gameCount || 0;
    return aGames - bGames;
  });

  // 여러 조합 생성 및 평가
  const candidates: TeamPair[] = [];
  const numAttempts = Math.min(50, activePlayers.length * 2); // 최대 50개 조합 시도

  for (let i = 0; i < numAttempts; i++) {
    // 랜덤 셔플 (게임 수 적은 선수 우선 고려)
    let shuffled: Player[];
    if (i < 10) {
      // 처음 10개는 게임 수 적은 순서 기반
      shuffled = [...sortedByGames];
      if (i > 0) {
        // 약간의 랜덤성 추가
        for (let j = 4; j < shuffled.length; j++) {
          const randomIndex = 4 + Math.floor(Math.random() * (shuffled.length - 4));
          [shuffled[j], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[j]];
        }
      }
    } else {
      // 나머지는 완전 랜덤
      shuffled = shuffleArray(activePlayers);
    }

    const teamA: [Player, Player] = [shuffled[0], shuffled[1]];
    const teamB: [Player, Player] = [shuffled[2], shuffled[3]];

    const score = calculateTeamScore(teamA, teamB, statsMap, games);

    candidates.push({ teamA, teamB, score });
  }

  // 점수가 가장 낮은 조합 선택
  candidates.sort((a, b) => a.score - b.score);

  return {
    teamA: candidates[0].teamA,
    teamB: candidates[0].teamB,
  };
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
