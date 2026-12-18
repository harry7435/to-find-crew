'use client';

import { useState, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import { Court, Player } from '@/hooks/useGameManager';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { X, Pencil, Check, Clock, ArrowLeftRight, MoreHorizontal, Undo2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useIsMobile } from '@/hooks/useIsMobile';
import { formatElapsed } from '@/utils/formatElapsed';
import { useTicker } from '@/hooks/useTicker';
import TeamCourtBox from '@/components/game-manager/TeamCourtBox';
import { Arrival, scrollToArrival } from '@/hooks/useArrivalHighlight';

const UNKNOWN_PLAYER: Player = { id: 'unknown', name: '알 수 없음', status: 'active' };

interface CourtManagerProps {
  courts: Court[];
  players: Player[];
  isAdding: boolean;
  onCancelAdding: () => void;
  onAddCourt: (name: string) => void;
  onRemoveCourt: (id: string) => void;
  onRenameCourt: (id: string, name: string) => void;
  onEndGame: (id: string) => void;
  onCancelGame: (id: string) => void;
  /** 잘못 시작한 게임을 같은 4명 그대로 대기열로 되돌린다(확인 창 없음). 주면 게임중 코트 메뉴에 항목이 생긴다. */
  onReturnToQueue?: (id: string) => void;
  onMoveGame: (fromCourtId: string, toCourtId: string) => void;
  /** 방금 내 배정으로 게임이 올라간 코트. 해당 카드를 강조하고 화면에 보이게 스크롤한다. */
  highlight?: Arrival | null;
  /** 빈 코트에 대기열 맨 앞 배정 가능한 게임을 넣는다. 주면 빈 코트에 '다음 게임 넣기' 버튼을 보여준다. */
  onAssignNext?: (courtId: string) => void;
  /** 지금 바로 배정할 수 있는 대기 게임(4명 모두 게임중이 아님)이 있는지 */
  canAssignNext?: boolean;
  /** 배정 요청이 진행 중이면 true — 버튼을 잠근다 */
  assigningNext?: boolean;
  /** 종료 요청이 진행 중인 코트 id. 그 코트의 '게임 종료' 버튼을 '종료 중…'으로 잠근다. */
  endingCourtId?: string | null;
  /** 모바일 머리말의 '코트 추가' 버튼. 데스크톱은 부모 카드 헤더의 버튼이 같은 일을 한다. */
  onRequestAdd?: () => void;
  /** 배정 요청이 진행 중인 코트 id(모바일). 그 코트 줄만 '배정 중…'으로 보이고 나머지는 잠기기만 한다.
   *  undefined면(체험판처럼 따로 안 넘기면) assigningNext일 때 모든 빈 코트가 '배정 중…'이 된다. */
  assigningCourtId?: string | null;
}

export default function CourtManager({
  courts,
  players,
  isAdding,
  onCancelAdding,
  onAddCourt,
  onRemoveCourt,
  onRenameCourt,
  onEndGame,
  onCancelGame,
  onReturnToQueue,
  onMoveGame,
  highlight = null,
  onAssignNext,
  canAssignNext = false,
  assigningNext = false,
  endingCourtId = null,
  onRequestAdd,
  assigningCourtId,
}: CourtManagerProps) {
  const now = useTicker();
  const isMobile = useIsMobile();
  const confirm = useConfirm();
  /** 모바일 '코트 편집' 모드. 이름 수정·삭제는 이 모드에서만 보인다. */
  const [editMode, setEditMode] = useState(false);
  const [addingName, setAddingName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  /** '코트 이동' 목록을 펼친 코트 id (한 번에 하나만 열린다) */
  const [movingId, setMovingId] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const courtRefs = useRef(new Map<string, HTMLDivElement>());
  // 삭제 확인 창을 기다리는 동안 코트에 게임이 올라갈 수 있어, 확인 뒤에는 최신 코트로 다시 판단한다.
  const courtsRef = useRef(courts);
  courtsRef.current = courts;

  useEffect(() => {
    if (highlight) scrollToArrival(courtRefs.current.get(highlight.id) ?? null);
  }, [highlight]);

  useEffect(() => {
    if (isAdding) {
      setAddingName(`코트 ${courts.length + 1}`);
      addInputRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdding]);

  useEffect(() => {
    if (editingId) editInputRef.current?.focus();
  }, [editingId]);

  const getPlayer = (playerId: string): Player =>
    players.find((p) => p.id === playerId) ?? { ...UNKNOWN_PLAYER, id: playerId };

  const handleConfirmAdd = () => {
    const name = addingName.trim();
    if (!name) return;
    onAddCourt(name);
    setAddingName('');
    onCancelAdding();
  };

  const handleCancelAdd = () => {
    setAddingName('');
    onCancelAdding();
  };

  const handleStartEdit = (court: Court) => {
    setEditingId(court.id);
    setEditingName(court.name);
  };

  const handleConfirmEdit = () => {
    if (!editingId) return;
    const name = editingName.trim();
    if (name) onRenameCourt(editingId, name);
    setEditingId(null);
    setEditingName('');
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingName('');
  };

  const handleMove = (fromCourtId: string, toCourtId: string) => {
    onMoveGame(fromCourtId, toCourtId);
    setMovingId(null);
  };

  if (isMobile) {
    const playingCount = courts.filter((c) => c.playerIds !== null).length;
    const handleDelete = async (court: Court) => {
      if (
        await confirm({
          title: `${court.name}을(를) 삭제하시겠습니까?`,
          confirmText: '삭제',
          variant: 'destructive',
        })
      ) {
        const latest = courtsRef.current.find((c) => c.id === court.id);
        if (!latest) return;
        if (latest.playerIds !== null) {
          toast.error('게임중인 코트는 삭제할 수 없습니다');
          return;
        }
        onRemoveCourt(court.id);
      }
    };
    const toggleEditMode = () => {
      setEditMode((v) => !v);
      setEditingId(null);
    };
    const refOf = (id: string) => (el: HTMLDivElement | null) => {
      if (el) courtRefs.current.set(id, el);
      else courtRefs.current.delete(id);
    };

    return (
      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-1 pb-3 pl-4 pr-2 pt-4">
          <h2 className="min-w-0 text-xl font-bold">
            코트 {courts.length}개 · 게임중 {playingCount}
          </h2>
          <div className="flex shrink-0 items-center">
            {onRequestAdd && (
              <button type="button" onClick={onRequestAdd} className="h-11 px-2 text-sm font-medium text-blue-600">
                코트 추가
              </button>
            )}
            <button
              type="button"
              aria-pressed={editMode}
              onClick={toggleEditMode}
              className="h-11 px-2 text-sm font-medium text-blue-600"
            >
              {editMode ? '편집 완료' : '코트 편집'}
            </button>
          </div>
        </div>

        {isAdding && (
          <div className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-2">
            <Input
              ref={addInputRef}
              value={addingName}
              onChange={(e) => setAddingName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmAdd();
                if (e.key === 'Escape') handleCancelAdd();
              }}
              placeholder="코트 이름 입력"
              className="h-11 flex-1 text-sm"
            />
            <Button onClick={handleConfirmAdd} disabled={!addingName.trim()} className="h-11 shrink-0">
              추가
            </Button>
            <Button variant="ghost" onClick={handleCancelAdd} className="h-11 shrink-0">
              취소
            </Button>
          </div>
        )}

        {courts.length === 0 && !isAdding && (
          <div className="px-4 py-6 text-center text-gray-500">
            <p className="text-sm">등록된 코트가 없습니다</p>
            <p className="mt-1 text-xs">코트를 추가하면 게임 배정이 가능합니다</p>
          </div>
        )}

        <div className="flex flex-col gap-2 px-4">
          {courts.map((court) => {
            const isHighlighted = highlight?.id === court.id;
            const scrollMargins = 'scroll-mt-20 scroll-mb-[calc(5rem+env(safe-area-inset-bottom))]';

            if (court.playerIds) {
              const moveTargets = courts.filter((c) => c.id !== court.id);
              const isMoving = movingId === court.id;
              const isEnding = endingCourtId === court.id;
              return (
                <div
                  key={court.id}
                  ref={refOf(court.id)}
                  className={`${scrollMargins} flex flex-col gap-2.5 rounded-[14px] border bg-white p-3 ${
                    isHighlighted ? 'relative border-amber-400' : 'border-green-300'
                  }`}
                >
                  {isHighlighted && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-0 rounded-[14px] ring-2 ring-amber-400 motion-safe:animate-pulse"
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <span className="truncate text-base font-bold">{court.name}</span>
                    <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                      게임중
                    </span>
                    {isHighlighted && (
                      <Badge className="shrink-0 bg-amber-500 text-xs text-white">{highlight?.label}</Badge>
                    )}
                    <span className="flex-1" />
                    {court.gameStartedAt && (
                      <span className="shrink-0 text-[22px] font-bold tabular-nums text-blue-700">
                        {formatElapsed(court.gameStartedAt, now) ?? '방금'}
                      </span>
                    )}
                  </div>
                  <TeamCourtBox
                    players={court.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                    size="roomy"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onEndGame(court.id)}
                      disabled={isEnding}
                      className="h-12 flex-1 rounded-xl bg-gray-900 text-base font-bold text-white disabled:opacity-50"
                    >
                      {isEnding ? '종료 중…' : '게임 종료'}
                    </button>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`${court.name} 메뉴`}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-gray-300 bg-white"
                        >
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem className="h-11" onSelect={() => setMovingId(court.id)}>
                          <ArrowLeftRight className="h-4 w-4" />
                          코트 이동
                        </DropdownMenuItem>
                        {onReturnToQueue && (
                          <DropdownMenuItem className="h-11" onSelect={() => onReturnToQueue(court.id)}>
                            <Undo2 className="h-4 w-4" />
                            대기열로 되돌리기
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          className="h-11 text-orange-600 focus:text-orange-700"
                          onSelect={() => onCancelGame(court.id)}
                        >
                          <X className="h-4 w-4" />
                          게임 취소
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {isMoving && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 p-2">
                      {moveTargets.length === 0 ? (
                        <p className="py-1 text-center text-xs text-gray-500">이동할 다른 코트가 없습니다</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {moveTargets.map((target) => {
                            const occupied = target.playerIds !== null;
                            return (
                              <button
                                key={target.id}
                                type="button"
                                onClick={() => handleMove(court.id, target.id)}
                                title={occupied ? `${target.name} 게임과 맞바꾸기` : `${target.name}(으)로 게임 이동`}
                                className={`flex h-11 items-center justify-center gap-1 rounded-lg border text-sm font-medium ${
                                  occupied
                                    ? 'border-orange-300 bg-white text-orange-600'
                                    : 'border-blue-300 bg-white text-blue-700'
                                }`}
                              >
                                {target.name}
                                {occupied && <ArrowLeftRight className="h-3 w-3" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setMovingId(null)}
                        className="mt-1 h-11 w-full text-[13px] text-gray-600"
                      >
                        닫기
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            // 빈 코트는 카드 대신 한 줄. 코트 순서는 원래 그대로다(빈 코트를 따로 모으지 않는다).
            const isEditing = editingId === court.id;
            const assignLabel =
              assigningCourtId === court.id || (assigningCourtId === undefined && assigningNext)
                ? '배정 중…'
                : '다음 게임 넣기';
            return (
              <div
                key={court.id}
                ref={refOf(court.id)}
                className={`${scrollMargins} flex min-h-[52px] items-center gap-2 rounded-xl border border-gray-200 bg-white py-1 pl-3 pr-1.5`}
              >
                {isEditing ? (
                  <>
                    <Input
                      ref={editInputRef}
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleConfirmEdit();
                        if (e.key === 'Escape') handleCancelEdit();
                      }}
                      aria-label="코트 이름"
                      className="h-11 min-w-0 flex-1 text-sm"
                    />
                    <button
                      type="button"
                      aria-label="이름 저장"
                      onClick={handleConfirmEdit}
                      className="flex h-11 w-11 shrink-0 items-center justify-center"
                    >
                      <Check className="h-5 w-5 text-green-600" />
                    </button>
                    <button
                      type="button"
                      aria-label="이름 수정 취소"
                      onClick={handleCancelEdit}
                      className="flex h-11 w-11 shrink-0 items-center justify-center"
                    >
                      <X className="h-5 w-5 text-gray-400" />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 truncate text-[15px] font-medium text-gray-700">{court.name}</span>
                    <span className="shrink-0 text-[13px] text-gray-500">비어있음</span>
                    <span className="flex-1" />
                    {editMode ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          aria-label={`${court.name} 이름 수정`}
                          onClick={() => handleStartEdit(court)}
                          className="flex h-11 w-11 items-center justify-center text-gray-500"
                        >
                          <Pencil className="h-[18px] w-[18px]" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${court.name} 삭제`}
                          disabled={assigningCourtId === court.id}
                          onClick={() => handleDelete(court)}
                          className="flex h-11 w-11 items-center justify-center text-red-500 disabled:opacity-40"
                        >
                          <X className="h-5 w-5" />
                        </button>
                      </div>
                    ) : canAssignNext && onAssignNext ? (
                      <button
                        type="button"
                        onClick={() => onAssignNext(court.id)}
                        disabled={assigningNext}
                        className="h-11 shrink-0 rounded-[10px] bg-gray-900 px-3 text-sm font-bold text-white disabled:opacity-60"
                      >
                        {assignLabel}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="h-11 shrink-0 rounded-[10px] bg-gray-100 px-3 text-sm text-gray-500"
                      >
                        대기 게임 없음
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 md:h-full md:min-h-0">
      <div className="md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade">
        {courts.length === 0 && !isAdding && (
          <div className="text-center py-6 text-gray-500">
            <p className="text-sm">등록된 코트가 없습니다</p>
            <p className="text-xs mt-1">코트를 추가하면 게임 배정이 가능합니다</p>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
          {courts.map((court) => {
            const isActive = court.playerIds !== null;
            const isEditing = editingId === court.id;
            const isMoving = movingId === court.id;
            const moveTargets = courts.filter((c) => c.id !== court.id);

            return (
              <div
                key={court.id}
                ref={(el) => {
                  if (el) courtRefs.current.set(court.id, el);
                  else courtRefs.current.delete(court.id);
                }}
                // 도착 강조 scrollIntoView가 고정 헤더·하단 바 밑으로 가지 않도록 스크롤 여백을 둔다
                className={`scroll-mt-20 max-md:scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] border rounded-lg p-3 ${
                  highlight?.id === court.id
                    ? 'relative bg-green-50 border-amber-400'
                    : isActive
                      ? 'bg-green-50 border-green-300'
                      : 'bg-gray-50 border-gray-200'
                }`}
              >
                {highlight?.id === court.id && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-amber-400 motion-safe:animate-pulse"
                  />
                )}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    {isEditing ? (
                      <div className="flex items-center gap-1 flex-1 min-w-0">
                        <Input
                          ref={editInputRef}
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleConfirmEdit();
                            if (e.key === 'Escape') handleCancelEdit();
                          }}
                          className="h-6 text-sm py-0 px-2 flex-1 min-w-0"
                        />
                        <Button variant="ghost" size="sm" onClick={handleConfirmEdit} className="h-6 w-6 p-0 shrink-0">
                          <Check className="h-3 w-3 text-green-600" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={handleCancelEdit} className="h-6 w-6 p-0 shrink-0">
                          <X className="h-3 w-3 text-gray-400" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <span className="font-medium text-sm truncate">{court.name}</span>
                        {isActive ? (
                          <Badge className="bg-green-100 text-green-800 border-green-300 text-xs shrink-0">
                            게임중
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-gray-500 text-xs shrink-0">
                            비어있음
                          </Badge>
                        )}
                        {highlight?.id === court.id && (
                          <Badge className="bg-amber-500 text-white text-xs shrink-0">{highlight?.label}</Badge>
                        )}
                      </>
                    )}
                  </div>
                  {isActive && !isEditing && court.gameStartedAt && (
                    <span className="shrink-0 ml-1 flex items-center gap-1 font-bold text-blue-600 tabular-nums text-lg">
                      <Clock className="h-4 w-4" />
                      {formatElapsed(court.gameStartedAt, now) ?? '방금'}
                    </span>
                  )}
                  {!isActive && !isEditing && (
                    <div className="flex gap-1 shrink-0 ml-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleStartEdit(court)}
                        className="h-7 w-7 p-0 text-gray-400 hover:text-blue-500"
                        title="이름 수정"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemoveCourt(court.id)}
                        className="h-7 w-7 p-0 text-gray-400 hover:text-red-500"
                        title="코트 삭제"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>

                {isActive && court.playerIds ? (
                  <div className="space-y-1">
                    <TeamCourtBox
                      players={court.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                      size="compact"
                    />
                    <div className="grid grid-cols-3 gap-1 mt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMovingId(isMoving ? null : court.id)}
                        className={`h-7 text-xs ${
                          isMoving
                            ? 'border-blue-400 bg-blue-100 text-blue-700 hover:bg-blue-100 hover:text-blue-700'
                            : 'border-blue-300 text-blue-600 hover:bg-blue-50 hover:text-blue-700'
                        }`}
                      >
                        코트 이동
                      </Button>
                      {onReturnToQueue ? (
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label="더보기"
                              className="h-7 text-xs border-orange-300 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => onReturnToQueue(court.id)}>
                              <Undo2 className="h-4 w-4" />
                              대기열로 되돌리기
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-orange-600 focus:text-orange-700"
                              onSelect={() => onCancelGame(court.id)}
                            >
                              <X className="h-4 w-4" />
                              게임 취소
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onCancelGame(court.id)}
                          className="h-7 text-xs border-orange-300 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                        >
                          게임 취소
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => onEndGame(court.id)}
                        disabled={endingCourtId === court.id}
                        className="h-7 text-xs"
                      >
                        {endingCourtId === court.id ? '종료 중…' : '게임 종료'}
                      </Button>
                    </div>
                    {isMoving && (
                      <div className="mt-1 rounded-md border border-blue-200 bg-blue-50 p-2">
                        {moveTargets.length === 0 ? (
                          <p className="text-xs text-gray-500 text-center py-0.5">이동할 다른 코트가 없습니다</p>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {moveTargets.map((target) => {
                              const occupied = target.playerIds !== null;
                              return (
                                <Button
                                  key={target.id}
                                  size="sm"
                                  variant={occupied ? 'outline' : 'default'}
                                  onClick={() => handleMove(court.id, target.id)}
                                  title={occupied ? `${target.name} 게임과 맞바꾸기` : `${target.name}(으)로 게임 이동`}
                                  className={`h-7 text-xs ${
                                    occupied
                                      ? 'border-orange-300 bg-white text-orange-600 hover:bg-orange-50 hover:text-orange-700'
                                      : ''
                                  }`}
                                >
                                  {target.name}
                                  {occupied && <ArrowLeftRight className="h-3 w-3 ml-1" />}
                                </Button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  !isEditing &&
                  (canAssignNext && onAssignNext ? (
                    <Button
                      size="sm"
                      onClick={() => onAssignNext(court.id)}
                      disabled={assigningNext}
                      className="w-full h-9"
                    >
                      {assigningNext ? '배정 중…' : '▶ 다음 게임 넣기'}
                    </Button>
                  ) : (
                    <p className="text-xs text-gray-400 text-center py-1">넣을 수 있는 대기 게임이 없어요</p>
                  ))
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 코트 추가 입력 (고정, 헤더의 '코트 추가' 버튼으로 열림) */}
      {isAdding && (
        <div className="shrink-0 flex items-center gap-2 p-2 border border-blue-200 rounded-lg bg-blue-50">
          <Input
            ref={addInputRef}
            value={addingName}
            onChange={(e) => setAddingName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirmAdd();
              if (e.key === 'Escape') handleCancelAdd();
            }}
            placeholder="코트 이름 입력"
            className="h-8 text-sm flex-1"
          />
          <Button size="sm" onClick={handleConfirmAdd} disabled={!addingName.trim()} className="h-8 shrink-0">
            추가
          </Button>
          <Button size="sm" variant="ghost" onClick={handleCancelAdd} className="h-8 shrink-0">
            취소
          </Button>
        </div>
      )}
    </div>
  );
}
