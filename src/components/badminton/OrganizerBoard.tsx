'use client';

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Plus, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { useBoardRealtime } from '@/hooks/useBoardRealtime';
import { useReadyFlags } from '@/hooks/useReadyFlags';
import { Player } from '@/hooks/useGameManager';
import PlayerList, {
  PlayerPoolActions,
  AttendanceFilter,
  BulkAction,
  canApplyBulkAction,
  bulkActionSummary,
} from '@/components/game-manager/PlayerList';
import PlayerAddModal from '@/components/game-manager/PlayerAddModal';
import PlayerEditModal from '@/components/game-manager/PlayerEditModal';
import RosterManageModal from '@/components/badminton/RosterManageModal';
import LinkRequestsModal from '@/components/badminton/LinkRequestsModal';
import { useLinkRequests } from '@/hooks/useLinkRequests';
import AttendancePickerModal from '@/components/game-manager/AttendancePickerModal';
import CustomTeamPicker from '@/components/game-manager/CustomTeamPicker';
import GameHistory from '@/components/game-manager/GameHistory';
import CourtManager from '@/components/game-manager/CourtManager';
import GameQueue from '@/components/game-manager/GameQueue';
import { buildPairHistory } from '@/utils/pairHistory';
import { useTeamPickSelection } from '@/hooks/useTeamPickSelection';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { notifyGameStarted } from '@/lib/push';
import { useArrivalHighlight, samePlayerSet } from '@/hooks/useArrivalHighlight';
import MobileTabBar, { MOBILE_FLAT_CARD } from '@/components/layout/MobileTabBar';
import { useIsMobile } from '@/hooks/useIsMobile';
import { captureUndo, restoreUndo, undoMessage } from '@/utils/bulkUndo';

type MobileSection = 'players' | 'pick' | 'queue' | 'courts';

interface OrganizerBoardProps {
  sessionId: string;
  /** "게임 기록 · 초기화" 시트 개폐 상태. 트리거 버튼은 부모(세션 상세 페이지)의 "게임 관리"
   *  타이틀과 같은 줄에 렌더링되므로, 시트 콘텐츠를 소유한 이 컴포넌트가 상태를 controlled prop으로 받는다. */
  isMoreSheetOpen: boolean;
  onMoreSheetOpenChange: (open: boolean) => void;
}

export default function OrganizerBoard({ sessionId, isMoreSheetOpen, onMoreSheetOpenChange }: OrganizerBoardProps) {
  const confirm = useConfirm();
  const isMobile = useIsMobile();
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
    isLoading,
  } = useBoardRealtime(sessionId);
  const { readyIds, setReadyMany, removeReady, pruneReady } = useReadyFlags(`board-ready-${sessionId}`);
  // 확인 창·되돌리기처럼 await 뒤에 실행되는 핸들러가 옛 클로저가 아니라 최신 상태를 보게 한다.
  const playersRef = useRef(players);
  playersRef.current = players;
  const courtsRef = useRef(courts);
  courtsRef.current = courts;

  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [isAddPlayerModalOpen, setIsAddPlayerModalOpen] = useState(false);
  const [isAddingCourt, setIsAddingCourt] = useState(false);
  const [isAttendancePickerOpen, setIsAttendancePickerOpen] = useState(false);
  const [isRosterOpen, setIsRosterOpen] = useState(false);
  const [isLinkRequestsOpen, setIsLinkRequestsOpen] = useState(false);
  const {
    requests: linkRequests,
    busyIds: linkBusyIds,
    approve: approveLink,
    reject: rejectLink,
  } = useLinkRequests(sessionId);
  const [leftTab, setLeftTab] = useState<'pool' | 'pick'>('pool');
  // 모바일 전용 하단 탭. 인원/팀뽑기는 왼쪽 카드의 leftTab과 같은 화면이라 서로 맞춘다.
  const [mobileTab, setMobileTab] = useState<MobileSection>('players');
  const handleMobileTab = useCallback((key: string) => {
    const next = key as MobileSection;
    setMobileTab(next);
    if (next === 'players') setLeftTab('pool');
    if (next === 'pick') setLeftTab('pick');
  }, []);
  // 대기 탭에서 빈 코트가 없을 때의 [코트 추가하러 가기]/[코트 탭으로 가기]. 직접 누른 이동이라 맨 위부터 보여준다.
  const handleGoToCourts = useCallback(({ addCourt }: { addCourt: boolean }) => {
    setMobileTab('courts');
    if (addCourt) setIsAddingCourt(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);
  // 인원 탭 하단 "다음: 팀 뽑기" 바. 사용자가 직접 누른 이동이라 새 탭을 맨 위부터 보여준다.
  const goToPickTab = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setLeftTab('pick');
    setMobileTab('pick');
  }, []);
  // 대기열이 접혀 있으면 처음 쓰는 운영자가 "게임이 어디 쌓이는지" 못 찾아서 기본은 펼친다.
  const [isQueueExpanded, setIsQueueExpanded] = useState(true);
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceFilter>('attending');
  // 확정 요청 중에는 뽑은 4명을 화면에 남겨 두고 버튼만 잠근다. 예전처럼 먼저 비우면
  // 응답이 올 때까지 팀이 화면 어디에도 없는 공백이 생겨 "어디 갔지?"가 된다.
  const [isSubmittingGame, setIsSubmittingGame] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [showIndividualReset, setShowIndividualReset] = useState(false);
  /** 게임 종료 요청이 진행 중인 코트. endCourtGame은 실시간 스냅샷이 갱신되기까지 2~3초 걸려 별도 피드백이 필요하다. */
  const [endingCourtId, setEndingCourtId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<{ queueItemId: string; courtId: string } | null>(null);
  /** 대기열로 되돌리는 요청이 진행 중인 코트. 종료·배정·이동과 겹치지 않게 잠근다. */
  const [returningCourtId, setReturningCourtId] = useState<string | null>(null);
  const assigningRef = useRef(assigning);
  assigningRef.current = assigning;
  const queueArrival = useArrivalHighlight();
  const courtArrival = useArrivalHighlight();
  // 방금 내가 확정한 4명. enqueueGame은 성공 시 loadSnapshot까지 끝낸 뒤 true를 돌려주므로,
  // 이 값을 세팅한 다음 렌더의 queue에는 새 항목이 이미 들어 있다 — 아래 effect가 그걸 찾아 강조한다.
  const [pendingEnqueue, setPendingEnqueue] = useState<string[] | null>(null);
  // 의존성 배열에 멤버 접근식을 넣지 않도록 안정적인 함수를 꺼내 둔다.
  const flashQueue = queueArrival.flash;
  const flashCourt = courtArrival.flash;

  useEffect(() => {
    if (!pendingEnqueue) return;
    setPendingEnqueue(null);
    const idx = queue.findIndex((q) => samePlayerSet(q.playerIds, pendingEnqueue));
    if (idx === -1) {
      // 그 사이 다른 운영자가 배정·취소했으면 강조할 대상이 없다.
      toast.success('대기열에 추가했어요');
      return;
    }
    setIsQueueExpanded(true);
    setMobileTab('queue');
    flashQueue(queue[idx].id, `방금 추가 · ${idx + 1}번째`);
    toast.success(`대기열 ${idx + 1}번째로 추가했어요`);
  }, [pendingEnqueue, queue, flashQueue]);

  // 대기 게임에 속한 선수 — 직접 선택에서 중복 대기를 막는다
  const queuedPlayerIds = useMemo(() => new Set(queue.flatMap((q) => q.playerIds)), [queue]);
  // 대기 게임 수정 중인 항목. 그 항목의 4명은 대기 중이어도 후보로 다시 고를 수 있어야 하므로
  // 팀 뽑기(훅·피커)에는 이 항목을 뺀 대기 선수/상태를 넘긴다. 인원 풀(PlayerList)은 원래 값을 쓴다.
  const [editingQueueItemId, setEditingQueueItemId] = useState<string | null>(null);
  const editingQueueItemIdRef = useRef(editingQueueItemId);
  editingQueueItemIdRef.current = editingQueueItemId;
  // 수정을 시작할 때의 값: 항목의 player_ids(그사이 다른 운영진이 바꿨는지 서버에서 비교)와 게임중 포함 스위치(끝나면 복원).
  const editSessionRef = useRef<{ baseIds: string[]; prevIncludePlaying: boolean } | null>(null);
  // 내가 직접 확정/배정/취소한 수정 중 항목. 그 항목이 사라지는 건 정상이라 "이미 처리됐다"는 토스트를 막는다.
  // 렌더와 await 이후 코드의 선후가 정해져 있지 않아 finally에서 비우지 않고, 수정이 끝날 때(endEdit) 비운다.
  const selfHandledItemRef = useRef<string | null>(null);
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
    selfHandledItemRef.current = null;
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
  // realtime 갱신으로 players 배열이 새로 만들어져도 실제 참석자가 바뀔 때만 정리가 돈다.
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
    (playerData: Omit<Player, 'id' | 'status' | 'attending' | 'waitingSince'>) => addPlayer(playerData),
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
        if (!(await removePlayer(id))) return;
        removeReady(id);
        toast.success('선수가 삭제되었습니다');
        dropPickedPlayers([id]);
      }
    },
    [players, removePlayer, removeReady, dropPickedPlayers, confirm],
  );

  const handleAssignQueueToCourt = useCallback(
    async (queueItemId: string, courtId: string) => {
      if (assigning || returningCourtId) return;
      const court = courts.find((c) => c.id === courtId);
      const prevTab = mobileTab;
      setAssigning({ queueItemId, courtId });
      const wasEditing = editingQueueItemIdRef.current === queueItemId;
      if (wasEditing) selfHandledItemRef.current = queueItemId;
      // 모바일: 쓰기가 끝나길(2~3초) 기다리지 않고 바로 코트 탭으로 간다. 안 그러면 그동안 대기열이 빈 채로 보인다.
      // 프로그램 전환이라 MobileTabBar의 수동 전환(스크롤 맨 위)을 거치지 않고 setter를 직접 부른다.
      setMobileTab('courts');
      if (isMobile && prevTab !== 'courts') window.scrollTo({ top: 0, behavior: 'auto' });
      try {
        if (await assignQueueToCourt(queueItemId, courtId)) {
          if (wasEditing && editingQueueItemIdRef.current === queueItemId) {
            endEdit();
            resetPick();
          }
          flashCourt(courtId, '게임 시작');
          toast.success(`${court?.name ?? '코트'}에서 게임을 시작했어요`);
          // 대기열 항목 id가 곧 board_games.id 다. 기다리지 않는다 — 알림 실패가 보드 조작을 막으면 안 된다.
          notifyGameStarted(queueItemId);
        } else {
          // 실패하면 그 사이 다른 탭으로 가지 않은 경우에만 원래 탭으로 돌려보낸다.
          setMobileTab((cur) => (cur === 'courts' ? prevTab : cur));
        }
      } finally {
        setAssigning(null);
      }
    },
    [assigning, returningCourtId, assignQueueToCourt, courts, flashCourt, mobileTab, isMobile, endEdit, resetPick],
  );

  // 빈 코트에 바로 넣을 수 있는 첫 대기 게임 — 4명 모두 다른 코트에서 게임중이 아니어야 한다
  const nextAssignable = useMemo(
    () => queue.find((q) => q.playerIds.every((id) => players.find((p) => p.id === id)?.status !== 'playing')) ?? null,
    [queue, players],
  );
  const handleAssignNext = useCallback(
    (courtId: string) => {
      if (nextAssignable) void handleAssignQueueToCourt(nextAssignable.id, courtId);
    },
    [nextAssignable, handleAssignQueueToCourt],
  );

  const handleMoveQueueItem = useCallback(
    async (queueItemId: string, direction: 'up' | 'down') => {
      if (moving || returningCourtId) return;
      setMoving(queueItemId);
      try {
        await moveQueueItem(queueItemId, direction);
      } finally {
        setMoving(null);
      }
    },
    [moving, returningCourtId, moveQueueItem],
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
        if (editingQueueItemIdRef.current === queueItemId) selfHandledItemRef.current = queueItemId;
        if (await removeFromQueue(queueItemId)) {
          if (editingQueueItemIdRef.current === queueItemId) {
            endEdit();
            resetPick();
          }
          toast.success('대기열에서 취소되었습니다');
        }
      }
    },
    [removeFromQueue, confirm, endEdit, resetPick],
  );

  const handleRemoveCourt = useCallback(
    (id: string) => {
      // 모바일은 확인 창을 거쳐 오므로 그 사이 게임이 올라갔을 수 있다. 호출 시점의 최신 코트로 판단한다.
      const court = courtsRef.current.find((c) => c.id === id);
      if (!court) return;
      if (court.playerIds !== null || assigningRef.current?.courtId === id) {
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
      if (!court?.playerIds || returningCourtId) return;
      if (
        await confirm({
          title: `${court.name} 게임을 종료하시겠습니까?`,
          confirmText: '종료',
        })
      ) {
        setEndingCourtId(id);
        try {
          if (await endCourtGame(id)) {
            toast.success(`${court.name} 게임이 종료되었습니다. 선수들이 복귀했습니다`);
          }
        } finally {
          // 다른 코트 종료가 그 사이 시작됐으면 그 잠금은 남겨 둔다
          setEndingCourtId((cur) => (cur === id ? null : cur));
        }
      }
    },
    [courts, endCourtGame, confirm, returningCourtId],
  );

  const handleCancelCourtGame = useCallback(
    async (id: string) => {
      const court = courts.find((c) => c.id === id);
      if (!court?.playerIds) return;
      if (
        await confirm({
          title: `${court.name} 게임을 취소하시겠습니까?`,
          description: '게임 기록이 남지 않습니다',
          confirmText: '게임 취소',
          cancelText: '닫기',
        })
      ) {
        if (await cancelCourtGame(id)) {
          toast.success(`${court.name} 게임이 취소되었습니다`);
        }
      }
    },
    [courts, cancelCourtGame, confirm],
  );

  // 잘못 시작한 게임을 확인 없이 대기열로 되돌린다. 같은 4명이 원래 대기 순서 그대로 돌아오고 코트는 빈다.
  const handleReturnToQueue = useCallback(
    async (id: string) => {
      const court = courts.find((c) => c.id === id);
      if (!court?.playerIds) return;
      if (endingCourtId || assigning || moving || returningCourtId) return;
      setReturningCourtId(id);
      try {
        if (await returnCourtGameToQueue(id)) {
          toast.success(`${court.name} 게임을 대기열로 되돌렸습니다`);
        }
      } finally {
        setReturningCourtId(null);
      }
    },
    [courts, endingCourtId, assigning, moving, returningCourtId, returnCourtGameToQueue],
  );

  const handleMoveCourtGame = useCallback(
    async (fromCourtId: string, toCourtId: string) => {
      const from = courts.find((c) => c.id === fromCourtId);
      const to = courts.find((c) => c.id === toCourtId);
      if (!from?.playerIds || !to || returningCourtId) return;
      if (await moveCourtGame(fromCourtId, toCourtId)) {
        toast.success(
          to.playerIds ? `${from.name} ↔ ${to.name} 게임을 맞바꿨습니다` : `${to.name}에 게임을 옮겼습니다`,
        );
      }
    },
    [courts, moveCourtGame, returningCourtId],
  );

  // 직접 고른 4명이든 랜덤으로 채운 4명이든 선택 화면이 이미 코트 박스 미리보기로 보여주므로,
  // 결과 확인 단계를 한 번 더 거치지 않고 확정 한 번으로 대기열에 넣는다.
  const handleConfirmPick = useCallback(async () => {
    if (selectedPlayers.length !== 4 || isSubmittingGame) return;
    const picked = selectedPlayers;
    const playerIds = picked.map((p) => p.id) as [string, string, string, string];
    setIsSubmittingGame(true);
    try {
      if (editingQueueItem) {
        // 대기 게임 수정: 항목은 그대로 두고 선수만 바꾼다(대기 순서 유지)
        const itemId = editingQueueItem.id;
        const number = editingQueueIndex + 1;
        selfHandledItemRef.current = itemId;
        const baseIds = editSessionRef.current?.baseIds ?? editingQueueItem.playerIds;
        if (await updateQueueItemPlayers(itemId, playerIds, baseIds)) {
          endEdit();
          resetPick();
          setIsQueueExpanded(true);
          setMobileTab('queue');
          flashQueue(itemId, `수정됨 · ${number}번째`);
          toast.success(`대기 ${number}번 게임의 선수를 바꿨어요`);
        } else if (editingQueueItemIdRef.current === itemId) {
          // 항목이 그사이 사라졌다면 effect가 수정 모드를 끝내므로, 아직 수정 중일 때만 선택을 되살린다
          setSelectedPlayers(picked);
          setIsEditingCustomPick(false);
        }
        return;
      }
      if (await enqueueGame(playerIds)) {
        resetPick();
        setPendingEnqueue(playerIds);
      } else {
        // 요청 도중 board_games 삽입이 실시간으로 반영돼 4명이 잠깐 queued로 보이면, 선택 훅이 "더는 고를 수
        // 없는 선수"로 보고 선택에서 빼 버린다. 실패 시 enqueueGame은 되돌린 뒤 스냅샷을 다시 읽으므로,
        // 고른 4명을 되살려 바로 다시 시도할 수 있게 한다(그 사이 정말 대기열에 들어간 사람은 훅이 다시 뺀다).
        setSelectedPlayers(picked);
        setIsEditingCustomPick(false);
      }
    } finally {
      setIsSubmittingGame(false);
    }
  }, [
    selectedPlayers,
    isSubmittingGame,
    enqueueGame,
    updateQueueItemPlayers,
    editingQueueItem,
    editingQueueIndex,
    endEdit,
    flashQueue,
    resetPick,
    setSelectedPlayers,
    setIsEditingCustomPick,
  ]);

  // 대기 게임의 4명을 팀 뽑기 선택으로 불러온다(자리 순서 그대로). 진행 중이던 선택은 덮어쓴다.
  const handleEditQueuePlayers = useCallback(
    (queueItemId: string) => {
      if (isSubmittingGame) return;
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
      selfHandledItemRef.current = null;
      setEditingQueueItemId(queueItemId);
      setSelectedPlayers(picked);
      setIsEditingCustomPick(false);
      if (picked.some((p) => p.status === 'playing')) setIncludePlaying(true);
      goToPickTab();
    },
    [
      isSubmittingGame,
      queue,
      players,
      includePlaying,
      setSelectedPlayers,
      setIsEditingCustomPick,
      setIncludePlaying,
      goToPickTab,
    ],
  );

  const handleCancelEditQueue = useCallback(() => {
    endEdit();
    resetPick();
  }, [endEdit, resetPick]);

  // 수정 중인 항목이 사라지면(내 배정·취소·확정 실패, 또는 다른 운영진의 처리) 수정 모드를 끝내고 선택도 비운다.
  // 선택에 든 선수 객체는 status가 'active'로 바뀐 사본이라 일반 선택으로 남기면 낡은 값이 된다.
  // 토스트는 내가 한 일이 아닐 때만 띄운다.
  useEffect(() => {
    if (editingQueueItemId && !queue.some((q) => q.id === editingQueueItemId)) {
      const selfHandled = selfHandledItemRef.current === editingQueueItemId;
      endEdit();
      resetPick();
      if (!selfHandled) toast.error('대기 게임이 이미 처리돼서 수정을 취소했어요');
    }
  }, [editingQueueItemId, queue, endEdit, resetPick]);

  const handleEditPlayer = useCallback((player: Player) => setEditingPlayer(player), []);

  const handleUpdatePlayer = useCallback(
    (id: string, updates: Partial<Omit<Player, 'id'>>) => {
      updatePlayer(id, updates);
    },
    [updatePlayer],
  );

  const handleBulkAction = useCallback(
    async (action: BulkAction, ids: string[], options?: { withUndo?: boolean }) => {
      // 선택 후 상태가 바뀌었을 수 있으니 현재 값으로 다시 거른다
      const targets = players.filter((p) => ids.includes(p.id) && canApplyBulkAction(action, p, readyIds.has(p.id)));
      if (targets.length === 0) {
        toast.error('변경할 수 있는 선수가 없습니다');
        return;
      }
      const targetIds = targets.map((p) => p.id);
      const nowIso = new Date().toISOString();
      // 되돌리기용 이전 값은 쓰기 전에 지금 state에서 복사해 둔다. 쓰기 뒤에 ref에서 읽으면 이미 바뀐 값이다.
      const undoEntries =
        options?.withUndo && (action === 'rest' || action === 'unattend')
          ? captureUndo(players, targetIds, readyIds)
          : null;
      let results: boolean[];
      switch (action) {
        case 'pin':
        case 'unpin':
          results = await Promise.all(targetIds.map((id) => updatePlayer(id, { pinned: action === 'pin' })));
          break;
        case 'rest':
          dropPickedPlayers(targetIds);
          results = await Promise.all(
            targetIds.map((id) => updatePlayer(id, { status: 'resting', pinned: false, waitingSince: null })),
          );
          break;
        case 'resume':
          results = await Promise.all(
            targetIds.map((id) => updatePlayer(id, { status: 'active', waitingSince: nowIso })),
          );
          break;
        case 'ready':
        case 'unready':
          setReadyMany(targetIds, action === 'ready');
          results = targetIds.map(() => true);
          break;
        case 'attend':
        case 'unattend':
          if (action === 'unattend') dropPickedPlayers(targetIds);
          results = await Promise.all(targetIds.map((id) => setAttending(id, action === 'attend')));
          break;
      }
      const okCount = results.filter(Boolean).length;
      if (okCount === 0) return;
      if (undoEntries) {
        const okIds = new Set(targetIds.filter((_, i) => results[i]));
        const toRestore = undoEntries.filter((e) => okIds.has(e.id));
        toast(bulkActionSummary(action, okCount), {
          duration: 5000,
          action: {
            label: '되돌리기',
            onClick: async () => {
              const result = await restoreUndo(
                toRestore,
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
        toast.success(bulkActionSummary(action, okCount));
      }
    },
    [players, readyIds, updatePlayer, setAttending, setReadyMany, dropPickedPlayers],
  );

  const handleBulkAttending = useCallback(
    async (attendingIds: string[]) => {
      resetPick();
      if (await setAttendingBulk(attendingIds)) {
        const message = `오늘 참석자 ${attendingIds.length}명이 설정되었습니다`;
        if (attendingIds.length >= 4) {
          // 프로그램 전환이라 MobileTabBar의 수동 전환 핸들러를 거치지 않고 setter를 직접 호출한다.
          toast.success(message, {
            action: {
              label: '팀 뽑으러 가기',
              onClick: () => {
                setLeftTab('pick');
                setMobileTab('pick');
              },
            },
          });
        } else {
          toast.success(message);
        }
      }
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
        if (await removeGame(id)) {
          toast.success('게임 기록이 삭제되었습니다');
        }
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
      const [gamesReset, waitingReset] = await Promise.all([resetGames(), resetWaitingTimes()]);
      if (gamesReset && waitingReset) {
        toast.success('게임 기록과 대기 시간이 초기화되었습니다');
      }
    }
  }, [games.length, resetGames, resetWaitingTimes, confirm]);

  const handleToggleOneTime = useCallback(
    async (id: string) => {
      const player = players.find((p) => p.id === id);
      if (!player || player.participantType === 'user') return;
      const next = !player.isOneTime;
      if (await updatePlayer(id, { isOneTime: next })) {
        toast.success(`${player.name} 선수를 ${next ? '1회성' : '고정'} 게스트로 바꿨습니다`);
      }
    },
    [players, updatePlayer],
  );

  // 인원 관리 모달에서 체크한 선수들을 삭제한다. 모달 선택에서 뺄 id(삭제됨 + 게임중·대기중으로 제외됨)를 반환한다. 취소/실패는 빈 배열.
  const handleRemoveSelected = useCallback(
    async (ids: string[]): Promise<string[]> => {
      if (ids.length === 0) return [];
      const userCount = players.filter((p) => ids.includes(p.id) && p.participantType === 'user').length;
      const busyNote = '게임중이거나 대기열에 있는 사람은 제외됩니다';
      if (
        !(await confirm({
          title: `선택한 ${ids.length}명을 삭제하시겠습니까?`,
          description: userCount > 0 ? `로그인 참가자 ${userCount}명은 모임에서 나가게 됩니다. ${busyNote}` : busyNote,
          confirmText: '삭제',
          variant: 'destructive',
        }))
      ) {
        return [];
      }
      const result = await removePlayers(ids);
      if (!result) return [];
      const { removedIds, skippedBusy, failedIds } = result;
      removedIds.forEach((id) => removeReady(id));
      // 선택에 실제로 삭제된 사람이 있을 때만 그 사람들을 뺀다.
      dropPickedPlayers(removedIds);
      const skippedNote = skippedBusy.length > 0 ? `게임중·대기중이라 ${skippedBusy.length}명을 남겨 두었습니다` : '';
      if (removedIds.length > 0) {
        toast.success(`${removedIds.length}명을 삭제했습니다` + (skippedNote ? `, ${skippedNote}` : ''));
      } else if (failedIds.length === 0) {
        toast('삭제된 사람이 없습니다' + (skippedNote ? `. ${skippedNote}` : ''));
      }
      if (failedIds.length > 0) toast.error(`${failedIds.length}명은 삭제하지 못했습니다. 다시 시도해주세요`);
      return [...removedIds, ...skippedBusy];
    },
    [players, confirm, removePlayers, removeReady, dropPickedPlayers],
  );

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
      resetPick();
      if (await setAttendingBulk([])) {
        toast.success('참석이 모두 해제되었습니다');
      }
    }
  }, [players, setAttendingBulk, confirm, resetPick]);

  // 하루 모임을 마칠 때 보통 함께 돌리는 두 초기화(참석 전체 해제 + 게임 기록 삭제)를 한 번에 한다.
  // 대기 시간 초기화는 부르지 않는다. 참석 해제가 대상 선수의 waiting_since를 이미 비우고,
  // 둘을 동시에 돌리면 같은 행의 waiting_since를 서로 다른 값으로 쓰는 경쟁이 생긴다.
  const handleWrapUpDay = useCallback(async () => {
    const hasAttending = players.some((p) => p.attending);
    const hasGames = games.length > 0;
    const playingCourts = courts.filter((c) => c.playerIds !== null);
    const hasLiveWork = playingCourts.length > 0 || queue.length > 0;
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
      // 순서대로 하나씩 — 첫 실패에서 멈춘다(실패 알림은 각 함수가 이미 띄운다).
      for (const court of playingCourts) {
        if (!(await cancelCourtGame(court.id))) return;
      }
      for (const item of queue) {
        if (!(await removeFromQueue(item.id))) return;
      }
      if (hasAttending) resetPick();
      const [attendanceReset, gamesReset] = await Promise.all([
        hasAttending ? setAttendingBulk([]) : Promise.resolve(true),
        hasGames ? resetGames() : Promise.resolve(true),
      ]);
      if (attendanceReset && gamesReset) {
        toast.success('참석 해제와 게임 기록 초기화를 마쳤습니다');
      }
    }
  }, [
    players,
    games.length,
    courts,
    queue,
    cancelCourtGame,
    removeFromQueue,
    setAttendingBulk,
    resetGames,
    confirm,
    resetPick,
  ]);

  const handleResetWaitingTimes = useCallback(async () => {
    if (!players.some((p) => p.status === 'active')) {
      toast.error('대기 중인 선수가 없습니다');
      return;
    }
    if (
      await confirm({
        title: '대기 중인 선수 전원의 대기 시간을 초기화하시겠습니까?',
        confirmText: '초기화',
      })
    ) {
      if (await resetWaitingTimes()) {
        toast.success('대기 시간이 초기화되었습니다');
      }
    }
  }, [players, resetWaitingTimes, confirm]);

  // 모바일에서 활성 탭이 아닌 섹션은 숨긴다. 데스크톱에서는 flex 아이템이라 max-md로만 숨긴다.
  const mobileOnly = (sections: MobileSection[]) => (sections.includes(mobileTab) ? '' : 'max-md:hidden');

  if (isLoading) {
    return (
      <div className="py-8 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
        <p className="mt-2 text-gray-600">보드 데이터를 불러오는 중...</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 max-md:gap-0 md:h-full md:overflow-hidden">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-md:gap-0 md:flex-1 md:min-h-0">
        {/* 왼쪽: 인원 풀 / 팀 뽑기 탭 전환 — 활성 탭이 컬럼 전체 높이를 쓰고 그 안에서만 스크롤된다 */}
        <Card className={`md:min-h-0 ${MOBILE_FLAT_CARD} ${mobileOnly(['players', 'pick'])}`}>
          <Tabs
            value={leftTab}
            onValueChange={(v) => {
              setLeftTab(v as 'pool' | 'pick');
              setMobileTab(v === 'pool' ? 'players' : 'pick');
            }}
            className="gap-3 max-md:gap-0 md:flex-1 md:min-h-0"
          >
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-6 max-md:hidden">
              <TabsList className="max-md:hidden">
                <TabsTrigger value="pool">인원 풀</TabsTrigger>
                <TabsTrigger value="pick">팀 뽑기</TabsTrigger>
              </TabsList>
              <div className="hidden md:flex items-center gap-2 shrink-0">
                {leftTab === 'pool' ? (
                  <PlayerPoolActions
                    players={players}
                    filter={attendanceFilter}
                    onOpenAttendancePicker={() => setIsAttendancePickerOpen(true)}
                    onOpenRosterManage={() => setIsRosterOpen(true)}
                    linkRequestCount={linkRequests.length}
                    onOpenLinkRequests={() => setIsLinkRequestsOpen(true)}
                    onAddPlayerClick={() => setIsAddPlayerModalOpen(true)}
                  />
                ) : null}
              </div>
            </div>

            {/* forceMount: 팀 뽑기 탭에 다녀와도 PlayerList(선택 모드 등 로컬 상태)가 언마운트되지 않게 한다.
                비활성일 땐 data-state 변형으로 숨긴다(md:flex가 hidden 속성을 덮어쓰기 때문). */}
            <TabsContent
              value="pool"
              forceMount
              className="flex-none px-6 pb-6 max-md:px-0 max-md:pb-0 md:flex md:flex-col md:flex-1 md:min-h-0 data-[state=inactive]:hidden"
            >
              {/* 모바일의 액션 버튼(참석자 체크·선수 등록·인원 관리·연결 요청)은 PlayerList 머리말이 직접 그린다 */}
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
                onOpenRosterManage={() => setIsRosterOpen(true)}
                linkRequestCount={linkRequests.length}
                onOpenLinkRequests={() => setIsLinkRequestsOpen(true)}
                onGoToPick={goToPickTab}
                boundedOnDesktop
              />
            </TabsContent>

            <TabsContent
              value="pick"
              className="flex-none px-6 pb-6 max-md:px-0 max-md:pb-0 md:flex md:flex-col md:flex-1 md:min-h-0"
            >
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
                boundedOnDesktop
                isSubmitting={isSubmittingGame}
              />
            </TabsContent>
          </Tabs>
        </Card>

        {/* 오른쪽: 코트 관리 + 대기열 (세로로 쌓임). 대기열이 상대적으로 덜 중요해 기본 접힘 —
            접힌 동안은 코트 관리(flex-1)가 남는 세로 공간을 전부 차지한다 */}
        <div className="flex flex-col gap-3 md:min-h-0 max-md:contents">
          <Card className={`gap-3 md:flex-1 md:min-h-0 ${MOBILE_FLAT_CARD} ${mobileOnly(['courts'])}`}>
            <CardHeader className="shrink-0 pb-3 max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base md:text-lg">
                  코트 관리
                  {courts.some((c) => c.playerIds !== null) && (
                    <span className="text-sm text-gray-500 ml-2">
                      (게임중: {courts.filter((c) => c.playerIds !== null).length}개)
                    </span>
                  )}
                </CardTitle>
                <Button size="sm" variant="outline" onClick={() => setIsAddingCourt(true)} className="shrink-0">
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  코트 추가
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0 max-md:px-0 md:flex md:flex-col md:flex-1 md:min-h-0">
              <CourtManager
                courts={courts}
                players={players}
                isAdding={isAddingCourt}
                onCancelAdding={() => setIsAddingCourt(false)}
                onAddCourt={addCourt}
                onRemoveCourt={handleRemoveCourt}
                onRenameCourt={renameCourt}
                onEndGame={handleEndCourtGame}
                onCancelGame={handleCancelCourtGame}
                onReturnToQueue={handleReturnToQueue}
                onMoveGame={handleMoveCourtGame}
                highlight={courtArrival.arrival}
                onAssignNext={handleAssignNext}
                canAssignNext={nextAssignable !== null}
                assigningNext={assigning !== null || moving !== null || returningCourtId !== null}
                endingCourtId={endingCourtId}
                onRequestAdd={() => setIsAddingCourt(true)}
                assigningCourtId={assigning?.courtId ?? null}
              />
            </CardContent>
          </Card>

          <Card
            className={`gap-3 ${isQueueExpanded ? 'md:flex-1 md:min-h-0' : 'shrink-0'} ${MOBILE_FLAT_CARD} ${mobileOnly(['queue'])}`}
          >
            <CardHeader className="shrink-0 pb-3 max-md:hidden">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base md:text-lg">
                  대기열
                  {queue.length > 0 && <span className="text-sm text-gray-500 ml-2">({queue.length}게임)</span>}
                </CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsQueueExpanded((v) => !v)}
                  className="text-xs text-gray-600 max-md:hidden"
                >
                  {isQueueExpanded ? '접기' : '펼치기'}
                  {isQueueExpanded ? <ChevronUp className="h-4 w-4 ml-1" /> : <ChevronDown className="h-4 w-4 ml-1" />}
                </Button>
              </div>
            </CardHeader>
            {/* 모바일은 탭 자체가 대기열이라 항상 렌더하고, 데스크톱만 접힘 상태에서 숨긴다 */}
            <CardContent
              className={`pt-0 max-md:px-0 md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade ${isQueueExpanded ? '' : 'md:hidden'}`}
            >
              <GameQueue
                queue={queue}
                courts={courts}
                players={players}
                onAssignCourt={handleAssignQueueToCourt}
                onRemove={handleRemoveFromQueue}
                onEditPlayers={handleEditQueuePlayers}
                onMove={handleMoveQueueItem}
                moving={moving}
                assigning={assigning}
                highlight={queueArrival.arrival}
                onGoToCourts={handleGoToCourts}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <Sheet open={isMoreSheetOpen} onOpenChange={onMoreSheetOpenChange}>
        <SheetContent className="flex flex-col">
          <SheetHeader className="shrink-0">
            <SheetTitle>게임 기록 · 초기화</SheetTitle>
          </SheetHeader>

          <div className="flex-1 min-h-0 overflow-y-auto scroll-fade px-4">
            <GameHistory games={games} players={players} onRemoveGame={handleRemoveGame} />
          </div>

          <div className="shrink-0 px-4 pb-6 border-t pt-4">
            <h3 className="text-sm font-medium mb-2">초기화</h3>
            <div className="grid grid-cols-1 gap-2">
              <Button onClick={handleWrapUpDay} variant="destructive" size="sm">
                모임 마무리
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowIndividualReset((v) => !v)}
                aria-expanded={showIndividualReset}
                className="text-xs text-gray-600"
              >
                개별 초기화 {showIndividualReset ? '▴' : '▾'}
              </Button>
              {showIndividualReset && (
                <>
                  <Button onClick={handleResetWaitingTimes} variant="secondary" size="sm">
                    대기 시간 초기화
                  </Button>
                  <Button onClick={handleResetAttendance} variant="secondary" size="sm">
                    참석 전체 해제
                  </Button>
                  <Button onClick={handleResetGames} variant="outline" size="sm">
                    게임 기록 초기화
                  </Button>
                </>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <PlayerEditModal
        player={editingPlayer}
        isOpen={editingPlayer !== null}
        onClose={() => setEditingPlayer(null)}
        onUpdate={handleUpdatePlayer}
        showOneTime
      />

      {/* 수정·등록 모달이 열려 있는 동안은 인원 관리 모달을 숨긴다(상태는 유지). 같은 z-50 다이얼로그를
          겹치면 Radix 포커스 트랩이 서로 싸울 수 있어, 닫고 여는 대신 한 번에 하나만 보이게 한다. */}
      <RosterManageModal
        isOpen={isRosterOpen && editingPlayer === null && !isAddPlayerModalOpen}
        onClose={() => setIsRosterOpen(false)}
        players={players}
        onAddPlayerClick={() => setIsAddPlayerModalOpen(true)}
        onEditPlayer={handleEditPlayer}
        onRemovePlayer={handleRemovePlayer}
        onToggleOneTime={handleToggleOneTime}
        onRemoveSelected={handleRemoveSelected}
      />

      <LinkRequestsModal
        isOpen={isLinkRequestsOpen}
        onClose={() => setIsLinkRequestsOpen(false)}
        requests={linkRequests}
        busyIds={linkBusyIds}
        onApprove={approveLink}
        onReject={rejectLink}
      />

      <AttendancePickerModal
        isOpen={isAttendancePickerOpen}
        onClose={() => setIsAttendancePickerOpen(false)}
        players={players}
        onConfirm={handleBulkAttending}
      />

      <PlayerAddModal
        isOpen={isAddPlayerModalOpen}
        onClose={() => setIsAddPlayerModalOpen(false)}
        onAddPlayer={handleAddPlayer}
        showOneTime
      />

      <MobileTabBar
        tabs={[
          { key: 'players', label: '① 인원', badge: players.filter((p) => p.attending).length },
          { key: 'pick', label: '② 팀 뽑기', badge: selectedPlayers.length > 0 ? `${selectedPlayers.length}/4` : '' },
          { key: 'queue', label: '③ 대기', badge: `${queue.length}게임` },
          {
            key: 'courts',
            label: '④ 코트',
            badge: `${courts.filter((c) => c.playerIds !== null).length}/${courts.length}`,
          },
        ]}
        active={mobileTab}
        onChange={handleMobileTab}
      />
    </div>
  );
}
