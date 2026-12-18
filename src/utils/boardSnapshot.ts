import type { Player, GameRecord, Court, QueueItem } from '@/hooks/useGameManager';
import type { CourtRow, BoardGameRow, BoardPlayerStateRow } from '@/types/badminton';

export const SKILL_LEVEL_FROM_NUMBER: Record<number, NonNullable<Player['skillLevel']>> = {
  0: 'E',
  1: 'D',
  2: 'C',
  3: 'B',
  4: 'A',
  5: 'S',
};

export const SKILL_LEVEL_TO_NUMBER: Record<NonNullable<Player['skillLevel']>, number> = {
  E: 0,
  D: 1,
  C: 2,
  B: 3,
  A: 4,
  S: 5,
};

export interface RawSessionParticipant {
  id: string;
  user: { name: string; gender?: string; skill_level?: number } | null;
}

export interface RawGuestParticipant {
  id: string;
  name: string;
  gender: string;
  skill_level: number;
  age_group: string;
  is_one_time?: boolean;
}

export interface RawParticipantOverride {
  session_participant_id: string;
  name: string | null;
  gender: string | null;
  skill_level: number | null;
  age_group: string | null;
}

function toPlayer(
  participantId: string,
  type: 'user' | 'guest',
  info: { name: string; gender?: string; skill_level?: number; age_group?: string; is_one_time?: boolean },
  state: BoardPlayerStateRow | undefined,
): Player {
  return {
    id: participantId,
    participantType: type,
    name: info.name,
    gender: info.gender === 'male' || info.gender === 'female' ? info.gender : undefined,
    skillLevel: info.skill_level !== undefined ? SKILL_LEVEL_FROM_NUMBER[info.skill_level] : undefined,
    ageGroup: info.age_group ? ((info.age_group === '60s' ? '60s+' : info.age_group) as Player['ageGroup']) : undefined,
    status: state?.player_status ?? 'resting',
    pinned: state?.pinned ?? false,
    attending: state?.attending ?? false,
    waitingSince: state?.waiting_since ?? null,
    ...(type === 'guest' && info.is_one_time ? { isOneTime: true } : {}),
  };
}

// 저장된 player_status는 여러 운영진의 동시 쓰기로 board_games와 어긋날 수 있다(큐에 없는데 queued 등).
// 게임 행이 진실이므로 playing > queued는 board_games에서 계산하고, 그 외에는 저장값을 쓴다.
// 게임이 받쳐주지 않는 저장된 playing/queued는 stale이므로 active로 되돌린다.
function deriveStatus(player: Player, playingIds: Set<string>, queuedIds: Set<string>): Player['status'] {
  if (playingIds.has(player.id)) return 'playing';
  if (queuedIds.has(player.id)) return 'queued';
  return player.status === 'playing' || player.status === 'queued' ? 'active' : player.status;
}

export interface BoardSnapshotInput {
  participants: RawSessionParticipant[];
  guests: RawGuestParticipant[];
  overrides: RawParticipantOverride[];
  states: BoardPlayerStateRow[];
  courtRows: CourtRow[];
  gameRows: BoardGameRow[];
}

export interface BoardSnapshot {
  players: Player[];
  courts: Court[];
  queue: QueueItem[];
  games: GameRecord[];
}

export function buildSnapshot({
  participants,
  guests,
  overrides,
  states,
  courtRows,
  gameRows,
}: BoardSnapshotInput): BoardSnapshot {
  const stateBySp = new Map(
    states.filter((s) => s.session_participant_id).map((s) => [s.session_participant_id as string, s]),
  );
  const stateByGp = new Map(
    states.filter((s) => s.guest_participant_id).map((s) => [s.guest_participant_id as string, s]),
  );
  const overrideBySp = new Map(overrides.map((o) => [o.session_participant_id, o]));

  const players: Player[] = [
    ...participants
      .filter((p) => p.user)
      .map((p) => {
        const override = overrideBySp.get(p.id);
        const info = {
          name: override?.name ?? p.user!.name,
          gender: override?.gender ?? p.user!.gender,
          skill_level: override?.skill_level ?? p.user!.skill_level,
          age_group: override?.age_group ?? undefined,
        };
        return toPlayer(p.id, 'user', info, stateBySp.get(p.id));
      }),
    ...guests.map((g) => toPlayer(g.id, 'guest', g, stateByGp.get(g.id))),
  ];

  const playingIds = new Set<string>();
  const queuedIds = new Set<string>();
  for (const g of gameRows) {
    if (g.status === 'playing') g.player_ids.forEach((id) => playingIds.add(id));
    else if (g.status === 'queued') g.player_ids.forEach((id) => queuedIds.add(id));
  }
  // 게임중 선수의 waiting_since는 저장돼 있어도 숨긴다. 배정 때 지우지 않고 보존해 두었다가(대기열로 되돌릴 때 이어 쓴다)
  // 화면에는 예전처럼 "대기 시각 없음"으로 보여, 대기 배지·정렬·최장 대기·관전 보드가 그대로 동작한다.
  const derivedPlayers = players.map((p) => {
    const status = deriveStatus(p, playingIds, queuedIds);
    return { ...p, status, waitingSince: status === 'playing' ? null : p.waitingSince };
  });

  const courts: Court[] = courtRows.map((c) => {
    const activeGame = gameRows.find((g) => g.court_id === c.id && g.status === 'playing');
    return {
      id: c.id,
      name: c.name,
      playerIds: activeGame ? activeGame.player_ids : null,
      gameStartedAt: activeGame?.started_at ?? null,
      gameId: activeGame?.id ?? null,
    };
  });

  const queue: QueueItem[] = gameRows
    .filter((g) => g.status === 'queued')
    .map((g) => ({ id: g.id, playerIds: g.player_ids, queuedAt: g.queued_at }))
    // queued_at은 대기 순서를 정하는 정렬 키다(moveQueueItem이 다시 쓴다). 조회에 ORDER가 없으므로 여기서 정렬한다.
    .sort((a, b) => {
      const diff = new Date(a.queuedAt).getTime() - new Date(b.queuedAt).getTime();
      if (diff !== 0) return diff;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  const games: GameRecord[] = gameRows
    .filter((g) => g.status === 'completed')
    .map((g) => ({ id: g.id, players: g.player_ids, confirmedAt: g.completed_at! }));

  return { players: derivedPlayers, courts, queue, games };
}
