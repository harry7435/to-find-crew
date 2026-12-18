'use client';

import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Clock, History, X } from 'lucide-react';
import { useBoardSpectator } from '@/hooks/useBoardSpectator';
import { useTicker } from '@/hooks/useTicker';
import { formatElapsed, formatWaiting } from '@/utils/formatElapsed';
import { getLongestRestSince } from '@/utils/queueWait';
import { Player } from '@/hooks/useGameManager';
import TeamCourtBox from '@/components/game-manager/TeamCourtBox';
import GameHistory from '@/components/game-manager/GameHistory';
import PushOptIn from '@/components/badminton/PushOptIn';
import MobileTabBar from '@/components/layout/MobileTabBar';

interface SpectatorBoardProps {
  sessionId: string;
  /** 로그인 사용자가 이 모임의 참가자일 때 그 session_participants.id. 알림 받기에서 본인 이름을 고정하는 데 쓴다. */
  myParticipantId?: string | null;
  /** 제목 줄 오른쪽에 덧붙일 요소 (운영진의 "게임 관리로 돌아가기" 등) */
  headerExtra?: ReactNode;
}

const UNKNOWN_PLAYER: Player = { id: 'unknown', name: '알 수 없음', status: 'active' };

const ROLE_HINT_DISMISSED_KEY = 'spectator-role-hint-dismissed';

function getSkillLevelColor(level?: string): string {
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

function getStatusBadge(player: Player, waitingElapsed?: string | null) {
  switch (player.status) {
    case 'playing':
      return (
        <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300 text-xs">
          게임중
        </Badge>
      );
    case 'queued':
      return (
        <Badge variant="outline" className="bg-purple-100 text-purple-800 border-purple-300 text-xs">
          다음 게임
        </Badge>
      );
    case 'resting':
      return (
        <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200 text-xs">
          휴식중
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
          {waitingElapsed ? (
            <>
              <Clock className="h-3 w-3 mr-0.5" />
              {waitingElapsed}
            </>
          ) : (
            '대기 중'
          )}
        </Badge>
      );
  }
}

export default function SpectatorBoard({ sessionId, myParticipantId = null, headerExtra }: SpectatorBoardProps) {
  const { players, courts, queue, games, isLoading } = useBoardSpectator(sessionId);
  const now = useTicker();
  // 게임중이면서 대기 게임에도 든 선수 — 저장 상태는 playing이라 별도 배지로 보여준다(읽기 전용)
  const queuedPlayerIds = useMemo(() => new Set(queue.flatMap((q) => q.playerIds)), [queue]);
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);
  // 모바일에서는 한 번에 한 섹션만 보여준다.
  type SpectatorSection = 'courts' | 'queue' | 'players';
  const [mobileTab, setMobileTab] = useState<SpectatorSection>('courts');
  // 참석자 명단 필터·정렬 (저장하지 않음).
  // 관전자에게 '대기 중'(팀 미정)과 '대기열'(이미 짜인 게임)이 같은 말로 읽혀 헷갈려서, 대기열은 '다음 게임'이라 부른다.
  type RosterFilter = 'all' | 'waiting' | 'queued' | 'playing';
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  type RosterSort = 'gamesAsc' | 'gamesDesc' | 'waitLongest' | 'name';
  const [rosterSort, setRosterSort] = useState<RosterSort>('gamesAsc');

  // 서버 렌더와 첫 렌더를 맞추려고 처음엔 숨겼다가, 마운트 후 저장값을 읽어 보여준다.
  // 저장소가 막힌 환경(프라이빗 모드 등)이면 읽기 실패 → 그냥 보여준다.
  const [showRoleHint, setShowRoleHint] = useState(false);

  useEffect(() => {
    try {
      setShowRoleHint(localStorage.getItem(ROLE_HINT_DISMISSED_KEY) !== 'true');
    } catch {
      setShowRoleHint(true);
    }
  }, []);

  const dismissRoleHint = () => {
    setShowRoleHint(false);
    try {
      localStorage.setItem(ROLE_HINT_DISMISSED_KEY, 'true');
    } catch {
      // 저장 실패 시 이번 화면에서만 닫힌다.
    }
  };

  const getPlayer = (id: string): Player => players.find((p) => p.id === id) ?? { ...UNKNOWN_PLAYER, id };

  if (isLoading) {
    return (
      <div className="py-8 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
        <p className="mt-2 text-gray-600">현황판을 불러오는 중...</p>
      </div>
    );
  }

  const gameCounts = new Map<string, number>();
  games.forEach((g) => g.players.forEach((id) => gameCounts.set(id, (gameCounts.get(id) ?? 0) + 1)));

  const attendingPlayers = players.filter((p) => p.attending === true);
  const waitingCount = attendingPlayers.filter((p) => p.status === 'active').length;
  const playingCount = attendingPlayers.filter((p) => p.status === 'playing').length;
  const queuedCount = attendingPlayers.filter((p) => queuedPlayerIds.has(p.id)).length;

  // 대기 시작 시각. 대기 중이 아니거나 값이 없으면 맨 뒤로 보낸다.
  const waitingSinceMs = (p: Player) =>
    p.status === 'active' && p.waitingSince ? new Date(p.waitingSince).getTime() : Number.POSITIVE_INFINITY;

  const rosterPlayers = attendingPlayers
    .filter((p) => {
      if (rosterFilter === 'waiting') return p.status === 'active';
      if (rosterFilter === 'playing') return p.status === 'playing';
      // 다음 게임: 게임중이면서 다음 게임에도 잡힌 사람까지 포함한다(저장 상태는 playing).
      if (rosterFilter === 'queued') return queuedPlayerIds.has(p.id);
      return true;
    })
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name, 'ko');
      if (rosterSort === 'name') return byName;
      if (rosterSort === 'waitLongest') {
        const diff = waitingSinceMs(a) - waitingSinceMs(b);
        // 둘 다 대기 중이 아니면 Infinity-Infinity=NaN → 이름순. 한쪽만 대기 중이면 ±Infinity라 대기 중인 쪽이 앞선다.
        return diff === 0 || Number.isNaN(diff) ? byName : diff;
      }
      const diff = (gameCounts.get(a.id) ?? 0) - (gameCounts.get(b.id) ?? 0);
      if (diff !== 0) return rosterSort === 'gamesAsc' ? diff : -diff;
      return byName;
    });

  // 모바일에서 활성 탭이 아닌 섹션은 숨긴다.
  const mobileOnly = (s: SpectatorSection) => (mobileTab === s ? '' : 'max-md:hidden');

  const segmentClass = (active: boolean) =>
    `px-3 py-1.5 whitespace-nowrap transition-colors ${
      active ? 'bg-blue-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
    }`;

  return (
    <div className="flex flex-col gap-3 md:h-full md:overflow-hidden">
      {/* 제목 · 알림 · 게임 기록을 한 줄에 둬서 보드가 쓸 세로 공간을 아낀다 */}
      <div className="shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-lg font-semibold mr-1">실시간 현황판</h2>
        <PushOptIn sessionId={sessionId} players={players} myParticipantId={myParticipantId} />
        <div className="ml-auto flex items-center gap-1">
          {headerExtra}
          <Button size="sm" variant="ghost" onClick={() => setIsMoreSheetOpen(true)}>
            <History className="h-4 w-4 mr-1" />
            게임 기록 · 통계
          </Button>
        </div>
      </div>

      {showRoleHint && (
        <div className="shrink-0 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm text-blue-900">
          <p className="flex-1">게임 배정은 운영진이 해요. 내 이름이 코트나 다음 게임에 뜨면 준비하세요.</p>
          <button
            type="button"
            onClick={dismissRoleHint}
            className="shrink-0 rounded p-0.5 text-blue-700 hover:bg-blue-100"
            aria-label="안내 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:flex-1 md:min-h-0">
        {/* 왼쪽: 코트 현황 (항상 펼침) */}
        <Card className={`gap-3 py-4 md:min-h-0 ${mobileOnly('courts')}`}>
          <CardHeader className="shrink-0">
            <CardTitle className="text-base md:text-lg">코트 현황</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade">
            {courts.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">운영진이 코트를 준비하고 있어요</p>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {courts.map((court) => {
                  const isActive = court.playerIds !== null;
                  return (
                    <div
                      key={court.id}
                      className={`border rounded-lg ${
                        isActive ? 'p-3 bg-green-50 border-green-300' : 'px-3 py-2 bg-gray-50 border-gray-200'
                      }`}
                    >
                      {/* 빈 코트는 한 줄로 줄여 세로 공간을 아낀다 */}
                      <div className={`flex items-center justify-between ${isActive ? 'mb-2' : ''}`}>
                        <span className="font-medium text-sm">{court.name}</span>
                        {isActive ? (
                          <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
                            <Clock className="h-3 w-3 mr-1" />
                            {formatElapsed(court.gameStartedAt, now) ?? '방금'}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-gray-500 text-xs">
                            비어있음
                          </Badge>
                        )}
                      </div>
                      {isActive && court.playerIds && (
                        <TeamCourtBox
                          players={court.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                          size="compact"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* 오른쪽: 다음 게임(대기열) + 오늘 참석자 */}
        <div className="flex flex-col gap-3 md:h-full md:min-h-0 max-md:contents">
          {/* 대기열은 내용만큼만 차지하고(화면 높이 고정 시 최대 45%), 남는 높이는 참석자 명단이 쓴다 */}
          <Card className={`gap-3 py-4 md:shrink-0 md:min-h-0 board-fit:max-h-[45%] ${mobileOnly('queue')}`}>
            <CardHeader className="shrink-0">
              <CardTitle className="text-base md:text-lg">
                다음 게임
                {queue.length > 0 && <span className="text-sm text-gray-500 ml-2">({queue.length}개)</span>}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade">
              {queue.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-4">운영진이 팀을 짜면 여기에 순서가 표시돼요</p>
              ) : (
                <div className="space-y-2">
                  {queue.map((item, idx) => {
                    // 다른 코트에서 아직 게임중인 멤버 — 왜 아직 배정되지 않는지 보여준다
                    const busyNames = item.playerIds
                      .map(getPlayer)
                      .filter((p) => p.status === 'playing')
                      .map((p) => p.name);
                    const restSince = getLongestRestSince(item.playerIds, getPlayer);
                    const restLabel = restSince ? formatWaiting(restSince, now) : null;
                    return (
                      <div key={item.id} className="border border-purple-200 bg-purple-50 rounded-lg p-3">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge className="bg-purple-100 text-purple-800 border-purple-300 text-xs">#{idx + 1}</Badge>
                          {restLabel && (
                            <Badge variant="outline" className="bg-white text-purple-700 border-purple-200 text-xs">
                              <Clock className="h-3 w-3 mr-1" />
                              최장 {restLabel}
                            </Badge>
                          )}
                        </div>
                        <TeamCourtBox
                          players={item.playerIds.map(getPlayer) as [Player, Player, Player, Player]}
                          size="compact"
                        />
                        {busyNames.length > 0 && (
                          <p className="text-xs text-green-700 mt-2">
                            게임중: {busyNames.join(', ')} · 끝나면 배정할 수 있어요
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className={`gap-3 py-4 md:flex-1 md:min-h-0 ${mobileOnly('players')}`}>
            <CardHeader className="shrink-0">
              <CardTitle className="text-base md:text-lg">
                오늘 참석자
                <span className="text-sm text-gray-500 ml-2">({attendingPlayers.length}명)</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 md:flex-1 md:min-h-0 md:overflow-y-auto scroll-fade">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs mb-2">
                <div className="flex rounded-md border border-gray-200 overflow-hidden">
                  {(
                    [
                      ['all', `전체 ${attendingPlayers.length}`],
                      ['waiting', `대기 중 ${waitingCount}`],
                      ['queued', `다음 게임 ${queuedCount}`],
                      ['playing', `게임중 ${playingCount}`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRosterFilter(value)}
                      aria-pressed={rosterFilter === value}
                      className={segmentClass(rosterFilter === value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-gray-500">
                  정렬
                  <select
                    value={rosterSort}
                    onChange={(e) => setRosterSort(e.target.value as RosterSort)}
                    className="rounded-md border border-gray-200 bg-white px-2 py-1.5 text-gray-700"
                  >
                    <option value="gamesAsc">게임 적은순</option>
                    <option value="gamesDesc">게임 많은순</option>
                    <option value="waitLongest">대기 오래된순</option>
                    <option value="name">가나다순</option>
                  </select>
                </label>
              </div>
              {rosterPlayers.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-4">
                  {attendingPlayers.length === 0
                    ? '운영진이 참석 처리하면 여기에 이름이 올라와요'
                    : rosterFilter === 'waiting'
                      ? '지금 대기 중인 사람이 없어요'
                      : rosterFilter === 'queued'
                        ? '다음 게임에 들어간 사람이 없어요'
                        : '지금 게임중인 사람이 없어요'}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {rosterPlayers.map((player) => (
                    <div
                      key={player.id}
                      className="flex items-center gap-2 px-2 py-1.5 border rounded-lg bg-white min-w-0"
                    >
                      <span className="text-lg shrink-0">{getGenderIcon(player.gender)}</span>
                      {/* 좁은 2열에서도 이름이 배지보다 먼저 잘리지 않게 최소 너비를 둔다 */}
                      <span className="font-medium text-sm truncate min-w-[3.5rem]">{player.name}</span>
                      {player.skillLevel && (
                        <Badge className={`text-xs shrink-0 ${getSkillLevelColor(player.skillLevel)}`}>
                          {player.skillLevel}
                        </Badge>
                      )}
                      <span className="flex min-w-0 overflow-hidden">
                        {getStatusBadge(player, formatWaiting(player.waitingSince, now))}
                      </span>
                      {player.status === 'playing' && queuedPlayerIds.has(player.id) && (
                        <Badge variant="outline" className="bg-purple-100 text-purple-800 border-purple-300 text-xs">
                          다음 게임
                        </Badge>
                      )}
                      <span className="ml-auto shrink-0 whitespace-nowrap text-xs text-gray-500">
                        {gameCounts.get(player.id) ?? 0}게임
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Sheet open={isMoreSheetOpen} onOpenChange={setIsMoreSheetOpen}>
        <SheetContent className="flex flex-col">
          <SheetHeader className="shrink-0">
            <SheetTitle>게임 기록 · 통계</SheetTitle>
          </SheetHeader>
          <div className="flex-1 min-h-0 overflow-y-auto scroll-fade px-4 pb-6">
            <GameHistory games={games} players={players} />
          </div>
        </SheetContent>
      </Sheet>

      <MobileTabBar
        tabs={[
          {
            key: 'courts',
            label: '코트',
            badge: `${courts.filter((c) => c.playerIds !== null).length}/${courts.length}`,
          },
          { key: 'queue', label: '다음 게임', badge: queue.length },
          { key: 'players', label: '인원', badge: attendingPlayers.length },
        ]}
        active={mobileTab}
        onChange={(key) => setMobileTab(key as SpectatorSection)}
      />
    </div>
  );
}
