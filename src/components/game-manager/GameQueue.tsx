'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QueueItem, Court, Player } from '@/hooks/useGameManager';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Clock, X, Play, ChevronUp, ChevronDown, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatWaiting } from '@/utils/formatElapsed';
import { getLongestRestSince } from '@/utils/queueWait';
import { useTicker } from '@/hooks/useTicker';
import { useIsMobile } from '@/hooks/useIsMobile';
import TeamCourtBox from '@/components/game-manager/TeamCourtBox';
import { Arrival, scrollToArrival } from '@/hooks/useArrivalHighlight';

interface GameQueueProps {
  queue: QueueItem[];
  courts: Court[];
  players: Player[];
  onAssignCourt: (queueItemId: string, courtId: string) => void;
  onRemove: (queueItemId: string) => void;
  /** 순서 변경. 주면 항목마다 위/아래 이동 버튼을 보여준다. */
  onMove?: (queueItemId: string, direction: 'up' | 'down') => void;
  /** 순서 변경 요청이 진행 중인 항목 id. 있는 동안 모든 이동 버튼을 잠근다. */
  moving?: string | null;
  /** 배정 요청이 진행 중인 (대기열 항목, 코트). 그 항목의 버튼을 잠그고 누른 버튼만 "배정 중…"으로 표시한다. */
  assigning?: { queueItemId: string; courtId: string } | null;
  /** 방금 내 확정으로 들어온 항목. 해당 항목을 강조하고 화면에 보이게 스크롤한다. */
  highlight?: Arrival | null;
}

const UNKNOWN_PLAYER: Player = { id: 'unknown', name: '알 수 없음', status: 'active' };

export default function GameQueue({
  queue,
  courts,
  players,
  onAssignCourt,
  onRemove,
  onMove,
  moving = null,
  assigning = null,
  highlight = null,
}: GameQueueProps) {
  const now = useTicker();
  const isMobile = useIsMobile();
  /** 모바일: '다른 코트 고르기'를 펼친 대기 게임 id (한 번에 하나) */
  const [courtPickId, setCourtPickId] = useState<string | null>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    if (highlight) scrollToArrival(itemRefs.current.get(highlight.id) ?? null);
  }, [highlight]);
  const freeCourts = courts.filter((c) => c.playerIds === null);

  const getPlayer = (id: string): Player => players.find((p) => p.id === id) ?? { ...UNKNOWN_PLAYER, id };

  if (isMobile) {
    return (
      <div>
        <div className="flex flex-col gap-1 px-4 pb-3 pt-4">
          <h2 className="text-xl font-bold">대기열 {queue.length}게임</h2>
          {queue.length > 0 && (
            <p className="text-[13px] text-gray-600">
              {freeCourts.length > 0
                ? `빈 코트 ${freeCourts.length}개. 맨 앞 게임부터 넣으세요`
                : '빈 코트가 없어요. 게임이 끝나면 넣을 수 있어요'}
            </p>
          )}
        </div>
        {queue.length === 0 && (
          <div className="px-4 py-6 text-center text-gray-500">
            <p className="text-sm">대기 중인 게임이 없습니다</p>
            <p className="mt-1 text-xs">팀 뽑기에서 4명을 대기열에 넣으면 여기에 쌓입니다</p>
          </div>
        )}
        <div className="flex flex-col gap-3 px-4">
          <AnimatePresence initial={false}>
            {queue.map((item, idx) => {
              const restSince = getLongestRestSince(item.playerIds, getPlayer);
              const restLabel = restSince ? formatWaiting(restSince, now) : null;
              const isItemAssigning = assigning?.queueItemId === item.id;
              const moveLocked = moving !== null || isItemAssigning;
              const isHighlighted = highlight?.id === item.id;
              const busyNames = item.playerIds
                .map(getPlayer)
                .filter((p) => p.status === 'playing')
                .map((p) => p.name);
              const locked = assigning !== null || moving === item.id || busyNames.length > 0;
              const [firstCourt, ...otherCourts] = freeCourts;
              const pickOpen = courtPickId === item.id;
              return (
                <motion.div
                  key={item.id}
                  data-testid="queue-item"
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24, transition: { duration: 0.25 } }}
                  ref={(el: HTMLDivElement | null) => {
                    if (el) itemRefs.current.set(item.id, el);
                    else itemRefs.current.delete(item.id);
                  }}
                  className={`relative flex scroll-mt-20 scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] flex-col gap-2.5 rounded-[14px] border bg-white p-3 ${
                    isHighlighted ? 'border-amber-400 bg-amber-50' : idx === 0 ? 'border-violet-200' : 'border-gray-200'
                  }`}
                >
                  {isHighlighted && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-0 rounded-[14px] ring-2 ring-amber-400 motion-safe:animate-pulse"
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-violet-600 text-[13px] font-bold text-white">
                      {idx + 1}
                    </span>
                    {restLabel && (
                      <span className="min-w-0 truncate whitespace-nowrap text-[13px] text-violet-800">
                        최장 {restLabel} 쉼
                      </span>
                    )}
                    {isHighlighted && (
                      <Badge className="min-w-0 truncate whitespace-nowrap bg-amber-500 text-xs text-white">
                        {highlight?.label}
                      </Badge>
                    )}
                    <span className="flex-1" />
                    {onMove && (
                      <>
                        <button
                          type="button"
                          onClick={() => onMove(item.id, 'up')}
                          disabled={idx === 0 || moveLocked}
                          aria-label="위로 이동"
                          className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500 disabled:opacity-30"
                        >
                          <ChevronUp className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMove(item.id, 'down')}
                          disabled={idx === queue.length - 1 || moveLocked}
                          aria-label="아래로 이동"
                          className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500 disabled:opacity-30"
                        >
                          <ChevronDown className="h-5 w-5" />
                        </button>
                      </>
                    )}
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="대기 게임 메뉴"
                          disabled={isItemAssigning}
                          className="flex h-11 w-11 shrink-0 items-center justify-center text-gray-500 disabled:opacity-30"
                        >
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => onRemove(item.id)}
                          className="h-11 text-red-600 focus:text-red-700"
                        >
                          <X className="h-4 w-4" />
                          대기 취소
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <TeamCourtBox
                    players={item.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                    size="roomy"
                  />
                  {!firstCourt ? (
                    <p className="py-1 text-center text-[13px] text-gray-500">
                      빈 코트가 없습니다. 게임 종료 또는 코트 추가 필요
                    </p>
                  ) : busyNames.length > 0 ? (
                    <button
                      type="button"
                      disabled
                      className="min-h-12 rounded-xl bg-gray-200 px-3 text-sm font-medium text-gray-600"
                    >
                      {busyNames.join('·')} 게임 끝나면 시작
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onAssignCourt(item.id, firstCourt.id)}
                        disabled={locked}
                        className="flex h-12 items-center justify-center gap-2 rounded-xl bg-gray-900 text-base font-bold text-white disabled:opacity-50"
                      >
                        {isItemAssigning && assigning?.courtId === firstCourt.id ? (
                          '배정 중…'
                        ) : (
                          <>
                            <Play className="h-4 w-4 fill-current" />
                            {firstCourt.name}에서 시작
                          </>
                        )}
                      </button>
                      {otherCourts.length > 0 && (
                        <>
                          <button
                            type="button"
                            aria-expanded={pickOpen}
                            onClick={() => setCourtPickId(pickOpen ? null : item.id)}
                            className="flex h-11 items-center justify-center gap-1 text-[13px] text-gray-600"
                          >
                            다른 코트 고르기
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${pickOpen ? 'rotate-180' : ''}`}
                            />
                          </button>
                          {pickOpen && (
                            <div className="grid grid-cols-2 gap-2">
                              {otherCourts.map((court) => (
                                <button
                                  key={court.id}
                                  type="button"
                                  onClick={() => onAssignCourt(item.id, court.id)}
                                  disabled={locked}
                                  className="h-11 rounded-xl border border-gray-300 bg-white text-sm font-medium disabled:opacity-50"
                                >
                                  {isItemAssigning && assigning?.courtId === court.id ? '배정 중…' : court.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  // 마지막 항목의 exit 애니메이션이 재생되도록 AnimatePresence는 항상 마운트해 둔다 (빈 상태 조기 return 금지)
  return (
    <div>
      {queue.length === 0 && (
        <div className="text-center py-6 text-gray-500">
          <p className="text-sm">대기 중인 게임이 없습니다</p>
          <p className="text-xs mt-1">팀 뽑기에서 4명을 대기열에 넣으면 여기에 쌓입니다</p>
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
        <AnimatePresence initial={false}>
          {queue.map((item, idx) => {
            // 멤버 중 가장 오래 쉰 사람 기준. 게임중이거나 대기 시작 시각이 없는 멤버는 제외한다.
            const restSince = getLongestRestSince(item.playerIds, getPlayer);
            const restLabel = restSince ? formatWaiting(restSince, now) : null;
            const waitingLabel = restLabel ? `최장 ${restLabel}` : null;
            const isItemAssigning = assigning?.queueItemId === item.id;
            const moveLocked = moving !== null || isItemAssigning;
            const isHighlighted = highlight?.id === item.id;
            // 다른 코트에서 아직 게임중인 멤버 — 이 게임을 왜 지금 배정할 수 없는지 보여준다
            const busyNames = item.playerIds
              .map(getPlayer)
              .filter((p) => p.status === 'playing')
              .map((p) => p.name);
            return (
              <motion.div
                key={item.id}
                layout
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 24, transition: { duration: 0.25 } }}
                ref={(el: HTMLDivElement | null) => {
                  if (el) itemRefs.current.set(item.id, el);
                  else itemRefs.current.delete(item.id);
                }}
                // 도착 강조 scrollIntoView가 고정 헤더·하단 바 밑으로 가지 않도록 스크롤 여백을 둔다
                className={`scroll-mt-20 max-md:scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] border rounded-lg p-3 transition-shadow ${
                  isHighlighted ? 'relative border-amber-400 bg-amber-50' : 'border-purple-200 bg-purple-50'
                }`}
              >
                {isHighlighted && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-amber-400 motion-safe:animate-pulse"
                  />
                )}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center justify-center h-6 w-6 rounded-full bg-purple-600 text-white font-bold text-xs">
                      {idx + 1}
                    </span>
                    {waitingLabel && (
                      <Badge variant="outline" className="bg-white text-purple-700 border-purple-200 text-xs">
                        <Clock className="h-3 w-3 mr-1" />
                        {waitingLabel}
                      </Badge>
                    )}
                    {isHighlighted && <Badge className="bg-amber-500 text-white text-xs">{highlight?.label}</Badge>}
                  </div>
                  <div className="flex items-center">
                    {onMove && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onMove(item.id, 'up')}
                          disabled={idx === 0 || moveLocked}
                          className="h-7 w-7 p-0 text-gray-400 hover:text-purple-600"
                          aria-label="위로 이동"
                          title="위로 이동"
                        >
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onMove(item.id, 'down')}
                          disabled={idx === queue.length - 1 || moveLocked}
                          className="h-7 w-7 p-0 text-gray-400 hover:text-purple-600"
                          aria-label="아래로 이동"
                          title="아래로 이동"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemove(item.id)}
                      disabled={isItemAssigning}
                      className="h-7 w-7 p-0 text-gray-400 hover:text-red-500"
                      title="대기 취소"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="mb-2">
                  <TeamCourtBox
                    players={item.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                    size="compact"
                  />
                </div>
                {busyNames.length > 0 && (
                  <p className="text-xs text-green-700 mb-2">
                    게임중: {busyNames.join(', ')} · 끝나면 배정할 수 있어요
                  </p>
                )}
                {freeCourts.length === 0 ? (
                  <p className="text-xs text-gray-500 text-center py-1">
                    빈 코트가 없습니다. 게임 종료 또는 코트 추가 필요
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    {(() => {
                      const [firstCourt, ...otherCourts] = freeCourts;
                      // 이 항목을 옮기는 중에 배정하면 이동 UPDATE가 0행이 되어 엉뚱한 실패 알림이 뜬다.
                      // 멤버가 다른 코트에서 게임중이면 배정이 실패하므로 위 안내 문구와 함께 잠가 둔다.
                      const locked = assigning !== null || moving === item.id || busyNames.length > 0;
                      const isFirstAssigning = isItemAssigning && assigning?.courtId === firstCourt.id;
                      return (
                        <>
                          <Button
                            size="sm"
                            onClick={() => onAssignCourt(item.id, firstCourt.id)}
                            className="h-7 text-xs"
                            disabled={locked}
                          >
                            {isFirstAssigning ? (
                              '배정 중…'
                            ) : (
                              <>
                                <Play className="h-3 w-3 mr-1 fill-current" />
                                {firstCourt.name}에서 시작
                              </>
                            )}
                          </Button>
                          {otherCourts.length > 0 && (
                            <>
                              <span className="text-xs text-gray-400 ml-1">다른 코트</span>
                              {otherCourts.map((court) => {
                                const isThisButton = isItemAssigning && assigning?.courtId === court.id;
                                return (
                                  <Button
                                    key={court.id}
                                    size="sm"
                                    variant="outline"
                                    onClick={() => onAssignCourt(item.id, court.id)}
                                    className="h-6 px-2 text-xs"
                                    disabled={locked}
                                  >
                                    {isThisButton ? '배정 중…' : court.name}
                                  </Button>
                                );
                              })}
                            </>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
