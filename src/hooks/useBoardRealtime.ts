import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { createRealtimeStatusReporter, recordApiFailure, reportError } from '@/lib/monitoring';
import type { Player, GameRecord, Court, QueueItem } from '@/hooks/useGameManager';
import type { CourtRow, BoardGameRow, BoardPlayerStateRow } from '@/types/badminton';
import {
  buildSnapshot,
  SKILL_LEVEL_TO_NUMBER,
  type RawSessionParticipant,
  type RawGuestParticipant,
  type RawParticipantOverride,
} from '@/utils/boardSnapshot';

// 토스트 기본 노출 시간은 1초(components/ui/sonner.tsx)라 현장에서 실패를 놓치기 쉽다.
// 에러만 더 길게 띄운다.
const ERROR_TOAST_DURATION = 4000;
// realtime 이벤트마다 스냅샷을 다시 받으므로, 조회 실패 토스트는 id를 고정해 쌓이지 않게 한다.
const LOAD_ERROR_TOAST_ID = 'board-load-error';

function notifyError(message: string) {
  toast.error(message, { duration: ERROR_TOAST_DURATION });
}

type PlayerStateUpdates = Partial<
  Pick<BoardPlayerStateRow, 'attending' | 'player_status' | 'pinned' | 'waiting_since'>
>;

// 실패는 여기서 보고한다. 이 결과로 실패하는 fail() 호출은 cause 없이 불러 중복 보고를 막는다.
async function updatePlayerState(participantId: string, updates: PlayerStateUpdates): Promise<boolean> {
  const { error } = await supabase
    .from('board_player_state')
    .update(updates)
    .or(`session_participant_id.eq.${participantId},guest_participant_id.eq.${participantId}`);
  if (error) {
    reportError('선수 상태 저장에 실패했습니다', error, { participantId });
  }
  return !error;
}

async function updatePlayerStates(participantIds: string[], updates: PlayerStateUpdates): Promise<boolean> {
  const results = await Promise.all(participantIds.map((id) => updatePlayerState(id, updates)));
  return results.every(Boolean);
}

type BusyPlayers = { playing: Set<string>; queued: Set<string> };

// 주어진 선수 중 이미 게임중/대기 게임에 들어 있는 선수를 DB에서 찾는다. 다른 운영자가 방금 바꾼
// 상태까지 반영하려고 스냅샷이 아니라 쓰기 직전에 조회한다. excludeGameId는 지금 다루는 게임 자신을 뺀다.
async function fetchBusyPlayers(
  sessionId: string,
  playerIds: string[],
  excludeGameId?: string,
): Promise<{ busy: BusyPlayers; error: null } | { busy: null; error: unknown }> {
  let query = supabase
    .from('board_games')
    .select('id, status, player_ids')
    .eq('session_id', sessionId)
    .in('status', ['queued', 'playing'])
    .overlaps('player_ids', playerIds);
  if (excludeGameId) query = query.neq('id', excludeGameId);
  const { data, error } = await query;
  if (error) return { busy: null, error };
  const busy: BusyPlayers = { playing: new Set(), queued: new Set() };
  for (const game of data ?? []) {
    for (const id of game.player_ids as string[]) {
      if (playerIds.includes(id)) (game.status === 'playing' ? busy.playing : busy.queued).add(id);
    }
  }
  return { busy, error: null };
}

/**
 * 모든 쓰기 동작은 성공 여부(boolean)를 돌려준다. 실패하면 훅이 직접 에러 토스트를 띄우고
 * 스냅샷을 다시 받아 화면을 서버 상태에 맞추므로, 호출부는 true일 때만 성공 토스트를 띄우면 된다.
 *
 * 게임 1행 + 선수 여러 행을 고치는 동작은 트랜잭션이 아니라서 중간에 끊기면 일부만 반영될 수 있다.
 * 그래서 각 동작의 쓰기 순서는 "중간에 실패해도 같은 버튼을 다시 누르면 복구되는" 순서로 잡혀 있다.
 * 순서를 바꾸기 전에 docs/gotchas/game-manager-board-conventions.md를 볼 것.
 */
export function useBoardRealtime(sessionId: string) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [games, setGames] = useState<GameRecord[]>([]);
  const [courts, setCourts] = useState<Court[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const playersRef = useRef<Player[]>([]);
  playersRef.current = players;
  const namesOf = (ids: string[]) => ids.map((id) => playersRef.current.find((p) => p.id === id)?.name ?? '알 수 없음');

  const loadSnapshot = useCallback(async () => {
    const results = await Promise.all([
      supabase
        .from('session_participants')
        .select('id, user:users(name, gender, skill_level)')
        .eq('session_id', sessionId),
      supabase
        .from('guest_participants')
        .select('id, name, gender, skill_level, age_group, is_one_time')
        .eq('session_id', sessionId),
      supabase
        .from('session_participant_overrides')
        .select('session_participant_id, name, gender, skill_level, age_group')
        .eq('session_id', sessionId),
      supabase.from('board_player_state').select('*').eq('session_id', sessionId),
      supabase.from('courts').select('*').eq('session_id', sessionId).order('sort_order', { ascending: true }),
      supabase.from('board_games').select('*').eq('session_id', sessionId),
    ]);

    // 하나라도 조회에 실패하면 화면을 건드리지 않는다. 실패한 조회를 빈 배열로 취급하면
    // 네트워크가 잠깐 끊겼을 때 선수 전원이 사라지거나 미참석으로 보이고, 아래의 상태 행
    // 보충 INSERT가 이미 있는 행을 다시 넣으려 한다.
    if (results.some((result) => result.error)) {
      toast.error('보드를 불러오지 못했습니다. 네트워크 상태를 확인해주세요', {
        id: LOAD_ERROR_TOAST_ID,
        duration: ERROR_TOAST_DURATION,
      });
      return;
    }
    toast.dismiss(LOAD_ERROR_TOAST_ID);

    const [
      { data: sessionParticipants },
      { data: guestParticipants },
      { data: overrideRows },
      { data: stateRows },
      { data: courtRows },
      { data: gameRows },
    ] = results;

    const participants = (sessionParticipants ?? []) as unknown as RawSessionParticipant[];
    const guests = (guestParticipants ?? []) as RawGuestParticipant[];
    const overrides = (overrideRows ?? []) as RawParticipantOverride[];
    const existingStates = (stateRows ?? []) as BoardPlayerStateRow[];

    const existingSpIds = new Set(
      existingStates.filter((s) => s.session_participant_id).map((s) => s.session_participant_id as string),
    );
    const existingGpIds = new Set(
      existingStates.filter((s) => s.guest_participant_id).map((s) => s.guest_participant_id as string),
    );

    const missingInserts: Array<Record<string, unknown>> = [];
    participants.forEach((p) => {
      if (!existingSpIds.has(p.id)) {
        missingInserts.push({ session_id: sessionId, session_participant_id: p.id });
      }
    });
    guests.forEach((g) => {
      if (!existingGpIds.has(g.id)) {
        missingInserts.push({ session_id: sessionId, guest_participant_id: g.id });
      }
    });

    let allStates = existingStates;
    if (missingInserts.length > 0) {
      const { data: inserted } = await supabase.from('board_player_state').insert(missingInserts).select();
      allStates = [...existingStates, ...((inserted ?? []) as BoardPlayerStateRow[])];
    }

    const snapshot = buildSnapshot({
      participants,
      guests,
      overrides,
      states: allStates,
      courtRows: (courtRows ?? []) as CourtRow[],
      gameRows: (gameRows ?? []) as BoardGameRow[],
    });
    setPlayers(snapshot.players);
    setCourts(snapshot.courts);
    setQueue(snapshot.queue);
    setGames(snapshot.games);
  }, [sessionId]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    loadSnapshot().finally(() => {
      if (!cancelled) setIsLoading(false);
    });

    const reporter = createRealtimeStatusReporter('useBoardRealtime', { sessionId });
    const channel = supabase
      .channel(`board-${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_player_state', filter: `session_id=eq.${sessionId}` },
        () => loadSnapshot(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'courts', filter: `session_id=eq.${sessionId}` },
        () => loadSnapshot(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_games', filter: `session_id=eq.${sessionId}` },
        () => loadSnapshot(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'guest_participants', filter: `session_id=eq.${sessionId}` },
        () => loadSnapshot(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'session_participants', filter: `session_id=eq.${sessionId}` },
        () => loadSnapshot(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'session_participant_overrides',
          filter: `session_id=eq.${sessionId}`,
        },
        () => loadSnapshot(),
      )
      .subscribe((status, err) => {
        reporter.onStatus(status, err);
        // 최초 연결뿐 아니라 네트워크 재연결로 재구독될 때도 전체 스냅샷을 다시 받아
        // 끊긴 동안 놓쳤을 수 있는 변경사항과 정합성을 맞춘다
        if (status === 'SUBSCRIBED') {
          loadSnapshot();
        }
      });

    // 모바일(특히 PWA)은 백그라운드로 가면 소켓이 멈추거나 끊기고, 그동안의 이벤트는 다시 오지 않는다.
    // 재구독이 감지되지 않는 경우에도 최신 상태가 보이도록 화면 복귀·네트워크 복구 시 직접 다시 받는다.
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible') loadSnapshot();
    };
    document.addEventListener('visibilitychange', refreshOnReturn);
    window.addEventListener('online', refreshOnReturn);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.removeEventListener('online', refreshOnReturn);
      reporter.dispose();
      supabase.removeChannel(channel);
    };
  }, [sessionId, loadSnapshot]);

  // 실패를 알리고 화면을 서버 상태로 되돌린 뒤 false를 돌려준다.
  // cause를 넘기면 Sentry에 보고한다. 정상 동시성 충돌(이미 처리됨 등)과 이미 다른 곳에서
  // 보고된 실패에는 cause를 넘기지 않는다(docs/gotchas/error-monitoring.md).
  const fail = useCallback(
    async (message: string, cause?: unknown): Promise<false> => {
      if (cause !== undefined) {
        reportError(message, cause, { sessionId });
      }
      notifyError(message);
      await loadSnapshot();
      return false;
    },
    [sessionId, loadSnapshot],
  );

  const addPlayer = useCallback(
    async (playerData: Omit<Player, 'id' | 'status' | 'attending' | 'waitingSince'>): Promise<boolean> => {
      const { data: guest, error } = await supabase
        .from('guest_participants')
        .insert([
          {
            session_id: sessionId,
            name: playerData.name,
            gender: playerData.gender ?? 'male',
            skill_level: playerData.skillLevel ? SKILL_LEVEL_TO_NUMBER[playerData.skillLevel] : 0,
            age_group: playerData.ageGroup === '60s+' ? '60s' : (playerData.ageGroup ?? '20s'),
            is_one_time: playerData.isOneTime === true,
          },
        ])
        .select()
        .single();

      if (error || !guest) {
        return fail('선수 등록에 실패했습니다', error ?? new Error('no row returned'));
      }

      // 운영자가 현장에서 직접 등록하는 사람은 지금 와 있는 사람이므로 바로 참석+대기로 넣는다.
      // (기존 setAttending(id, true)가 미참석자를 참석시킬 때 쓰는 값과 같다.)
      const initialState = {
        attending: true,
        player_status: 'active' as const,
        waiting_since: new Date().toISOString(),
      };
      const { error: stateError } = await supabase
        .from('board_player_state')
        .insert([{ session_id: sessionId, guest_participant_id: guest.id, ...initialState }]);
      // 게스트 INSERT의 실시간 이벤트로 돈 loadSnapshot의 누락 행 보충이 먼저 DB 기본값(미참석) 행을 만들면
      // UNIQUE(guest_participant_id) 위반(23505)이 난다. 그 행을 참석으로 고친다
      // (docs/gotchas/board-backfill-insert-race.md). 일괄 등록에서 연달아 넣을 때 자주 생긴다.
      // 그 밖의 실패는 누락 행 보충이 기본값으로 다시 만들어 주므로 확인하지 않는다.
      // 어느 쪽이든 true를 돌려준다. 게스트는 이미 생겼으니, false로 재시도하게 하면 같은 사람이 또 생긴다.
      if (stateError?.code === '23505') {
        await updatePlayerState(guest.id, initialState);
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const removePlayer = useCallback(
    async (id: string): Promise<boolean> => {
      const player = playersRef.current.find((p) => p.id === id);

      if (player?.participantType === 'user') {
        // fetch는 오프라인이면 응답 대신 예외를 던진다.
        const ok = await fetch('/api/badminton/sessions/remove-participant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: sessionId, participant_id: id, participant_type: 'user' }),
        })
          .then((response) => {
            if (!response.ok) recordApiFailure('POST', '/api/badminton/sessions/remove-participant', response.status);
            return response.ok;
          })
          .catch(() => {
            recordApiFailure('POST', '/api/badminton/sessions/remove-participant', 'network');
            return false;
          });
        if (!ok) {
          return fail('참가자 삭제에 실패했습니다');
        }
      } else {
        const { error } = await supabase.from('guest_participants').delete().eq('id', id);
        if (error) {
          return fail('선수 삭제에 실패했습니다', error);
        }
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const updatePlayer = useCallback(
    async (id: string, updates: Partial<Omit<Player, 'id'>>): Promise<boolean> => {
      const stateUpdates: Partial<Pick<BoardPlayerStateRow, 'player_status' | 'pinned' | 'waiting_since'>> = {};
      if (updates.status !== undefined) stateUpdates.player_status = updates.status;
      if (updates.pinned !== undefined) stateUpdates.pinned = updates.pinned;
      if (updates.waitingSince !== undefined) stateUpdates.waiting_since = updates.waitingSince;
      if (Object.keys(stateUpdates).length > 0) {
        if (!(await updatePlayerState(id, stateUpdates))) {
          return fail('선수 상태 변경에 실패했습니다');
        }
      }

      const profileUpdates: Record<string, unknown> = {};
      if (updates.name !== undefined) profileUpdates.name = updates.name;
      if (updates.gender !== undefined) profileUpdates.gender = updates.gender;
      if (updates.skillLevel !== undefined) profileUpdates.skill_level = SKILL_LEVEL_TO_NUMBER[updates.skillLevel];
      if (updates.ageGroup !== undefined) {
        profileUpdates.age_group = updates.ageGroup === '60s+' ? '60s' : updates.ageGroup;
      }
      const player = playersRef.current.find((p) => p.id === id);
      // 1회성 표시는 guest_participants 전용이다. 로그인 참가자에게는 적용하지 않고 무시한다.
      if (updates.isOneTime !== undefined && player?.participantType !== 'user') {
        profileUpdates.is_one_time = updates.isOneTime;
      }
      if (Object.keys(profileUpdates).length > 0) {
        if (player?.participantType === 'user') {
          const overrideFields: Record<string, unknown> = {};
          if (updates.name !== undefined) overrideFields.name = updates.name;
          if (updates.gender !== undefined) overrideFields.gender = updates.gender;
          if (updates.skillLevel !== undefined) overrideFields.skill_level = SKILL_LEVEL_TO_NUMBER[updates.skillLevel];
          if (updates.ageGroup !== undefined) {
            overrideFields.age_group = updates.ageGroup === '60s+' ? '60s' : updates.ageGroup;
          }
          const { error } = await supabase
            .from('session_participant_overrides')
            .upsert(
              { session_id: sessionId, session_participant_id: id, ...overrideFields },
              { onConflict: 'session_participant_id' },
            );
          if (error) {
            return fail('선수 정보 수정에 실패했습니다', error);
          }
        } else {
          const { error } = await supabase.from('guest_participants').update(profileUpdates).eq('id', id);
          if (error) {
            return fail('선수 정보 수정에 실패했습니다', error);
          }
        }
      }

      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const setAttending = useCallback(
    async (id: string, attending: boolean): Promise<boolean> => {
      const current = playersRef.current.find((p) => p.id === id);
      const nowIso = new Date().toISOString();
      let ok: boolean;
      if (attending) {
        if (current?.status === 'playing' || current?.status === 'queued') {
          ok = await updatePlayerState(id, { attending: true });
        } else {
          ok = await updatePlayerState(id, { attending: true, player_status: 'active', waiting_since: nowIso });
        }
      } else {
        ok = await updatePlayerState(id, {
          attending: false,
          player_status: 'resting',
          pinned: false,
          waiting_since: null,
        });
      }
      if (!ok) {
        return fail('참석 상태 변경에 실패했습니다');
      }
      await loadSnapshot();
      return true;
    },
    [loadSnapshot, fail],
  );

  const setAttendingBulk = useCallback(
    async (attendingIds: string[]): Promise<boolean> => {
      const nowIso = new Date().toISOString();
      const attendingSet = new Set(attendingIds);
      // 게임중·대기 여부는 스냅샷 status가 아니라 DB에서 다시 본다. 모임 마무리처럼 코트·대기열을 비운
      // 직후에 부르면 스냅샷이 아직 다시 그려지기 전이라, 방금 풀려난 선수를 게임중으로 보고 건너뛴다.
      const allIds = playersRef.current.map((p) => p.id);
      const { busy, error: busyError } = allIds.length
        ? await fetchBusyPlayers(sessionId, allIds)
        : { busy: { playing: new Set<string>(), queued: new Set<string>() }, error: null };
      if (!busy) return fail('참석 상태를 변경하지 못했습니다. 다시 시도해주세요', busyError);
      const results = await Promise.all(
        playersRef.current
          .filter((p) => !busy.playing.has(p.id) && !busy.queued.has(p.id))
          .map((p) => {
            const shouldAttend = attendingSet.has(p.id);
            if (shouldAttend === (p.attending === true)) return Promise.resolve(true);
            return shouldAttend
              ? updatePlayerState(p.id, { attending: true, player_status: 'active', waiting_since: nowIso })
              : updatePlayerState(p.id, {
                  attending: false,
                  player_status: 'resting',
                  pinned: false,
                  waiting_since: null,
                });
          }),
      );
      if (!results.every(Boolean)) {
        return fail('일부 선수의 참석 상태를 변경하지 못했습니다. 다시 시도해주세요');
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  // 선택한 선수를 한꺼번에 삭제한다. 게임중/대기열에 있는 사람은 스냅샷이 아니라 board_games에서
  // 삭제 직전에 다시 조회해 건너뛴다. 삭제는 id 목록으로만 해서 그 사이 새로 표시된 사람을 건드리지 않는다.
  const removePlayers = useCallback(
    async (ids: string[]): Promise<{ removedIds: string[]; skippedBusy: string[]; failedIds: string[] } | null> => {
      if (ids.length === 0) return { removedIds: [], skippedBusy: [], failedIds: [] };
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids);
      if (!busy) {
        await fail('선수 삭제에 실패했습니다', busyError);
        return null;
      }
      const skippedBusy = ids.filter((id) => busy.playing.has(id) || busy.queued.has(id));
      const targets = ids.filter((id) => !skippedBusy.includes(id));
      const isUserId = (id: string) => playersRef.current.find((p) => p.id === id)?.participantType === 'user';
      const guestIds = targets.filter((id) => !isUserId(id));
      const userIds = targets.filter(isUserId);

      let removedIds: string[] = [];
      if (guestIds.length > 0) {
        const { data: deleted, error } = await supabase
          .from('guest_participants')
          .delete()
          .in('id', guestIds)
          .eq('session_id', sessionId)
          .select('id');
        if (error) {
          await fail('선수 삭제에 실패했습니다', error);
          return null;
        }
        // 실제로 지워진 행 기준으로 센다 (다른 운영자가 먼저 지웠을 수 있음).
        removedIds = (deleted ?? []).map((r) => r.id as string);
      }

      const failedIds: string[] = [];
      const userResults = await Promise.all(
        userIds.map(async (id) => {
          // fetch는 오프라인이면 응답 대신 예외를 던진다.
          const ok = await fetch('/api/badminton/sessions/remove-participant', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: sessionId, participant_id: id, participant_type: 'user' }),
          })
            .then((response) => {
              if (!response.ok) recordApiFailure('POST', '/api/badminton/sessions/remove-participant', response.status);
              return response.ok;
            })
            .catch(() => {
              recordApiFailure('POST', '/api/badminton/sessions/remove-participant', 'network');
              return false;
            });
          return { id, ok };
        }),
      );
      for (const { id, ok } of userResults) {
        if (ok) removedIds.push(id);
        else failedIds.push(id);
      }
      await loadSnapshot();
      return { removedIds, skippedBusy, failedIds };
    },
    [sessionId, loadSnapshot, fail],
  );

  const resetWaitingTimes = useCallback(async (): Promise<boolean> => {
    const nowIso = new Date().toISOString();
    const ok = await updatePlayerStates(
      playersRef.current.filter((p) => p.status === 'active').map((p) => p.id),
      { waiting_since: nowIso },
    );
    if (!ok) {
      return fail('대기 시간 초기화에 실패했습니다. 다시 시도해주세요');
    }
    await loadSnapshot();
    return true;
  }, [loadSnapshot, fail]);

  const addCourt = useCallback(
    async (name: string): Promise<boolean> => {
      const { error } = await supabase
        .from('courts')
        .insert([{ session_id: sessionId, name, sort_order: courts.length }]);
      if (error) {
        return fail('코트 추가에 실패했습니다', error);
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, courts.length, loadSnapshot, fail],
  );

  const removeCourt = useCallback(
    async (id: string): Promise<boolean> => {
      // court_id는 ON DELETE SET NULL이라, 게임이 올라간 코트를 지우면 게임이 코트 없이 playing으로 남는다.
      // 스냅샷은 늦을 수 있으니(다른 운영자의 배정) DB에서 직접 확인한다.
      const { data: live, error: liveError } = await supabase
        .from('board_games')
        .select('id')
        .eq('court_id', id)
        .eq('status', 'playing')
        .limit(1);
      if (liveError) return fail('코트 삭제에 실패했습니다', liveError);
      if (live && live.length > 0) return fail('게임중인 코트는 삭제할 수 없습니다');
      const { error } = await supabase.from('courts').delete().eq('id', id);
      if (error) {
        return fail('코트 삭제에 실패했습니다', error);
      }
      await loadSnapshot();
      return true;
    },
    [loadSnapshot, fail],
  );

  const renameCourt = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      const { error } = await supabase.from('courts').update({ name }).eq('id', id);
      if (error) {
        return fail('코트 이름 변경에 실패했습니다', error);
      }
      await loadSnapshot();
      return true;
    },
    [loadSnapshot, fail],
  );

  const enqueueGame = useCallback(
    async (playerIds: [string, string, string, string]): Promise<boolean> => {
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, playerIds);
      if (busyError || !busy) return fail('대기열 추가에 실패했습니다', busyError);
      // 코트 1 + 대기 1 — 이미 대기 게임에 있는 선수가 끼면 거부한다(정상 흐름이라 Sentry 보고 없음)
      if (playerIds.some((id) => busy.queued.has(id))) return fail('이미 대기열에 있는 선수가 있습니다');
      // 게임중인 선수는 playing을 유지한다(우선순위 playing > queued). 나머지만 queued로.
      const toQueue = playerIds.filter((id) => !busy.playing.has(id));
      const nowIso = new Date().toISOString();
      const { data: game, error } = await supabase
        .from('board_games')
        .insert([{ session_id: sessionId, player_ids: playerIds, status: 'queued', queued_at: nowIso }])
        .select('id')
        .single();
      if (error || !game) {
        return fail('대기열 추가에 실패했습니다', error ?? new Error('no row returned'));
      }
      if (!(await updatePlayerStates(toQueue, { player_status: 'queued', pinned: false }))) {
        // 게임 행만 남기고 실패로 알리면 다시 확정했을 때 같은 4명이 대기열에 두 번 들어간다.
        // 넣은 게임을 지우고 선수 상태를 되돌려 "아무 일도 없던 상태"로 맞춘다(되돌리기도 최선 노력).
        // 이 동작이 queued로 바꾼 선수(toQueue)만 되돌린다 — 게임중 선수는 건드리지 않는다.
        await supabase.from('board_games').delete().eq('id', game.id);
        await updatePlayerStates(toQueue, { player_status: 'active' });
        return fail('대기열 추가에 실패했습니다. 다시 시도해주세요');
      }
      // 게임중 선수의 pinned 해제(useGameManager와 동일). 표시용 부가 상태라 실패해도 대기열 추가는
      // 되돌리지 않는다 — 되돌리면 오히려 성공한 toQueue 쓰기까지 흔들려 복구가 더 복잡해진다.
      await updatePlayerStates(
        playerIds.filter((id) => busy.playing.has(id)),
        { pinned: false },
      );
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  // 대기 게임의 선수만 제자리에서 바꾼다(queued_at은 그대로라 대기 순서가 유지된다).
  // 순서: 게임 행 UPDATE 먼저 → 선수 상태. buildSnapshot이 playing/queued를 board_games에서 파생하므로
  // 행이 먼저 바뀌면 이후 상태 쓰기가 실패해도 화면은 맞다(저장된 player_status는 쓰기 쪽 힌트일 뿐).
  // 그래서 상태 쓰기가 실패해도 행을 되돌리지 않는다 — 되돌리면 오히려 두 번째 실패 가능성만 늘고,
  // 같은 버튼을 다시 누르면 added/removed가 다시 계산돼 상태가 맞춰진다.
  const updateQueueItemPlayers = useCallback(
    async (
      queueItemId: string,
      playerIds: [string, string, string, string],
      /** 수정을 시작할 때 이 항목의 player_ids. 그사이 다른 운영진이 바꿨으면 덮어쓰지 않고 거부한다. */
      baseIds: string[],
    ): Promise<boolean> => {
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, playerIds, queueItemId);
      if (busyError || !busy) return fail('대기열 수정에 실패했습니다', busyError);
      // 이 항목을 뺀 다른 대기 게임에 이미 있는 선수가 끼면 거부한다(정상 흐름이라 Sentry 보고 없음)
      if (playerIds.some((id) => busy.queued.has(id))) return fail('이미 대기열에 있는 선수가 있습니다');
      const { data: current, error: findError } = await supabase
        .from('board_games')
        .select('player_ids')
        .eq('id', queueItemId)
        .eq('status', 'queued')
        .maybeSingle();
      if (findError) return fail('대기열 수정에 실패했습니다', findError);
      if (!current) return fail('이미 처리된 대기열입니다');
      const oldIds = current.player_ids as string[];
      // 배열 컬럼은 PostgREST .eq로 비교하지 않고 읽은 값을 순서까지 포함해 직접 비교한다
      if (oldIds.length !== baseIds.length || oldIds.some((id, i) => id !== baseIds[i])) {
        return fail('다른 운영진이 먼저 이 대기 게임을 바꿨어요. 다시 열어 수정해주세요');
      }
      const added = playerIds.filter((id) => !oldIds.includes(id));
      const removed = oldIds.filter((id) => !playerIds.includes(id));

      const { data: updated, error } = await supabase
        .from('board_games')
        .update({ player_ids: playerIds })
        .eq('id', queueItemId)
        .eq('status', 'queued')
        .select('id');
      if (error) return fail('대기열 수정에 실패했습니다', error);
      if (!updated || updated.length === 0) return fail('이미 처리된 대기열입니다');

      // enqueueGame과 같이 waiting_since는 건드리지 않는다(대기열 출입은 기존 대기의 연속).
      // 게임중 선수는 playing을 유지하고 pinned만 푼다.
      const addedIdle = added.filter((id) => !busy.playing.has(id));
      const addedPlaying = added.filter((id) => busy.playing.has(id));
      // 빠진 선수 중 게임중인 사람은 playing 그대로 둔다(removeFromQueue와 동일)
      const removedIdle = removed.filter((id) => !busy.playing.has(id));
      // 행 UPDATE가 성공했으면 수정은 끝난 것이다. 표시 상태(buildSnapshot의 deriveStatus)와 중복 대기 판정
      // (fetchBusyPlayers)이 모두 board_games 기준이라, 아래 저장 상태가 어긋나도 화면과 동작은 맞다.
      // 실패는 updatePlayerStates가 Sentry로 보고하므로 여기서 실패로 돌려 다시 수정하게 하지 않는다
      // (다시 수정해도 added/removed가 비어 아무것도 다시 쓰지 않는다).
      await updatePlayerStates(addedIdle, { player_status: 'queued', pinned: false });
      await updatePlayerStates(addedPlaying, { pinned: false });
      await updatePlayerStates(removedIdle, { player_status: 'active' });
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const removeFromQueue = useCallback(
    async (queueItemId: string): Promise<boolean> => {
      const { data: item, error: findError } = await supabase
        .from('board_games')
        .select('player_ids')
        .eq('id', queueItemId)
        .maybeSingle();
      if (findError) {
        return fail('대기열 취소에 실패했습니다', findError);
      }
      if (!item) {
        return fail('이미 처리된 대기열입니다');
      }
      const ids = item.player_ids as string[];
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids, queueItemId);
      if (busyError || !busy) return fail('대기열 취소에 실패했습니다', busyError);
      // 아직 코트에서 게임중인 선수는 playing 그대로 둔다
      const toActive = ids.filter((id) => !busy.playing.has(id));
      // 선수 상태를 먼저 되돌리고 게임 행을 지운다. 반대 순서로 하다 중간에 끊기면 게임 행은
      // 사라졌는데 선수는 queued로 남아, 다시 취소할 대상이 없어 복구할 수 없다.
      // 대기열 취소는 실제 게임을 뛴 게 아니므로 waiting_since를 유지한다(대기 시간 이어서 누적).
      if (!(await updatePlayerStates(toActive, { player_status: 'active' }))) {
        return fail('대기열 취소에 실패했습니다. 다시 시도해주세요');
      }
      const { error } = await supabase.from('board_games').delete().eq('id', queueItemId);
      if (error) {
        return fail('대기열 취소에 실패했습니다. 다시 시도해주세요', error);
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  // 대기 순서는 board_games.queued_at 정렬 키로 정한다. 맞바꾸기(행 2개 UPDATE)는 중간에 끊기면
  // 두 행의 시각이 같아지는 상태가 남을 수 있어, 움직이는 행 하나만 이웃 사이 시각으로 옮긴다(원자적).
  // 같은 두 이웃 사이로 여러 번 옮기면 매번 간격이 절반이 되어 언젠가 ms 단위로 끼울 자리가 없어진다
  // (2분 간격이면 약 17번). 다시 눌러도 결과가 같으므로 재시도 대신 우회 방법을 안내한다.
  const GAP_EXHAUSTED_MESSAGE = '이 자리로는 더 옮길 수 없어요. 대기를 취소하고 다시 넣어주세요';
  const moveQueueItem = useCallback(
    async (queueItemId: string, direction: 'up' | 'down'): Promise<boolean> => {
      const times = queue.map((q) => new Date(q.queuedAt).getTime());
      const i = queue.findIndex((q) => q.id === queueItemId);
      const neighbor = direction === 'up' ? i - 1 : i + 1;
      if (i < 0 || neighbor < 0 || neighbor >= queue.length) {
        return fail('이미 처리된 대기열입니다');
      }
      let target: number;
      if (direction === 'up') {
        // queue[i-1] 앞, queue[i-2] 뒤. 맨 위로 가면 queue[i-1]보다 60초 앞선다.
        const hi = times[i - 1];
        const lo = i - 2 >= 0 ? times[i - 2] : hi - 60_000;
        target = Math.floor((lo + hi) / 2);
        if (!(target > lo && target < hi)) {
          return fail(GAP_EXHAUSTED_MESSAGE);
        }
      } else if (i + 2 < queue.length) {
        // queue[i+1] 뒤, queue[i+2] 앞.
        const lo = times[i + 1];
        const hi = times[i + 2];
        target = Math.floor((lo + hi) / 2);
        if (!(target > lo && target < hi)) {
          return fail(GAP_EXHAUSTED_MESSAGE);
        }
      } else {
        // 맨 아래로: queue[i+1]과 현재 시각의 중간. 미래로 가면 새로 쌓이는 게임이 앞서므로 현재를 넘기지 않는다.
        const lo = times[i + 1];
        const now = Date.now();
        target = now <= lo ? lo + 1 : Math.max(Math.floor((lo + now) / 2), lo + 1);
      }
      const { data, error } = await supabase
        .from('board_games')
        .update({ queued_at: new Date(target).toISOString() })
        .eq('id', queueItemId)
        .eq('status', 'queued')
        .select('id');
      if (error) {
        return fail('순서를 바꾸지 못했습니다. 다시 시도해주세요', error);
      }
      if (!data || data.length === 0) {
        return fail('이미 처리된 대기열입니다');
      }
      await loadSnapshot();
      return true;
    },
    [queue, loadSnapshot, fail],
  );

  const assignQueueToCourt = useCallback(
    async (queueItemId: string, courtId: string): Promise<boolean> => {
      const nowIso = new Date().toISOString();
      const { data: item, error: findError } = await supabase
        .from('board_games')
        .select('player_ids')
        .eq('id', queueItemId)
        .maybeSingle();
      if (findError) {
        return fail('코트 배정에 실패했습니다', findError);
      }
      if (!item) {
        return fail('이미 처리된 대기열입니다');
      }
      const ids = item.player_ids as string[];
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids, queueItemId);
      if (busyError || !busy) return fail('코트 배정에 실패했습니다', busyError);
      // 다른 코트에서 아직 게임중인 멤버가 있으면 배정하지 않는다(한 사람이 코트 두 곳에 서는 것 방지)
      const busyIds = ids.filter((id) => busy.playing.has(id));
      if (busyIds.length > 0) return fail(`${namesOf(busyIds).join(', ')}님이 아직 게임중입니다`);
      const { error } = await supabase
        .from('board_games')
        .update({ court_id: courtId, status: 'playing', started_at: nowIso })
        .eq('id', queueItemId);
      if (error) {
        return fail('코트 배정에 실패했습니다', error);
      }
      // 여기서 실패하면 게임은 코트에 올라갔는데 선수는 queued로 남는다. 그 코트의 게임을
      // 종료/취소하면 선수 상태가 다시 맞춰지므로 복구할 수 있다.
      // waiting_since는 건드리지 않는다. 스냅샷이 게임중 선수의 값을 숨기고(boardSnapshot), 대기열로 되돌릴 때 이어 쓴다.
      if (!(await updatePlayerStates(ids, { player_status: 'playing' }))) {
        return fail('코트에는 배정됐지만 선수 상태 반영에 실패했습니다. 화면을 확인해주세요');
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const endCourtGame = useCallback(
    async (courtId: string): Promise<boolean> => {
      const { data: game, error: findError } = await supabase
        .from('board_games')
        .select('*')
        .eq('court_id', courtId)
        .eq('status', 'playing')
        .maybeSingle();
      if (findError) {
        return fail('게임 종료에 실패했습니다', findError);
      }
      if (!game) {
        return fail('이미 종료된 게임입니다');
      }
      const nowIso = new Date().toISOString();
      // 선수 상태를 먼저 되돌리고 게임 행을 완료 처리한다. 반대 순서로 하다 중간에 끊기면 게임은
      // 완료됐는데 선수는 playing으로 남아, 다시 종료할 게임이 없어 복구할 수 없다.
      const ids = game.player_ids as string[];
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids, game.id);
      if (busyError || !busy) return fail('게임 종료에 실패했습니다', busyError);
      // 다음 대기 게임에 이미 들어 있는 선수는 queued, 나머지는 active
      const toQueued = ids.filter((id) => busy.queued.has(id));
      const toActive = ids.filter((id) => !busy.queued.has(id));
      if (
        !(await updatePlayerStates(toQueued, { player_status: 'queued', waiting_since: nowIso })) ||
        !(await updatePlayerStates(toActive, { player_status: 'active', waiting_since: nowIso }))
      ) {
        return fail('게임 종료에 실패했습니다. 다시 시도해주세요');
      }
      const { error } = await supabase
        .from('board_games')
        .update({ status: 'completed', completed_at: nowIso })
        .eq('id', game.id);
      if (error) {
        return fail('게임 종료에 실패했습니다. 다시 시도해주세요', error);
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const cancelCourtGame = useCallback(
    async (courtId: string): Promise<boolean> => {
      const { data: game, error: findError } = await supabase
        .from('board_games')
        .select('*')
        .eq('court_id', courtId)
        .eq('status', 'playing')
        .maybeSingle();
      if (findError) {
        return fail('게임 취소에 실패했습니다', findError);
      }
      if (!game) {
        return fail('이미 종료된 게임입니다');
      }
      const nowIso = new Date().toISOString();
      // endCourtGame과 같은 이유로 선수 상태를 먼저 되돌린 뒤 게임 행을 지운다.
      const ids = game.player_ids as string[];
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids, game.id);
      if (busyError || !busy) return fail('게임 취소에 실패했습니다', busyError);
      // 다음 대기 게임에 이미 들어 있는 선수는 queued, 나머지는 active
      const toQueued = ids.filter((id) => busy.queued.has(id));
      const toActive = ids.filter((id) => !busy.queued.has(id));
      if (
        !(await updatePlayerStates(toQueued, { player_status: 'queued', waiting_since: nowIso })) ||
        !(await updatePlayerStates(toActive, { player_status: 'active', waiting_since: nowIso }))
      ) {
        return fail('게임 취소에 실패했습니다. 다시 시도해주세요');
      }
      const { error } = await supabase.from('board_games').delete().eq('id', game.id);
      if (error) {
        return fail('게임 취소에 실패했습니다. 다시 시도해주세요', error);
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  /**
   * 게임중인 코트의 게임을 원래 대기 순서 그대로 대기열로 되돌린다(잘못 시작한 경우).
   * 선수 waiting_since는 건드리지 않아 대기 시간이 이어지고(배정 때도 지우지 않는다), queued_at도 그대로라 원래 자리로 돌아간다.
   * 순서: 선수 상태를 먼저 queued로 → 게임 행을 queued로. 중간에 끊겨도 게임이 여전히 playing이라
   * (표시 상태는 board_games에서 계산한다) 같은 버튼을 다시 누르면 복구된다.
   */
  const returnCourtGameToQueue = useCallback(
    async (courtId: string): Promise<boolean> => {
      const { data: game, error: findError } = await supabase
        .from('board_games')
        .select('*')
        .eq('court_id', courtId)
        .eq('status', 'playing')
        .maybeSingle();
      if (findError) {
        return fail('대기열로 되돌리지 못했습니다', findError);
      }
      if (!game) {
        return fail('이미 종료된 게임입니다');
      }
      const ids = game.player_ids as string[];
      // 다른 대기 게임에 이미 들어 있는 선수(게임중 + 다음 대기)가 있으면 한 사람이 대기 두 곳에 서게 된다.
      const { busy, error: busyError } = await fetchBusyPlayers(sessionId, ids, game.id);
      if (busyError || !busy) return fail('대기열로 되돌리지 못했습니다', busyError);
      const doubleQueued = ids.filter((id) => busy.queued.has(id));
      if (doubleQueued.length > 0) {
        return fail(`${namesOf(doubleQueued).join(', ')}님이 이미 다른 대기 게임에 있어 되돌릴 수 없습니다`);
      }
      // 배포 전에 시작한 게임은 waiting_since가 비어 있다. 그 선수만 지금부터 센다.
      const { data: states, error: stateError } = await supabase
        .from('board_player_state')
        .select('session_participant_id, guest_participant_id, waiting_since')
        .eq('session_id', sessionId);
      if (stateError) return fail('대기열로 되돌리지 못했습니다', stateError);
      const withoutWait = new Set(
        (states ?? [])
          .filter((r) => !r.waiting_since)
          .map((r) => (r.session_participant_id ?? r.guest_participant_id) as string),
      );
      const nowIso = new Date().toISOString();
      const needsNow = ids.filter((id) => withoutWait.has(id));
      const keepWait = ids.filter((id) => !withoutWait.has(id));
      if (
        !(await updatePlayerStates(needsNow, { player_status: 'queued', waiting_since: nowIso })) ||
        !(await updatePlayerStates(keepWait, { player_status: 'queued' }))
      ) {
        return fail('대기열로 되돌리지 못했습니다. 다시 시도해주세요');
      }
      const { data, error } = await supabase
        .from('board_games')
        .update({ status: 'queued', court_id: null, started_at: null })
        .eq('id', game.id)
        .eq('status', 'playing')
        .select('id');
      if (error) {
        return fail('대기열로 되돌리지 못했습니다. 다시 시도해주세요', error);
      }
      // 0행: 그 사이 다른 운영자가 종료·취소·이동했다(정상 동시성 충돌이라 cause 없음)
      if (!data || data.length === 0) {
        return fail('이미 처리된 게임입니다');
      }
      await loadSnapshot();
      return true;
    },
    [sessionId, loadSnapshot, fail],
  );

  const moveCourtGame = useCallback(
    async (fromCourtId: string, toCourtId: string): Promise<boolean> => {
      if (fromCourtId === toCourtId) return false;
      const { data: rows, error: findError } = await supabase
        .from('board_games')
        .select('id, court_id')
        .in('court_id', [fromCourtId, toCourtId])
        .eq('status', 'playing');
      if (findError) {
        return fail('코트 이동에 실패했습니다', findError);
      }
      const fromGame = rows?.find((g) => g.court_id === fromCourtId);
      if (!fromGame) {
        return fail('이미 종료된 게임입니다');
      }
      const toGame = rows?.find((g) => g.court_id === toCourtId);

      const { error } = await supabase.from('board_games').update({ court_id: toCourtId }).eq('id', fromGame.id);
      if (error) {
        return fail('코트 이동에 실패했습니다', error);
      }
      if (toGame) {
        const { error: swapError } = await supabase
          .from('board_games')
          .update({ court_id: fromCourtId })
          .eq('id', toGame.id);
        if (swapError) {
          // 맞바꾸기의 두 번째 업데이트가 실패하면 첫 업데이트를 되돌린다.
          // 그대로 두면 두 게임이 같은 코트를 가리켜 한 게임이 화면에서 사라진다.
          await supabase.from('board_games').update({ court_id: fromCourtId }).eq('id', fromGame.id);
          return fail('코트 교환에 실패했습니다', swapError);
        }
      }
      // 선수 상태(playing)와 started_at은 그대로 두어 경과 시간이 이어지게 한다
      await loadSnapshot();
      return true;
    },
    [loadSnapshot, fail],
  );

  const removeGame = useCallback(
    async (id: string): Promise<boolean> => {
      const { error } = await supabase.from('board_games').delete().eq('id', id).eq('status', 'completed');
      if (error) {
        return fail('게임 기록 삭제에 실패했습니다', error);
      }
      await loadSnapshot();
      return true;
    },
    [loadSnapshot, fail],
  );

  const resetGames = useCallback(async (): Promise<boolean> => {
    const { error } = await supabase.from('board_games').delete().eq('session_id', sessionId).eq('status', 'completed');
    if (error) {
      return fail('게임 기록 초기화에 실패했습니다', error);
    }
    await loadSnapshot();
    return true;
  }, [sessionId, loadSnapshot, fail]);

  return {
    players,
    games,
    courts,
    queue,
    isLoading,
    addPlayer,
    removePlayer,
    updatePlayer,
    setAttending,
    setAttendingBulk,
    removeGame,
    removePlayers,
    resetWaitingTimes,
    resetGames,
    addCourt,
    removeCourt,
    renameCourt,
    enqueueGame,
    removeFromQueue,
    updateQueueItemPlayers,
    moveQueueItem,
    assignQueueToCourt,
    endCourtGame,
    cancelCourtGame,
    returnCourtGameToQueue,
    moveCourtGame,
  };
}
