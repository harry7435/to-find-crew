'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ArrowLeft, ChevronDown, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useGameManager, Player } from '@/hooks/useGameManager';
import { useReadyFlags } from '@/hooks/useReadyFlags';
import PlayerAddModal from '@/components/game-manager/PlayerAddModal';
import PlayerList, {
  PlayerPoolActions,
  AttendanceFilter,
  BulkAction,
  canApplyBulkAction,
  bulkActionSummary,
} from '@/components/game-manager/PlayerList';
import PlayerEditModal from '@/components/game-manager/PlayerEditModal';
import AttendancePickerModal from '@/components/game-manager/AttendancePickerModal';
import CustomTeamPicker from '@/components/game-manager/CustomTeamPicker';
import GameHistory from '@/components/game-manager/GameHistory';
import CourtManager from '@/components/game-manager/CourtManager';
import GameQueue from '@/components/game-manager/GameQueue';
import { useArrivalHighlight, samePlayerSet } from '@/hooks/useArrivalHighlight';
import { buildPairHistory } from '@/utils/pairHistory';
import { useTeamPickSelection } from '@/hooks/useTeamPickSelection';
import MigrateBanner from '@/components/game-manager/MigrateBanner';
import MigrateModal from '@/components/game-manager/MigrateModal';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { MIGRATION_PENDING_FLAG } from '@/utils/gameManagerMigration';
import MobileTabBar, { MOBILE_FLAT_CARD, MOBILE_TAB_BAR_PADDING } from '@/components/layout/MobileTabBar';
import { captureUndo, restoreUndo, undoMessage } from '@/utils/bulkUndo';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';

type MobileSection = 'players' | 'pick' | 'queue' | 'courts';

/** 모바일에서는 접힘과 무관하게 내용을 보이고(탭이 섹션 전환을 맡는다), 데스크톱은 기존 접기 동작을 쓴다. */
const COLLAPSIBLE_MOBILE_OPEN = 'data-[state=closed]:hidden max-md:!block';

export default function GameManagerPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const {
    players,
    games,
    courts,
    queue,
    addPlayer,
    removePlayer,
    updatePlayer,
    setAttending,
    setAttendingBulk,
    removeGame,
    resetPlayers,
    resetGames,
    resetWaitingTimes,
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
    clearCourtsAndQueue,
    isLoading,
  } = useGameManager();
  const { readyIds, setReadyMany, removeReady, clearReady, pruneReady } = useReadyFlags('game-manager-ready');
  // 확인 창·되돌리기처럼 await 뒤에 실행되는 핸들러가 옛 클로저가 아니라 최신 상태를 보게 한다.
  const playersRef = useRef(players);
  playersRef.current = players;
  const courtsRef = useRef(courts);
  courtsRef.current = courts;
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [isAttendancePickerOpen, setIsAttendancePickerOpen] = useState(false);
  const [isAddingCourt, setIsAddingCourt] = useState(false);
  const [isAddPlayerModalOpen, setIsAddPlayerModalOpen] = useState(false);
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceFilter>('attending');
  const [openSections, setOpenSections] = useState({
    playerList: true,
    teamPicker: true,
    queue: true,
    courtManager: true,
  });
  // 모바일 전용: 섹션을 세로로 다 펼치면 한 화면에 안 들어와서 하단 탭으로 하나씩 보여준다.
  const [mobileTab, setMobileTab] = useState<MobileSection>('players');
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);
  const [showIndividualReset, setShowIndividualReset] = useState(false);
  const [isMigrateModalOpen, setIsMigrateModalOpen] = useState(false);
  const queueArrival = useArrivalHighlight();
  const courtArrival = useArrivalHighlight();
  const flashQueue = queueArrival.flash;
  const flashCourt = courtArrival.flash;
  // 방금 확정한 4명. enqueueGame과 같은 핸들러에서 세팅되므로 다음 렌더의 queue에 새 항목이 들어 있다.
  const [pendingEnqueue, setPendingEnqueue] = useState<string[] | null>(null);

  useEffect(() => {
    if (!pendingEnqueue) return;
    setPendingEnqueue(null);
    const idx = queue.findIndex((q) => samePlayerSet(q.playerIds, pendingEnqueue));
    if (idx === -1) {
      toast.success('대기열에 추가했어요');
      return;
    }
    setOpenSections((prev) => ({ ...prev, queue: true }));
    setMobileTab('queue');
    flashQueue(queue[idx].id, `방금 추가 · ${idx + 1}번째`);
    toast.success(`대기열 ${idx + 1}번째로 추가했어요`);
  }, [pendingEnqueue, queue, flashQueue]);
  const { emailOnboarding } = useAuth();

  // 로그인 콜백에서 돌아왔는데 플래그가 아직 남아있는 예외 상황 대비
  useEffect(() => {
    if (localStorage.getItem(MIGRATION_PENDING_FLAG) === 'true') {
      localStorage.removeItem(MIGRATION_PENDING_FLAG);
      setIsMigrateModalOpen(true);
    }
  }, []);

  // 인원 탭 하단 "다음: 팀 뽑기" 바. 사용자가 직접 누른 이동이라 새 탭을 맨 위부터 보여준다.
  const goToPickTab = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setOpenSections((prev) => ({ ...prev, teamPicker: true }));
    setMobileTab('pick');
  }, []);

  const toggleSection = useCallback((key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // 대기 게임에 속한 선수 — 직접 선택에서 중복 대기를 막는다
  const queuedPlayerIds = useMemo(() => new Set(queue.flatMap((q) => q.playerIds)), [queue]);
  // 대기 게임 수정 중인 항목. 그 항목의 4명은 대기 중이어도 후보로 다시 고를 수 있어야 하므로
  // 팀 뽑기(훅·피커)에는 이 항목을 뺀 대기 선수/상태를 넘긴다. 인원 풀(PlayerList)은 원래 값을 쓴다.
  const [editingQueueItemId, setEditingQueueItemId] = useState<string | null>(null);
  // 수정을 시작할 때의 값: 항목의 playerIds(수정 중 바뀌었는지 비교)와 게임중 포함 스위치(끝나면 복원).
  const editingQueueItemIdRef = useRef(editingQueueItemId);
  editingQueueItemIdRef.current = editingQueueItemId;
  const editSessionRef = useRef<{ baseIds: string[]; prevIncludePlaying: boolean } | null>(null);
  const editingQueueIndex = editingQueueItemId ? queue.findIndex((q) => q.id === editingQueueItemId) : -1;
  const editingQueueItem = editingQueueIndex >= 0 ? queue[editingQueueIndex] : null;
  const pickQueuedPlayerIds = useMemo(
    () =>
      editingQueueItem
        ? new Set(queue.filter((q) => q.id !== editingQueueItem.id).flatMap((q) => q.playerIds))
        : queuedPlayerIds,
    [queue, queuedPlayerIds, editingQueueItem],
  );
  const pickPlayers = useMemo(
    () =>
      editingQueueItem
        ? players.map((p) =>
            editingQueueItem.playerIds.includes(p.id) && p.status === 'queued'
              ? { ...p, status: 'active' as const }
              : p,
          )
        : players,
    [players, editingQueueItem],
  );
  const pairHistory = useMemo(() => buildPairHistory(games, courts), [games, courts]);
  const {
    selectedPlayers,
    setSelectedPlayers,
    isEditingSelection: isEditingCustomPick,
    setIsEditingSelection: setIsEditingCustomPick,
    includePlaying,
    setIncludePlaying,
    pickMode,
    randomDisabled,
    randomPick: handleRandomPick,
    recommendPick: handleRecommendPick,
    reset: resetPick,
    dropPlayers: dropPickedPlayers,
  } = useTeamPickSelection(pickPlayers, pickQueuedPlayerIds, pairHistory);

  // 수정 모드를 끝내고, 수정하려고 자동으로 켠 '게임중 포함'을 원래대로 돌린다. 선택 비우기는 호출부가 한다.
  const endEdit = useCallback(() => {
    const session = editSessionRef.current;
    editSessionRef.current = null;
    setEditingQueueItemId(null);
    if (session) setIncludePlaying(session.prevIncludePlaying);
  }, [setIncludePlaying]);

  const playerGameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    games.forEach((game) => {
      game.players.forEach((playerId) => {
        counts.set(playerId, (counts.get(playerId) || 0) + 1);
      });
    });
    return counts;
  }, [games]);

  // 참석자 목록이 바뀔 때마다 미참석자의 준비완료를 해제한다. 문자열 키로 비교해야
  // players 배열이 매 렌더 새로 만들어져도 실제 참석자가 바뀔 때만 정리가 돈다.
  const attendingIdsKey = useMemo(
    () =>
      players
        .filter((p) => p.attending)
        .map((p) => p.id)
        .sort()
        .join(','),
    [players],
  );

  useEffect(() => {
    if (isLoading) return;
    pruneReady(new Set(attendingIdsKey ? attendingIdsKey.split(',') : []));
  }, [attendingIdsKey, isLoading, pruneReady]);

  const handleAddPlayer = useCallback(
    (playerData: Omit<Player, 'id' | 'status' | 'attending' | 'waitingSince'>) => {
      addPlayer(playerData);
      return true;
    },
    [addPlayer],
  );

  const handleRemovePlayer = useCallback(
    async (id: string) => {
      const player = players.find((p) => p.id === id);
      if (
        player &&
        (await confirm({
          title: `${player.name} 선수를 삭제하시겠습니까?`,
          confirmText: '삭제',
          variant: 'destructive',
        }))
      ) {
        removePlayer(id);
        removeReady(id);
        toast.success('선수가 삭제되었습니다');
        dropPickedPlayers([id]);
      }
    },
    [players, removePlayer, removeReady, dropPickedPlayers, confirm],
  );

  const handleAssignQueueToCourt = useCallback(
    (queueItemId: string, courtId: string) => {
      const result = assignQueueToCourt(queueItemId, courtId);
      if (!result.ok) {
        if (result.busyNames.length > 0) toast.error(`${result.busyNames.join(', ')}님이 아직 게임중입니다`);
        return;
      }
      if (editingQueueItemId === queueItemId) {
        endEdit();
        resetPick();
      }
      const court = courts.find((c) => c.id === courtId);
      setOpenSections((prev) => ({ ...prev, courtManager: true }));
      setMobileTab('courts');
      flashCourt(courtId, '게임 시작');
      toast.success(`${court?.name ?? '코트'}에서 게임을 시작했어요`);
    },
    [assignQueueToCourt, courts, flashCourt, editingQueueItemId, endEdit, resetPick],
  );

  // 빈 코트에 바로 넣을 수 있는 첫 대기 게임 — 4명 모두 다른 코트에서 게임중이 아니어야 한다
  const nextAssignable = useMemo(
    () => queue.find((q) => q.playerIds.every((id) => players.find((p) => p.id === id)?.status !== 'playing')) ?? null,
    [queue, players],
  );
  const handleAssignNext = useCallback(
    (courtId: string) => {
      if (nextAssignable) handleAssignQueueToCourt(nextAssignable.id, courtId);
    },
    [nextAssignable, handleAssignQueueToCourt],
  );

  const handleRemoveFromQueue = useCallback(
    async (queueItemId: string) => {
      if (
        await confirm({
          title: '대기열에서 이 게임을 취소하시겠습니까?',
          confirmText: '대기 취소',
          cancelText: '닫기',
        })
      ) {
        removeFromQueue(queueItemId);
        if (editingQueueItemIdRef.current === queueItemId) {
          endEdit();
          resetPick();
        }
        toast.success('대기열에서 취소되었습니다');
      }
    },
    [removeFromQueue, confirm, endEdit, resetPick],
  );

  const handleAddCourt = useCallback(
    (name: string) => {
      addCourt(name);
    },
    [addCourt],
  );

  const handleRenameCourt = useCallback(
    (id: string, name: string) => {
      renameCourt(id, name);
    },
    [renameCourt],
  );

  const handleRemoveCourt = useCallback(
    (id: string) => {
      // 모바일은 확인 창을 거쳐 오므로 그 사이 게임이 올라갔을 수 있다. 호출 시점의 최신 코트로 판단한다.
      const court = courtsRef.current.find((c) => c.id === id);
      if (!court) return;
      if (court.playerIds !== null) {
        toast.error('게임중인 코트는 삭제할 수 없습니다');
        return;
      }
      removeCourt(id);
    },
    [removeCourt],
  );

  const handleEndCourtGame = useCallback(
    async (id: string) => {
      const court = courts.find((c) => c.id === id);
      if (!court?.playerIds) return;
      if (
        await confirm({
          title: `${court.name} 게임을 종료하시겠습니까?`,
          confirmText: '종료',
        })
      ) {
        endCourtGame(id);
        toast.success(`${court.name} 게임이 종료되었습니다. 선수들이 복귀했습니다`);
      }
    },
    [courts, endCourtGame, confirm],
  );

  const handleCancelCourtGame = useCallback(
    async (id: string) => {
      const court = courts.find((c) => c.id === id);
      if (!court?.playerIds) return;
      if (
        await confirm({
          title: `${court.name} 게임을 취소하시겠습니까?`,
          description: '게임 기록이 남지 않고 선수 대기시간이 유지됩니다',
          confirmText: '게임 취소',
          cancelText: '닫기',
        })
      ) {
        cancelCourtGame(id);
        toast.success(`${court.name} 게임이 취소되었습니다`);
      }
    },
    [courts, cancelCourtGame, confirm],
  );

  // 잘못 시작한 게임을 확인 없이 대기열로 되돌린다(같은 4명, 대기 시간 유지).
  const handleReturnToQueue = useCallback(
    (id: string) => {
      const court = courts.find((c) => c.id === id);
      if (!court?.playerIds) return;
      const result = returnCourtGameToQueue(id);
      if (!result.ok) {
        if (result.busyNames.length > 0) {
          toast.error(`${result.busyNames.join(', ')}님이 이미 다른 대기 게임에 있어 되돌릴 수 없습니다`);
        }
        return;
      }
      toast.success(`${court.name} 게임을 대기열로 되돌렸습니다`);
    },
    [courts, returnCourtGameToQueue],
  );

  const handleMoveCourtGame = useCallback(
    (fromCourtId: string, toCourtId: string) => {
      const from = courts.find((c) => c.id === fromCourtId);
      const to = courts.find((c) => c.id === toCourtId);
      if (!from?.playerIds || !to) return;
      moveCourtGame(fromCourtId, toCourtId);
      toast.success(to.playerIds ? `${from.name} ↔ ${to.name} 게임을 맞바꿨습니다` : `${to.name}에 게임을 옮겼습니다`);
    },
    [courts, moveCourtGame],
  );

  // 직접 고른 4명이든 랜덤으로 채운 4명이든 선택 화면이 이미 코트 박스 미리보기로 보여주므로,
  // 결과 확인 단계를 한 번 더 거치지 않고 확정 한 번으로 대기열에 넣는다.
  const handleConfirmPick = useCallback(() => {
    if (selectedPlayers.length !== 4) return;
    const playerIds = selectedPlayers.map((p) => p.id) as [string, string, string, string];
    if (editingQueueItem) {
      const baseIds = editSessionRef.current?.baseIds ?? editingQueueItem.playerIds;
      if (!updateQueueItemPlayers(editingQueueItem.id, playerIds, baseIds)) {
        toast.error('이미 대기열에 있는 선수가 있습니다');
        return;
      }
      endEdit();
      resetPick();
      setOpenSections((prev) => ({ ...prev, queue: true }));
      setMobileTab('queue');
      flashQueue(editingQueueItem.id, `수정됨 · ${editingQueueIndex + 1}번째`);
      toast.success(`대기 ${editingQueueIndex + 1}번 게임의 선수를 바꿨어요`);
      return;
    }
    if (!enqueueGame(playerIds)) {
      toast.error('이미 대기열에 있는 선수가 있습니다');
      return;
    }
    setPendingEnqueue(playerIds);
    resetPick();
  }, [
    selectedPlayers,
    enqueueGame,
    updateQueueItemPlayers,
    editingQueueItem,
    editingQueueIndex,
    endEdit,
    resetPick,
    flashQueue,
  ]);

  // 대기 게임의 4명을 팀 뽑기 선택으로 불러온다(자리 순서 그대로). 진행 중이던 선택은 덮어쓴다.
  const handleEditQueuePlayers = useCallback(
    (queueItemId: string) => {
      const item = queue.find((q) => q.id === queueItemId);
      if (!item) return;
      const picked = item.playerIds
        .map((id) => players.find((p) => p.id === id))
        .filter((p): p is Player => p !== undefined)
        .map((p) => (p.status === 'queued' ? { ...p, status: 'active' as const } : p));
      // 수정 항목을 갈아타도 맨 처음 값을 기억한다
      editSessionRef.current = {
        baseIds: [...item.playerIds],
        prevIncludePlaying: editSessionRef.current?.prevIncludePlaying ?? includePlaying,
      };
      setEditingQueueItemId(queueItemId);
      setSelectedPlayers(picked);
      setIsEditingCustomPick(false);
      if (picked.some((p) => p.status === 'playing')) setIncludePlaying(true);
      goToPickTab();
    },
    [queue, players, includePlaying, setSelectedPlayers, setIsEditingCustomPick, setIncludePlaying, goToPickTab],
  );

  const handleCancelEditQueue = useCallback(() => {
    endEdit();
    resetPick();
  }, [endEdit, resetPick]);

  // 수정 중인 항목이 사라지면 수정 모드를 끝내고 선택도 비운다. 선택에 든 선수 객체는 status를 'active'로 바꾼
  // 사본이라 일반 선택으로 남기면 낡은 값이 된다. (내 배정·취소는 핸들러가 먼저 수정을 끝내므로 여기까지 오지 않는다.)
  useEffect(() => {
    if (editingQueueItemId && !queue.some((q) => q.id === editingQueueItemId)) {
      endEdit();
      resetPick();
      toast.error('대기 게임이 이미 처리돼서 수정을 취소했어요');
    }
  }, [editingQueueItemId, queue, endEdit, resetPick]);

  const handleEditPlayer = useCallback((player: Player) => {
    setEditingPlayer(player);
  }, []);

  const handleUpdatePlayer = useCallback(
    (id: string, updates: Partial<Omit<Player, 'id'>>) => {
      updatePlayer(id, updates);
      toast.success('선수 정보가 수정되었습니다');
    },
    [updatePlayer],
  );

  const handleBulkAction = useCallback(
    (action: BulkAction, ids: string[], options?: { withUndo?: boolean }) => {
      // 선택 후 상태가 바뀌었을 수 있으니 현재 값으로 다시 거른다
      const targets = players.filter((p) => ids.includes(p.id) && canApplyBulkAction(action, p, readyIds.has(p.id)));
      if (targets.length === 0) {
        toast.error('변경할 수 있는 선수가 없습니다');
        return;
      }
      const targetIds = targets.map((p) => p.id);
      const nowIso = new Date().toISOString();
      // 되돌리기용 이전 값은 쓰기 전에 복사해 둔다.
      const undoEntries =
        options?.withUndo && (action === 'rest' || action === 'unattend')
          ? captureUndo(players, targetIds, readyIds)
          : null;
      switch (action) {
        case 'pin':
        case 'unpin':
          targetIds.forEach((id) => updatePlayer(id, { pinned: action === 'pin' }));
          break;
        case 'rest':
          targetIds.forEach((id) => updatePlayer(id, { status: 'resting', pinned: false, waitingSince: null }));
          dropPickedPlayers(targetIds);
          break;
        case 'resume':
          targetIds.forEach((id) => updatePlayer(id, { status: 'active', waitingSince: nowIso }));
          break;
        case 'ready':
        case 'unready':
          setReadyMany(targetIds, action === 'ready');
          break;
        case 'attend':
        case 'unattend':
          targetIds.forEach((id) => setAttending(id, action === 'attend'));
          if (action === 'unattend') dropPickedPlayers(targetIds);
          break;
      }
      if (undoEntries) {
        toast(bulkActionSummary(action, targetIds.length), {
          duration: 5000,
          action: {
            label: '되돌리기',
            onClick: async () => {
              const result = await restoreUndo(
                undoEntries,
                { updatePlayer, setAttending, setReadyMany },
                action === 'unattend' ? 'unattend' : 'rest',
                () => playersRef.current,
              );
              const message = undoMessage(result);
              if (message?.ok) toast.success(message.text);
              else if (message) toast.error(message.text);
            },
          },
        });
      } else {
        toast.success(bulkActionSummary(action, targetIds.length));
      }
    },
    [players, readyIds, updatePlayer, setAttending, setReadyMany, dropPickedPlayers],
  );

  const handleBulkAttending = useCallback(
    (attendingIds: string[]) => {
      setAttendingBulk(attendingIds);
      const message = `오늘 참석자 ${attendingIds.length}명이 설정되었습니다`;
      if (attendingIds.length >= 4) {
        // 프로그램 전환이라 MobileTabBar의 수동 전환 핸들러를 거치지 않고 setter를 직접 호출한다.
        toast.success(message, {
          action: {
            label: '팀 뽑으러 가기',
            onClick: () => {
              setOpenSections((prev) => ({ ...prev, teamPicker: true }));
              setMobileTab('pick');
            },
          },
        });
      } else {
        toast.success(message);
      }
      resetPick();
    },
    [setAttendingBulk, resetPick],
  );

  const handleRemoveGame = useCallback(
    async (id: string) => {
      if (
        await confirm({
          title: '이 게임 기록을 삭제하시겠습니까?',
          confirmText: '삭제',
          variant: 'destructive',
        })
      ) {
        removeGame(id);
        toast.success('게임 기록이 삭제되었습니다');
      }
    },
    [removeGame, confirm],
  );

  const handleResetGames = useCallback(async () => {
    if (games.length === 0) {
      toast.error('삭제할 게임 기록이 없습니다');
      return;
    }
    if (
      await confirm({
        title: '모든 게임 기록을 삭제하시겠습니까?',
        description: '대기 중인 선수의 대기 시간도 함께 초기화됩니다',
        confirmText: '삭제',
        variant: 'destructive',
      })
    ) {
      resetGames();
      resetWaitingTimes();
      toast.success('게임 기록과 대기 시간이 초기화되었습니다');
    }
  }, [games.length, resetGames, resetWaitingTimes, confirm]);

  const handleResetPlayers = useCallback(async () => {
    if (players.length === 0) {
      toast.error('삭제할 선수가 없습니다');
      return;
    }
    if (
      await confirm({
        title: '모든 선수 정보를 삭제하시겠습니까?',
        description: '게임 기록도 함께 삭제됩니다',
        confirmText: '삭제',
        variant: 'destructive',
      })
    ) {
      resetPlayers();
      resetGames();
      resetPick();
      toast.success('선수 목록이 초기화되었습니다');
    }
  }, [players.length, resetPlayers, resetGames, confirm, resetPick]);

  const handleResetPlayerStates = useCallback(async () => {
    if (players.length === 0) {
      toast.error('선수가 없습니다');
      return;
    }

    const hasRestingPlayers = players.some((p) => p.status === 'resting' && p.attending);
    const hasPinnedPlayers = players.some((p) => p.pinned === true);
    const hasReadyPlayers = readyIds.size > 0;

    if (!hasRestingPlayers && !hasPinnedPlayers && !hasReadyPlayers) {
      toast.error('휴식중이거나 필수 포함·준비완료된 선수가 없습니다');
      return;
    }

    if (
      await confirm({
        title: '모든 참석 선수의 휴식 상태·필수 포함·준비완료를 해제하시겠습니까?',
        confirmText: '해제',
      })
    ) {
      const nowIso = new Date().toISOString();
      players.forEach((player) => {
        if (player.attending && (player.status === 'resting' || player.pinned === true)) {
          updatePlayer(player.id, {
            status: player.status === 'resting' ? 'active' : player.status,
            pinned: false,
            waitingSince: player.status === 'resting' ? nowIso : player.waitingSince,
          });
        }
      });
      clearReady();
      toast.success('선수 상태가 초기화되었습니다');
    }
  }, [players, updatePlayer, readyIds, clearReady, confirm]);

  const handleResetAttendance = useCallback(async () => {
    if (!players.some((p) => p.attending)) {
      toast.error('참석 처리된 선수가 없습니다');
      return;
    }
    if (
      await confirm({
        title: '모든 선수의 오늘 참석을 해제하시겠습니까?',
        confirmText: '해제',
      })
    ) {
      setAttendingBulk([]);
      resetPick();
      toast.success('참석이 모두 해제되었습니다');
    }
  }, [players, setAttendingBulk, confirm, resetPick]);

  // 하루 모임을 마칠 때 보통 함께 돌리는 참석 전체 해제 + 게임 기록 삭제를 한 번에 한다.
  // 참석 해제가 대상 선수의 waitingSince를 이미 비우므로 대기 시간 초기화는 따로 하지 않는다.
  const handleWrapUpDay = useCallback(async () => {
    const hasAttending = players.some((p) => p.attending);
    const hasGames = games.length > 0;
    const hasLiveWork = queue.length > 0 || courts.some((c) => c.playerIds !== null);
    if (!hasAttending && !hasGames && !hasLiveWork) {
      toast.error('참석 처리된 선수도, 게임 기록도 없습니다');
      return;
    }
    if (
      await confirm({
        title: '오늘 모임을 마무리하시겠습니까?',
        description: '진행 중인 게임과 대기열을 모두 정리하고, 모든 선수의 참석과 게임 기록을 초기화합니다',
        confirmText: '마무리',
        variant: 'destructive',
      })
    ) {
      // 코트·대기열을 먼저 비운다. 게임중/대기 선수는 참석 해제에서 빠지므로 이걸 안 하면 하루가 안 끝난다.
      if (hasLiveWork) clearCourtsAndQueue();
      if (hasAttending) {
        setAttendingBulk([]);
        resetPick();
      }
      if (hasGames) resetGames();
      toast.success('참석 해제와 게임 기록 초기화를 마쳤습니다');
    }
  }, [players, games.length, courts, queue, clearCourtsAndQueue, setAttendingBulk, resetGames, confirm, resetPick]);

  if (isLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
          <p className="mt-2 text-gray-600">데이터를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  const attendingCount = players.filter((p) => p.attending).length;
  const activeCount = players.filter((p) => p.status === 'active').length;
  const playingCount = players.filter((p) => p.status === 'playing').length;
  const queuedCount = players.filter((p) => p.status === 'queued').length;

  const mobileTabs = [
    { key: 'players', label: '① 인원', badge: attendingCount },
    { key: 'pick', label: '② 팀 뽑기', badge: selectedPlayers.length > 0 ? `${selectedPlayers.length}/4` : '' },
    { key: 'queue', label: '③ 대기', badge: `${queue.length}게임` },
    {
      key: 'courts',
      label: '④ 코트',
      badge: `${courts.filter((c) => c.playerIds !== null).length}/${courts.length}`,
    },
  ];
  /** 모바일에서 현재 탭이 아닌 섹션은 숨긴다(언마운트하지 않음 — 직접 선택 중인 선수 등 상태 보존). */
  const mobileOnly = (section: MobileSection) => (mobileTab === section ? '' : 'hidden md:block');

  return (
    <div className={`container mx-auto px-3 py-4 max-w-4xl max-md:px-0 max-md:py-0 ${MOBILE_TAB_BAR_PADDING}`}>
      {/* Header (모바일: 52px 한 줄로 압축, 목록은 화면 가장자리까지) */}
      <div className="mb-4 flex items-center justify-between max-md:mb-0 max-md:h-[52px] max-md:border-b max-md:bg-white max-md:pl-2 max-md:pr-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.back()}
          aria-label="뒤로"
          className="max-md:h-11 max-md:w-11"
        >
          <ArrowLeft className="h-4 w-4 mr-2 max-md:mr-0" />
        </Button>
        <h1 className="text-xl md:text-2xl font-bold max-md:text-base">번개 게임 관리</h1>
        <Button variant="ghost" size="sm" onClick={() => setIsMoreSheetOpen(true)} className="text-xs max-md:h-11">
          게임 기록 · 초기화
        </Button>
      </div>

      <div className="max-md:px-3">
        <MigrateBanner hasPlayers={players.length > 0} onOpenModal={() => setIsMigrateModalOpen(true)} />
      </div>

      {/* Section 1: Player List */}
      <Collapsible
        open={openSections.playerList}
        onOpenChange={() => toggleSection('playerList')}
        className={mobileOnly('players')}
      >
        <Card className={`mb-3 ${MOBILE_FLAT_CARD} max-md:mb-0`}>
          <CollapsibleTrigger asChild>
            <CardHeader className="pb-3 cursor-pointer select-none hover:bg-gray-50 rounded-t-lg transition-colors max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base md:text-lg">
                  인원 풀 (참석 {attendingCount}/{players.length}명)
                  {(activeCount > 0 || playingCount > 0 || queuedCount > 0) && (
                    <span className="text-sm text-gray-500 ml-2">
                      (활성: {activeCount}
                      {playingCount > 0 && <> · 게임중: {playingCount}</>}
                      {queuedCount > 0 && <> · 대기열: {queuedCount}</>})
                    </span>
                  )}
                </CardTitle>
                <div className="flex items-center gap-1 shrink-0">
                  <ChevronDown
                    className={`h-4 w-4 text-gray-500 transition-transform duration-200 max-md:hidden ${openSections.playerList ? 'rotate-180' : ''}`}
                  />
                </div>
              </div>
            </CardHeader>
          </CollapsibleTrigger>
          <CollapsibleContent forceMount className={COLLAPSIBLE_MOBILE_OPEN}>
            <CardContent className="pt-0 max-md:px-0">
              <PlayerPoolActions
                players={players}
                filter={attendanceFilter}
                onOpenAttendancePicker={() => setIsAttendancePickerOpen(true)}
                onAddPlayerClick={() => setIsAddPlayerModalOpen(true)}
                className="mb-3 max-md:hidden"
              />
              <PlayerList
                players={players}
                onEditPlayer={handleEditPlayer}
                onOpenAttendancePicker={() => setIsAttendancePickerOpen(true)}
                onAddPlayerClick={() => setIsAddPlayerModalOpen(true)}
                filter={attendanceFilter}
                onFilterChange={setAttendanceFilter}
                gameCountsMap={playerGameCounts}
                readyIds={readyIds}
                queuedPlayerIds={queuedPlayerIds}
                onBulkAction={handleBulkAction}
                onGoToPick={goToPickTab}
              />
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {/* Section 3: Team Picker */}
      <Collapsible
        open={openSections.teamPicker}
        onOpenChange={() => toggleSection('teamPicker')}
        className={mobileOnly('pick')}
      >
        <Card className={`mb-3 ${MOBILE_FLAT_CARD} max-md:mb-0`}>
          <CollapsibleTrigger asChild>
            <CardHeader className="pb-3 cursor-pointer select-none hover:bg-gray-50 rounded-t-lg transition-colors max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base md:text-lg">팀 뽑기</CardTitle>
                <div className="flex items-center gap-2 shrink-0">
                  <ChevronDown
                    className={`h-4 w-4 text-gray-500 transition-transform duration-200 max-md:hidden ${openSections.teamPicker ? 'rotate-180' : ''}`}
                  />
                </div>
              </div>
            </CardHeader>
          </CollapsibleTrigger>
          <CollapsibleContent forceMount className={COLLAPSIBLE_MOBILE_OPEN}>
            <CardContent className="pt-0 max-md:px-0">
              <CustomTeamPicker
                players={pickPlayers}
                games={games}
                selectedPlayers={selectedPlayers}
                onSelectedPlayersChange={setSelectedPlayers}
                onConfirm={handleConfirmPick}
                onCancel={resetPick}
                onRandomPick={handleRandomPick}
                onRecommendPick={handleRecommendPick}
                pickMode={pickMode}
                history={pairHistory}
                randomDisabled={randomDisabled}
                includePlaying={includePlaying}
                onIncludePlayingChange={setIncludePlaying}
                onOpenAttendancePicker={() => setIsAttendancePickerOpen(true)}
                isEditingSelection={isEditingCustomPick}
                onEditingSelectionChange={setIsEditingCustomPick}
                queuedPlayerIds={pickQueuedPlayerIds}
                editingQueueNumber={editingQueueItem ? editingQueueIndex + 1 : null}
                onCancelEditQueue={handleCancelEditQueue}
              />
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {/* Section 3.5: Game Queue */}
      <Collapsible
        open={openSections.queue}
        onOpenChange={() => toggleSection('queue')}
        className={mobileOnly('queue')}
      >
        <Card className={`mb-3 ${MOBILE_FLAT_CARD} max-md:mb-0`}>
          <CollapsibleTrigger asChild>
            <CardHeader className="pb-3 cursor-pointer select-none hover:bg-gray-50 rounded-t-lg transition-colors max-md:hidden">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base md:text-lg">
                  대기열
                  {queue.length > 0 && <span className="text-sm text-gray-500 ml-2">({queue.length}게임)</span>}
                </CardTitle>
                <span className="flex items-center text-xs text-gray-600 max-md:hidden">
                  {openSections.queue ? '접기' : '펼치기'}
                  <ChevronDown
                    className={`h-4 w-4 ml-1 text-gray-500 transition-transform duration-200 ${openSections.queue ? 'rotate-180' : ''}`}
                  />
                </span>
              </div>
            </CardHeader>
          </CollapsibleTrigger>
          <CollapsibleContent forceMount className={COLLAPSIBLE_MOBILE_OPEN}>
            <CardContent className="pt-0 max-md:px-0">
              <GameQueue
                queue={queue}
                courts={courts}
                players={players}
                onAssignCourt={handleAssignQueueToCourt}
                onRemove={handleRemoveFromQueue}
                onEditPlayers={handleEditQueuePlayers}
                onMove={moveQueueItem}
                highlight={queueArrival.arrival}
                onGoToCourts={({ addCourt }) => {
                  // 대기 탭에서 빈 코트가 없을 때. 직접 누른 이동이라 맨 위부터 보여준다.
                  setMobileTab('courts');
                  if (addCourt) setIsAddingCourt(true);
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
              />
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {/* Section 4: Court Manager */}
      <Collapsible
        open={openSections.courtManager}
        onOpenChange={() => toggleSection('courtManager')}
        className={mobileOnly('courts')}
      >
        <Card className={`mb-3 ${MOBILE_FLAT_CARD} max-md:mb-0`}>
          <CollapsibleTrigger asChild>
            <CardHeader className="pb-3 cursor-pointer select-none hover:bg-gray-50 rounded-t-lg transition-colors max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base md:text-lg">
                  코트 관리
                  {courts.some((c) => c.playerIds !== null) && (
                    <span className="text-sm text-gray-500 ml-2">
                      (게임중: {courts.filter((c) => c.playerIds !== null).length}개)
                    </span>
                  )}
                </CardTitle>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!openSections.courtManager) toggleSection('courtManager');
                      setIsAddingCourt(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    코트 추가
                  </Button>
                  <ChevronDown
                    className={`h-4 w-4 text-gray-500 transition-transform duration-200 max-md:hidden ${openSections.courtManager ? 'rotate-180' : ''}`}
                  />
                </div>
              </div>
            </CardHeader>
          </CollapsibleTrigger>
          <CollapsibleContent forceMount className={COLLAPSIBLE_MOBILE_OPEN}>
            <CardContent className="pt-0 max-md:px-0">
              <CourtManager
                courts={courts}
                players={players}
                isAdding={isAddingCourt}
                onCancelAdding={() => setIsAddingCourt(false)}
                onAddCourt={handleAddCourt}
                onRemoveCourt={handleRemoveCourt}
                onRenameCourt={handleRenameCourt}
                onEndGame={handleEndCourtGame}
                onCancelGame={handleCancelCourtGame}
                onReturnToQueue={handleReturnToQueue}
                onMoveGame={handleMoveCourtGame}
                highlight={courtArrival.arrival}
                onAssignNext={handleAssignNext}
                canAssignNext={nextAssignable !== null}
                onRequestAdd={() => {
                  if (!openSections.courtManager) toggleSection('courtManager');
                  setIsAddingCourt(true);
                }}
              />
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      <PlayerAddModal
        isOpen={isAddPlayerModalOpen}
        onClose={() => setIsAddPlayerModalOpen(false)}
        onAddPlayer={handleAddPlayer}
      />

      {/* Player Edit Modal */}
      <PlayerEditModal
        player={editingPlayer}
        isOpen={editingPlayer !== null}
        onClose={() => setEditingPlayer(null)}
        onUpdate={handleUpdatePlayer}
        onDelete={handleRemovePlayer}
      />

      {/* Attendance Picker Modal */}
      <AttendancePickerModal
        isOpen={isAttendancePickerOpen}
        onClose={() => setIsAttendancePickerOpen(false)}
        players={players}
        onConfirm={handleBulkAttending}
      />

      <Sheet open={isMoreSheetOpen} onOpenChange={setIsMoreSheetOpen}>
        <SheetContent className="flex flex-col">
          <SheetHeader className="shrink-0">
            <SheetTitle>게임 기록 ({games.length}) · 초기화</SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-y-auto scroll-fade px-4">
            <GameHistory games={games} players={players} onRemoveGame={handleRemoveGame} />
          </div>
          <div className="shrink-0 px-4 pb-6 border-t pt-4">
            <h3 className="text-sm font-medium mb-2">초기화</h3>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={handleWrapUpDay} variant="destructive" size="sm" className="col-span-2">
                모임 마무리
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowIndividualReset((v) => !v)}
                aria-expanded={showIndividualReset}
                className="col-span-2 text-xs text-gray-600"
              >
                개별 초기화 {showIndividualReset ? '▴' : '▾'}
              </Button>
              {showIndividualReset && (
                <>
                  <Button onClick={handleResetPlayerStates} variant="secondary" size="sm">
                    상태 초기화
                  </Button>
                  <Button onClick={handleResetAttendance} variant="secondary" size="sm">
                    참석 전체 해제
                  </Button>
                  <Button onClick={handleResetGames} variant="outline" size="sm">
                    게임 기록 초기화
                  </Button>
                  <Button onClick={handleResetPlayers} variant="destructive" size="sm">
                    선수 목록 초기화
                  </Button>
                </>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-2">
              ⚠️ 모임 마무리: 진행 중인 게임·대기열 정리 + 참석 해제 + 게임 기록 삭제
              {showIndividualReset &&
                ' | 상태 초기화: 휴식·필수포함·준비완료 해제 | 참석 해제: 오늘 참석 전원 off | 게임/선수 초기화: 되돌릴 수 없음'}
            </p>
          </div>
        </SheetContent>
      </Sheet>

      {/* 이메일로 처음 가입해 돌아온 사람은 온보딩 모달이 함께 뜬다. 온보딩을 먼저 보여주고,
          끝나거나 닫히면 이어서 띄운다(열림 상태 자체는 그대로 두므로 플래그 처리와 무관하다). */}
      <MigrateModal
        isOpen={isMigrateModalOpen && !emailOnboarding.isPending}
        onClose={() => setIsMigrateModalOpen(false)}
        players={players}
      />

      <MobileTabBar tabs={mobileTabs} active={mobileTab} onChange={(key) => setMobileTab(key as MobileSection)} />
    </div>
  );
}
