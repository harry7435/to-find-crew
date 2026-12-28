'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { Player } from '@/hooks/useGameManager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Trophy,
  Pencil,
  Coffee,
  Play,
  Star,
  Swords,
  Clock,
  ListChecks,
  CheckCircle2,
  UserPlus,
  Users,
  UserMinus,
  Check,
  Link2,
  ChevronDown,
  ArrowRight,
} from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { formatWaiting } from '@/utils/formatElapsed';
import { useTicker } from '@/hooks/useTicker';
import { useIsMobile } from '@/hooks/useIsMobile';

export type AttendanceFilter = 'all' | 'attending' | 'absent';
type SortOption = 'name' | 'wait' | 'game';

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE = 10;

export type BulkAction = 'pin' | 'unpin' | 'rest' | 'resume' | 'ready' | 'unready' | 'attend' | 'unattend';

/** 한 명이 이 일괄 동작의 대상이 될 수 있는지. 버튼 노출(전원 충족)과 핸들러의 재검증이 같은 규칙을 쓴다. */
export function canApplyBulkAction(action: BulkAction, player: Player, isReady: boolean): boolean {
  const attending = player.attending === true;
  switch (action) {
    case 'pin':
      return attending && player.status === 'active' && !player.pinned;
    case 'unpin':
      return player.pinned === true;
    case 'rest':
      return attending && player.status === 'active';
    case 'resume':
      return attending && player.status === 'resting';
    case 'ready':
      return attending && !isReady;
    case 'unready':
      return attending && isReady;
    case 'attend':
      return !attending;
    case 'unattend':
      return attending && player.status !== 'playing' && player.status !== 'queued';
  }
}

/** 일괄 변경 결과 토스트 문구. 선수마다 토스트를 띄우지 않고 한 번만 보여준다. */
export function bulkActionSummary(action: BulkAction, count: number): string {
  const phrase: Record<BulkAction, string> = {
    pin: '필수 포함으로 바꿨습니다',
    unpin: '필수 포함에서 뺐습니다',
    rest: '휴식으로 바꿨습니다',
    resume: '게임에 복귀시켰습니다',
    ready: '준비완료로 바꿨습니다',
    unready: '준비완료에서 뺐습니다',
    attend: '참석 처리했습니다',
    unattend: '참석 해제했습니다',
  };
  return `${count}명을 ${phrase[action]}`;
}

const BULK_ACTIONS: { action: BulkAction; label: string; icon: typeof Star }[] = [
  { action: 'pin', label: '필수 포함', icon: Star },
  { action: 'unpin', label: '필수 포함 해제', icon: Star },
  { action: 'rest', label: '휴식', icon: Coffee },
  { action: 'resume', label: '게임 복귀', icon: Play },
  { action: 'ready', label: '준비완료', icon: CheckCircle2 },
  { action: 'unready', label: '준비완료 해제', icon: CheckCircle2 },
  { action: 'attend', label: '참석 처리', icon: UserPlus },
  { action: 'unattend', label: '참석 해제', icon: UserMinus },
];

interface PlayerListProps {
  players: Player[];
  onEditPlayer: (player: Player) => void;
  onOpenAttendancePicker: () => void;
  /** 등록된 선수가 0명일 때 빈 상태에서 등록 진입점을 연다. 보드와 체험판 모두 등록 모달. */
  onAddPlayerClick: () => void;
  filter: AttendanceFilter;
  onFilterChange: (filter: AttendanceFilter) => void;
  gameCountsMap?: Map<string, number>;
  readyIds: Set<string>;
  /** 대기열 게임에 들어 있는 선수 id. 게임중 선수에게 '다음 대기' 배지를 단다. */
  queuedPlayerIds?: Set<string>;
  /** 선택한 선수 전원에게 같은 상태 변경을 적용한다. 전원이 자격을 갖춘 동작만 버튼으로 나온다.
   *  withUndo: 모바일 선택 모드의 휴식·참석 해제. 확인창 없이 바로 적용하고 '되돌리기' 토스트를 띄워 달라는 뜻이다. */
  onBulkAction: (action: BulkAction, ids: string[], options?: { withUndo?: boolean }) => void | Promise<unknown>;
  /** 모바일 인원 탭 머리말의 보조 진입점. 없으면(체험판) 인원 관리 버튼·연결 요청 줄을 숨긴다. */
  onOpenRosterManage?: () => void;
  linkRequestCount?: number;
  onOpenLinkRequests?: () => void;
  /** 모바일 하단 "다음: 팀 뽑기" 바. 탭 전환은 부모가 맡는다. */
  onGoToPick?: () => void;
  /** 화면 높이에 고정된 보드(OrganizerBoard) 안에 있는지. true면 데스크톱에서 고정이 풀린 낮은 화면일 때
   *  목록이 끝없이 길어지지 않도록 높이를 제한한다. 고정된 상태(board-fit)에선 칸 높이를 그대로 채운다.
   *  CustomTeamPicker의 boundedOnDesktop과 같은 약속이다. */
  boundedOnDesktop?: boolean;
}

function getSkillLevelColor(level: string): string {
  switch (level) {
    case 'S':
      return 'bg-red-100 text-red-800';
    case 'A':
      return 'bg-orange-100 text-orange-800';
    case 'B':
      return 'bg-yellow-100 text-yellow-800';
    case 'C':
      return 'bg-blue-100 text-blue-800';
    case 'D':
      return 'bg-green-100 text-green-800';
    case 'E':
      return 'bg-gray-100 text-gray-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
}

function getGenderIcon(gender?: 'male' | 'female'): string {
  if (!gender) return '👤';
  return gender === 'male' ? '♂️' : '♀️';
}

function getGenderColor(gender?: 'male' | 'female'): string {
  if (gender === 'male') return 'text-blue-600';
  if (gender === 'female') return 'text-pink-600';
  return 'text-gray-400';
}

interface PlayerPoolActionsProps {
  players: Player[];
  filter: AttendanceFilter;
  onOpenAttendancePicker: () => void;
  /** 없으면(체험판) 인원 관리 버튼을 숨긴다. */
  onOpenRosterManage?: () => void;
  onAddPlayerClick: () => void;
  /** 대기 중인 등록 명단 연결 요청 수. 0이거나 없으면 버튼을 숨긴다. */
  linkRequestCount?: number;
  onOpenLinkRequests?: () => void;
  className?: string;
}

/** 인원 풀 상단 액션 줄: [참석자 선택] [인원 관리] [선수 등록].
 *  목록 안 빈 상태에 같은 동작의 가운데 버튼이 있으면 이 줄에선 숨겨 중복을 없앤다. */
export function PlayerPoolActions({
  players,
  filter,
  onOpenAttendancePicker,
  onOpenRosterManage,
  onAddPlayerClick,
  linkRequestCount = 0,
  onOpenLinkRequests,
  className = '',
}: PlayerPoolActionsProps) {
  const attendingCount = players.filter((p) => p.attending).length;
  const absentCount = players.length - attendingCount;
  const hideAttendance = filter === 'attending' && attendingCount === 0 && absentCount > 0;
  const hideAdd = players.length === 0;
  return (
    <div className={`flex items-center justify-end gap-1.5 ${className}`}>
      {!hideAttendance && (
        <Button size="sm" variant="outline" onClick={onOpenAttendancePicker} className="text-xs px-2.5">
          <ListChecks className="h-3.5 w-3.5 mr-1" />
          참석자 선택
        </Button>
      )}
      {onOpenLinkRequests && linkRequestCount > 0 && (
        <Button size="sm" variant="outline" onClick={onOpenLinkRequests} className="text-xs px-2.5">
          <Link2 className="h-3.5 w-3.5 mr-1" />
          연결 요청 {linkRequestCount}
        </Button>
      )}
      {onOpenRosterManage && (
        <Button size="sm" variant="outline" onClick={onOpenRosterManage} className="text-xs px-2.5">
          <Users className="h-3.5 w-3.5 mr-1" />
          인원 관리
        </Button>
      )}
      {!hideAdd && (
        <Button size="sm" variant="outline" onClick={onAddPlayerClick} className="text-xs px-2.5">
          <UserPlus className="h-3.5 w-3.5 mr-1" />
          선수 등록
        </Button>
      )}
    </div>
  );
}

export default function PlayerList({
  players,
  onEditPlayer,
  onOpenAttendancePicker,
  onAddPlayerClick,
  filter,
  onFilterChange,
  gameCountsMap,
  readyIds,
  queuedPlayerIds,
  onBulkAction,
  onOpenRosterManage,
  linkRequestCount = 0,
  onOpenLinkRequests,
  onGoToPick,
  boundedOnDesktop = false,
}: PlayerListProps) {
  const now = useTicker();
  const isMobile = useIsMobile();
  const [sort, setSort] = useState<SortOption>('name');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // 모바일 전용 UI 상태. 행을 눌러 고르는 건 '선택' 모드에서만 가능하다.
  const [selectionMode, setSelectionMode] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const attendingCount = players.filter((p) => p.attending).length;
  const absentCount = players.length - attendingCount;
  const waitingCount = players.filter((p) => p.attending && p.status === 'active').length;
  const playingCount = players.filter((p) => p.attending && p.status === 'playing').length;
  const queuedCount = players.filter((p) => p.attending && p.status === 'queued').length;

  const filteredPlayers = players.filter((p) => {
    if (filter === 'attending') return p.attending === true;
    if (filter === 'absent') return !p.attending;
    return true;
  });

  const sortedPlayers = [...filteredPlayers].sort((a, b) => {
    if (sort === 'wait') {
      const aT = a.waitingSince ? new Date(a.waitingSince).getTime() : Number.POSITIVE_INFINITY;
      const bT = b.waitingSince ? new Date(b.waitingSince).getTime() : Number.POSITIVE_INFINITY;
      if (aT !== bT) return aT - bT;
      return a.name.localeCompare(b.name, 'ko');
    }
    if (sort === 'game') {
      const aCount = gameCountsMap?.get(a.id) || 0;
      const bCount = gameCountsMap?.get(b.id) || 0;
      if (aCount !== bCount) return aCount - bCount;
      return a.name.localeCompare(b.name, 'ko');
    }
    return a.name.localeCompare(b.name, 'ko');
  });

  // 필터가 바뀌면 선택을 비우고, 보이는 목록에서 빠진 선수(예: 참석 필터에서 참석 해제)는 선택에서 뺀다.
  const visibleIdsKey = sortedPlayers.map((p) => p.id).join(',');
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter]);
  useEffect(() => {
    const visible = new Set(visibleIdsKey ? visibleIdsKey.split(',') : []);
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visibleIdsKey]);

  const selectedPlayers = sortedPlayers.filter((p) => selectedIds.has(p.id));
  const selectedCount = selectedPlayers.length;
  const availableActions = useMemo(
    () =>
      selectedPlayers.length === 0
        ? []
        : BULK_ACTIONS.filter(({ action }) =>
            selectedPlayers.every((p) => canApplyBulkAction(action, p, readyIds.has(p.id))),
          ),
    [selectedPlayers, readyIds],
  );

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // 일괄 변경 뒤에는 선택을 비워, 다음 동작에서 이전 선택을 일일이 해제하지 않게 한다.
  // 실패 시 각 보드 핸들러가 토스트로 알리므로 결과를 기다리지 않는다.
  const applyBulkAction = (action: BulkAction, ids: string[], options?: { withUndo?: boolean }) => {
    setSelectedIds(new Set());
    void onBulkAction(action, ids, options);
  };

  const handleCardKeyDown = (e: KeyboardEvent<HTMLDivElement>, id: string) => {
    // 카드 안 수정 버튼에서 올라온 키 입력은 무시한다
    if (e.target !== e.currentTarget) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggleSelected(id);
    }
  };

  const actionBar =
    selectedCount > 0 ? (
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-gray-200 bg-white px-3 py-2 text-xs shadow-[0_-2px_8px_rgba(0,0,0,0.06)] max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:z-40 md:fixed md:bottom-6 md:left-1/2 md:z-40 md:max-w-[calc(100vw-3rem)] md:-translate-x-1/2 md:rounded-xl md:border md:px-4 md:shadow-lg"
        role="region"
        aria-label="선택한 선수 일괄 변경"
      >
        <span className="font-semibold text-gray-900">{selectedCount}명 선택</span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() => setSelectedIds(new Set(sortedPlayers.map((p) => p.id)))}
        >
          전체 선택
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs"
          onClick={() => setSelectedIds(new Set())}
        >
          선택 해제
        </Button>
        <span className="hidden h-4 w-px bg-gray-200 sm:block" aria-hidden />
        {availableActions.length === 0 ? (
          <span className="text-gray-500">함께 바꿀 수 있는 상태가 없어요</span>
        ) : (
          availableActions.map(({ action, label, icon: Icon }) => (
            <Button
              key={action}
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs"
              onClick={() =>
                applyBulkAction(
                  action,
                  selectedPlayers.map((p) => p.id),
                )
              }
            >
              <Icon className="h-3.5 w-3.5 mr-1" />
              {label}
            </Button>
          ))
        )}
      </div>
    ) : null;

  // 모바일: 행을 꾹 누르면 선택 모드로 들어가며 그 선수를 고른다. 상태는 바꾸지 않으므로
  // 스크롤 중 닿아도 사고가 나지 않게, 손가락이 조금이라도 움직이면 취소한다.
  const longPressRef = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const cancelLongPress = () => {
    if (longPressRef.current) clearTimeout(longPressRef.current.timer);
    longPressRef.current = null;
  };
  useEffect(() => cancelLongPress, []);
  const longPressHandlers = (id: string) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return; // 연필 버튼은 제외
      cancelLongPress();
      const timer = setTimeout(() => {
        longPressRef.current = null;
        setSelectionMode(true);
        setSelectedIds(new Set([id]));
        navigator.vibrate?.(10);
      }, LONG_PRESS_MS);
      longPressRef.current = { timer, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const start = longPressRef.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_MOVE_TOLERANCE) cancelLongPress();
    },
    onPointerUp: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onPointerLeave: cancelLongPress,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  });

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setMoreOpen(false);
  };

  const renderMobile = () => {
    const filterLabel = filter === 'attending' ? '참석자' : filter === 'all' ? '전체' : '미참석';
    const sortLabel = sort === 'name' ? '가나다순' : sort === 'wait' ? '대기시간순' : '게임수순';
    const canRest = availableActions.some((a) => a.action === 'rest');
    const canUnattend = availableActions.some((a) => a.action === 'unattend');
    const moreActions = availableActions.filter((a) => a.action !== 'rest' && a.action !== 'unattend');
    const hasPlayers = players.length > 0;
    const showNextBar = !selectionMode && hasPlayers && (attendingCount === 0 || attendingCount >= 4);
    const showBottomBar = selectionMode || showNextBar;
    const selectedIdList = selectedPlayers.map((p) => p.id);

    const statusOf = (player: Player) => {
      if (player.status === 'playing') {
        return (
          <span className="flex items-center gap-1">
            {queuedPlayerIds?.has(player.id) && (
              <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">
                다음 대기
              </span>
            )}
            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">게임중</span>
          </span>
        );
      }
      if (player.status === 'queued') {
        return (
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800">대기열</span>
        );
      }
      if (player.attending !== true) return <span className="text-[13px] text-gray-500">미참석</span>;
      if (player.status === 'resting') return <span className="text-[13px] text-orange-700">휴식중</span>;
      const label = formatWaiting(player.waitingSince, now);
      return <span className="text-[13px] text-blue-800">{label ? `쉬는 중 ${label}` : '쉬는 중'}</span>;
    };

    const rowBody = (player: Player) => {
      const gameCount = gameCountsMap?.get(player.id) || 0;
      const dim = player.attending !== true || player.status === 'resting';
      const meta = [
        player.skillLevel,
        player.isOneTime ? '게스트' : null,
        gameCount > 0 ? `${gameCount}게임` : null,
        readyIds.has(player.id) && player.attending ? '준비완료' : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        <>
          <span
            className={`min-w-0 truncate text-base font-medium ${dim ? 'text-gray-500' : getGenderColor(player.gender)}`}
          >
            {player.pinned === true && <span aria-label="필수 포함">★ </span>}
            {player.name}
          </span>
          {meta && <span className="shrink-0 text-xs text-gray-500">{meta}</span>}
          <span className="flex-1" />
          {statusOf(player)}
        </>
      );
    };

    return (
      <div className="flex flex-col">
        {selectionMode ? (
          <>
            <div className="sticky top-16 z-30 flex h-[52px] items-center gap-1 bg-blue-900 pl-4 pr-2 text-white">
              <span className="font-bold">{selectedCount}명 선택됨</span>
              <span className="flex-1" />
              <button
                type="button"
                className="h-11 px-3 text-sm"
                onClick={() => setSelectedIds(new Set(sortedPlayers.map((p) => p.id)))}
              >
                전체 선택
              </button>
              <button
                type="button"
                className="h-11 rounded-[10px] bg-white px-3 text-sm font-bold text-blue-900"
                onClick={exitSelectionMode}
              >
                완료
              </button>
            </div>
            <p className="px-4 py-3 text-[13px] text-gray-600">
              함께 바꿀 사람을 고르세요. 아래 버튼을 누르기 전엔 아무것도 바뀌지 않아요
            </p>
          </>
        ) : (
          <div className="flex flex-col gap-2.5 px-4 pb-2 pt-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">오늘 참석 {attendingCount}명</h2>
              <div className="flex items-center">
                {onOpenRosterManage && (
                  <button
                    type="button"
                    className="h-11 px-2 text-sm font-medium text-blue-600"
                    onClick={onOpenRosterManage}
                  >
                    인원 관리
                  </button>
                )}
                {hasPlayers && (
                  <button
                    type="button"
                    className="h-11 px-2 text-sm font-medium text-blue-600"
                    onClick={() => setSelectionMode(true)}
                  >
                    선택
                  </button>
                )}
              </div>
            </div>
            {hasPlayers && (
              <div className="flex gap-1.5">
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
                  쉬는 중 {waitingCount}
                </span>
                <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                  게임중 {playingCount}
                </span>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
                  대기열 {queuedCount}
                </span>
              </div>
            )}
            {onOpenLinkRequests && linkRequestCount > 0 && (
              <button
                type="button"
                onClick={onOpenLinkRequests}
                className="flex h-11 items-center justify-center gap-1.5 rounded-[10px] border border-amber-300 bg-amber-50 text-sm font-medium text-amber-900"
              >
                <Link2 className="h-4 w-4" />
                연결 요청 {linkRequestCount}
              </button>
            )}
            {hasPlayers && (
              <div className="flex gap-2">
                {attendingCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenAttendancePicker}
                    className="flex h-11 flex-1 items-center justify-center rounded-[10px] border border-gray-300 bg-white text-sm font-medium"
                  >
                    참석자 체크
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAddPlayerClick}
                  className="flex h-11 flex-1 items-center justify-center rounded-[10px] border border-gray-300 bg-white text-sm font-medium"
                >
                  선수 등록
                </button>
              </div>
            )}
            {hasPlayers && (
              <>
                <button
                  type="button"
                  aria-expanded={viewOpen}
                  onClick={() => setViewOpen((v) => !v)}
                  className="flex h-11 items-center gap-1 self-start text-[13px] text-gray-600"
                >
                  보기: {filterLabel} · {sortLabel}
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${viewOpen ? 'rotate-180' : ''}`} />
                </button>
                {viewOpen && (
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-3 overflow-hidden rounded-md border border-gray-200 text-sm">
                      {(['all', 'attending', 'absent'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => onFilterChange(f)}
                          className={`h-11 transition-colors ${filter === f ? 'bg-blue-500 text-white' : 'bg-white text-gray-600'}`}
                        >
                          {f === 'all'
                            ? `전체 ${players.length}`
                            : f === 'attending'
                              ? `참석 ${attendingCount}`
                              : `미참석 ${absentCount}`}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 overflow-hidden rounded-md border border-gray-200 text-sm">
                      {(
                        [
                          ['name', '가나다순'],
                          ['wait', '대기시간순'],
                          ['game', '게임수순'],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setSort(value)}
                          className={`h-11 transition-colors ${sort === value ? 'bg-blue-500 text-white' : 'bg-white text-gray-600'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {players.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-gray-500">
            <p className="text-sm">&apos;선수 등록&apos; 버튼으로 오늘 온 사람을 추가하세요</p>
            <Button size="lg" className="h-11" onClick={onAddPlayerClick}>
              <UserPlus className="h-3.5 w-3.5 mr-1" />
              선수 등록
            </Button>
          </div>
        ) : sortedPlayers.length === 0 && filter === 'attending' && absentCount > 0 ? (
          <div className="px-4 py-10 text-center text-sm text-gray-500">오늘 온 사람부터 체크하세요</div>
        ) : sortedPlayers.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-gray-500">해당 조건의 선수가 없습니다</div>
        ) : (
          <div className="border-t border-gray-100">
            {sortedPlayers.map((player) => {
              const rowClass = 'flex min-h-[60px] items-center gap-2 border-b border-gray-100 bg-white';
              if (selectionMode) {
                const isSelected = selectedIds.has(player.id);
                return (
                  <div
                    key={player.id}
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={player.name}
                    tabIndex={0}
                    onClick={() => toggleSelected(player.id)}
                    onKeyDown={(e) => handleCardKeyDown(e, player.id)}
                    className={`${rowClass} cursor-pointer px-4 ${isSelected ? 'bg-blue-50' : ''}`}
                  >
                    <span
                      aria-hidden
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
                        isSelected ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="h-4 w-4" />}
                    </span>
                    {rowBody(player)}
                  </div>
                );
              }
              // 행을 짧게 누르면 아무 일도 없다. 스크롤하다 닿아서 뭔가 바뀌는 사고를 막으려는 의도다.
              // 꾹 누르면 선택 모드로 들어간다(상태는 바꾸지 않는다).
              return (
                <div
                  key={player.id}
                  data-testid="player-row"
                  {...longPressHandlers(player.id)}
                  className={`${rowClass} select-none pl-4 pr-1 [-webkit-touch-callout:none]`}
                >
                  {rowBody(player)}
                  <button
                    type="button"
                    aria-label={`${player.name} 수정`}
                    disabled={player.status === 'playing' || player.status === 'queued'}
                    onClick={() => onEditPlayer(player)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500 disabled:opacity-40"
                  >
                    <Pencil className="h-[18px] w-[18px]" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {showBottomBar && <div aria-hidden className="h-24" />}

        {selectionMode && (
          <div
            role="region"
            aria-label="선택한 선수 일괄 변경"
            className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex gap-2 border-t border-gray-200 bg-white px-4 py-2.5"
          >
            <button
              type="button"
              disabled={!canRest}
              onClick={() => applyBulkAction('rest', selectedIdList, { withUndo: true })}
              className="h-12 flex-1 rounded-xl border border-gray-300 bg-white text-[15px] font-medium disabled:opacity-40"
            >
              휴식
            </button>
            <button
              type="button"
              disabled={!canUnattend}
              onClick={() => applyBulkAction('unattend', selectedIdList, { withUndo: true })}
              className="h-12 flex-1 rounded-xl border border-gray-300 bg-white text-[15px] font-medium disabled:opacity-40"
            >
              참석 해제
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => setMoreOpen(true)}
              className="h-12 flex-[0.8] rounded-xl border border-gray-300 bg-white text-[15px] font-medium disabled:opacity-40"
            >
              더보기
            </button>
          </div>
        )}

        {showNextBar && (
          <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 border-t border-gray-200 bg-white px-4 py-2.5">
            {attendingCount === 0 ? (
              <button
                type="button"
                onClick={onOpenAttendancePicker}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-gray-900 text-base font-bold text-white"
              >
                참석자 체크
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToPick}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 text-base font-bold text-white"
              >
                다음: 팀 뽑기
                <ArrowRight className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        )}

        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetContent side="bottom" className="gap-2 rounded-t-2xl pb-6">
            <SheetHeader>
              <SheetTitle>{selectedCount}명에게 적용</SheetTitle>
              <SheetDescription className="sr-only">선택한 선수에게 한 번에 적용할 변경을 고릅니다</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col px-2">
              {moreActions.length === 0 ? (
                <p className="px-2 py-4 text-sm text-gray-500">함께 바꿀 수 있는 상태가 없어요</p>
              ) : (
                moreActions.map(({ action, label, icon: Icon }) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      applyBulkAction(action, selectedIdList);
                    }}
                    className="flex h-12 items-center gap-3 rounded-lg px-3 text-left text-[15px] active:bg-gray-100"
                  >
                    <Icon className="h-4 w-4 text-gray-500" />
                    {label}
                  </button>
                ))
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    );
  };

  if (isMobile) return renderMobile();

  return (
    <div className="flex flex-col gap-3 md:h-full md:min-h-0">
      {/* 상단 컨트롤 (고정): 필터 + 현황 카운트 한 줄 */}
      <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex rounded-md border border-gray-200 overflow-hidden text-xs">
          {(['all', 'attending', 'absent'] as const).map((f) => (
            <button
              key={f}
              onClick={() => onFilterChange(f)}
              className={`px-3 py-1.5 transition-colors ${
                filter === f ? 'bg-blue-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {f === 'all'
                ? `전체 ${players.length}`
                : f === 'attending'
                  ? `참석 ${attendingCount}`
                  : `미참석 ${absentCount}`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
          <span>
            쉬는 중 <b className="text-blue-600 font-semibold">{waitingCount}명</b>
          </span>
          <span>
            게임중 <b className="text-gray-900 font-semibold">{playingCount}명</b>
          </span>
          {queuedCount > 0 && (
            <span>
              대기열 <b className="text-purple-600 font-semibold">{queuedCount}명</b>
            </span>
          )}
        </div>
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-gray-400 font-medium">정렬</span>
        <div className="flex rounded-md border border-gray-200 overflow-hidden">
          {(
            [
              ['name', '가나다순'],
              ['wait', '대기시간순'],
              ['game', '게임수순'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setSort(value)}
              className={`px-3 py-1.5 transition-colors ${
                sort === value ? 'bg-blue-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {players.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center text-gray-500">
          <p className="text-sm">&apos;선수 등록&apos; 버튼으로 오늘 온 사람을 추가하세요</p>
          <Button size="sm" onClick={onAddPlayerClick}>
            <UserPlus className="h-3.5 w-3.5 mr-1" />
            선수 등록
          </Button>
        </div>
      ) : sortedPlayers.length === 0 && filter === 'attending' && absentCount > 0 ? (
        // 코드로 참가한 사람은 미참석으로 들어오므로, 첫 화면이 "0명"으로 막히지 않게 참석 처리로 바로 안내한다.
        <div className="flex flex-col items-center gap-3 py-10 text-center text-gray-500">
          <p className="text-sm">오늘 온 사람부터 체크하세요</p>
          <Button size="sm" onClick={onOpenAttendancePicker}>
            <ListChecks className="h-3.5 w-3.5 mr-1" />
            참석자 선택
          </Button>
        </div>
      ) : sortedPlayers.length === 0 ? (
        <div className="text-center py-6 text-gray-500 text-sm">해당 조건의 선수가 없습니다</div>
      ) : (
        // content-start 필수 — md 이상에서 flex-1로 높이를 확정받는데 grid의 align-content
        // 기본값이 stretch라, 행이 적으면 카드가 남는 세로 공간만큼 늘어져 버린다
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 content-start gap-2 md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade ${
            selectedCount > 0 ? 'max-md:pb-28 md:pb-20' : ''
          } ${boundedOnDesktop ? 'md:max-h-[65vh] board-fit:max-h-none' : ''}`}
        >
          {sortedPlayers.map((player) => {
            const gameCount = gameCountsMap?.get(player.id) || 0;
            const isResting = player.status === 'resting';
            const isPlaying = player.status === 'playing';
            const isQueued = player.status === 'queued';
            const isPinned = player.pinned === true;
            const isAttending = player.attending === true;
            const isReady = readyIds.has(player.id);
            const waitingLabel =
              player.status === 'active' || player.status === 'queued' ? formatWaiting(player.waitingSince, now) : null;
            const isSelected = selectedIds.has(player.id);
            return (
              <div
                key={player.id}
                role="checkbox"
                aria-checked={isSelected}
                aria-label={player.name}
                tabIndex={0}
                onClick={() => toggleSelected(player.id)}
                onKeyDown={(e) => handleCardKeyDown(e, player.id)}
                className={`relative flex cursor-pointer flex-col gap-1 p-2 pr-9 border rounded-lg hover:shadow-md transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 ${
                  isPlaying
                    ? 'bg-green-50 border-green-300'
                    : isQueued
                      ? 'bg-purple-50 border-purple-200'
                      : !isAttending
                        ? 'bg-gray-50 opacity-60'
                        : isResting
                          ? 'bg-gray-50 opacity-80'
                          : isPinned
                            ? 'bg-yellow-50 border-yellow-300'
                            : ''
                } ${isSelected ? 'border-blue-500 ring-2 ring-inset ring-blue-500' : ''}`}
              >
                <div className="absolute top-1 right-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0"
                    title="수정"
                    aria-label="수정"
                    disabled={isPlaying || isQueued}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditPlayer(player);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    aria-hidden
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      isSelected ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <span
                    className={`text-base md:text-lg font-semibold ${
                      !isAttending || isResting ? 'text-gray-500' : getGenderColor(player.gender)
                    }`}
                  >
                    {player.name}
                  </span>
                  <span className={`text-lg shrink-0 ${getGenderColor(player.gender)}`}>
                    {getGenderIcon(player.gender)}
                  </span>
                  {player.skillLevel && (
                    <Badge className={getSkillLevelColor(player.skillLevel)}>{player.skillLevel}</Badge>
                  )}
                  {player.isOneTime && (
                    <Badge variant="outline" className="bg-slate-100 text-slate-600 border-slate-300">
                      게스트
                    </Badge>
                  )}
                  {filter === 'all' && !isAttending && (
                    <Badge variant="outline" className="bg-gray-100 text-gray-500 border-gray-300">
                      미참석
                    </Badge>
                  )}
                  {isPlaying && (
                    <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300">
                      <Swords className="h-3 w-3 mr-1" />
                      게임중
                    </Badge>
                  )}
                  {isPlaying && queuedPlayerIds?.has(player.id) && (
                    <Badge variant="outline" className="bg-purple-100 text-purple-800 border-purple-300">
                      다음 대기
                    </Badge>
                  )}
                  {isQueued && (
                    <Badge variant="outline" className="bg-purple-100 text-purple-800 border-purple-300">
                      대기열
                    </Badge>
                  )}
                  {isResting && isAttending && (
                    <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">
                      <Coffee className="h-3 w-3 mr-1" />
                      휴식중
                    </Badge>
                  )}
                  {isPinned && (
                    <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-yellow-300">
                      <Star className="h-3 w-3 mr-1" />
                      필수 포함
                    </Badge>
                  )}
                  {isReady && isAttending && (
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      준비완료
                    </Badge>
                  )}
                  {waitingLabel && (
                    <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                      <Clock className="h-3 w-3 mr-1" />
                      {waitingLabel}
                    </Badge>
                  )}
                </div>
                {gameCount > 0 && (
                  <div className="flex items-center gap-1 text-xs text-gray-600">
                    <Trophy className="h-3 w-3" />
                    <span>{gameCount}게임</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {actionBar}
    </div>
  );
}
