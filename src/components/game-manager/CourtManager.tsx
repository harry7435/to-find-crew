'use client';

import { useState, useRef, useEffect } from 'react';
import { Court, Player } from '@/hooks/useGameManager';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { X, Pencil, Check, Clock, ArrowLeftRight } from 'lucide-react';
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
  onMoveGame,
  highlight = null,
  onAssignNext,
  canAssignNext = false,
  assigningNext = false,
  endingCourtId = null,
}: CourtManagerProps) {
  const now = useTicker();
  const [addingName, setAddingName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  /** '코트 이동' 목록을 펼친 코트 id (한 번에 하나만 열린다) */
  const [movingId, setMovingId] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const courtRefs = useRef(new Map<string, HTMLDivElement>());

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
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onCancelGame(court.id)}
                        className="h-7 text-xs border-orange-300 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                      >
                        게임 취소
                      </Button>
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
