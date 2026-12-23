'use client';

import { useState } from 'react';
import { Player, GameRecord } from '@/hooks/useGameManager';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Star, Check, Clock, Trophy } from 'lucide-react';
import { formatWaiting } from '@/utils/formatElapsed';
import { useTicker } from '@/hooks/useTicker';
import { useIsMobile } from '@/hooks/useIsMobile';
import TeamCourtBox from '@/components/game-manager/TeamCourtBox';
import PickSlotBar from '@/components/game-manager/PickSlotBar';
import PickCheckPanel from '@/components/game-manager/PickCheckPanel';
import type { PairHistory } from '@/utils/pairHistory';
import { getPickCandidates } from '@/utils/smartTeamPicker';

type SortOption = 'wait' | 'name' | 'game';

interface CustomTeamPickerProps {
  players: Player[];
  games: GameRecord[];
  selectedPlayers: Player[];
  onSelectedPlayersChange: (players: Player[]) => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** 랜덤으로 채우기 — 체크한 선수는 고정하고 남은 자리를 채운다. 버튼은 PC 헤더(부모)와 모바일 하단 둘 다에 있다. */
  onRandomPick: () => void;
  /** 추천으로 채우기 */
  onRecommendPick: () => void;
  pickMode: 'random' | 'recommend' | null;
  randomDisabled: boolean;
  /** 같은 게임에 속한 이력(끝난 게임 + 코트 위 게임). 확인 패널과 후보 행 표시에 쓴다. */
  history: PairHistory;
  /** "게임중인 선수 포함" 체크 상태. 랜덤 후보도 같은 기준을 써야 해서 부모가 소유한다. */
  includePlaying: boolean;
  onIncludePlayingChange: (value: boolean) => void;
  /** 쉬는 선수가 4명 미만일 때 참석자 선택 피커를 연다. 없으면 버튼을 숨긴다. */
  onOpenAttendancePicker?: () => void;
  /** 4명 선택 완료 후 다시 목록으로 돌아가 일부만 바꿀 수 있게 하는 상태.
   *  헤더(PC/태블릿) · 모바일 버튼 둘 다에서 같은 버튼을 노출해야 해서 부모가 소유한다. */
  isEditingSelection: boolean;
  onEditingSelectionChange: (value: boolean) => void;
  /** true면 조상(OrganizerBoard 고정 대시보드)이 md 이상에서 "팀 뽑기" 영역 높이를 확정해준다는 뜻 —
   *  선택 리스트(또는 결과 미리보기)가 그 전체 높이를 채우고 내부에서 스크롤된다.
   *  false(기본값)면 조상이 높이를 주지 않는 일반 페이지(예: /game-manager)이므로
   *  자체 max-height로만 안전하게 스크롤을 제한한다. */
  boundedOnDesktop?: boolean;
  /** 확정 요청이 진행 중이면 true. 고른 4명을 남겨 둔 채 버튼을 잠근다(보드 전용, 체험판은 생략). */
  isSubmitting?: boolean;
  /** 대기 게임에 속한 모든 선수 id. 이미 대기열에 있는 선수는 토글과 관계없이 고를 수 없다(코트 1 + 대기 1). */
  queuedPlayerIds: Set<string>;
  /** 대기 게임을 수정하는 중이면 그 항목의 대기 번호(1부터). 배너와 확정 버튼 문구가 바뀐다. */
  editingQueueNumber?: number | null;
  /** 수정 취소 — 대기열은 그대로 두고 수정 모드와 선택을 비운다. */
  onCancelEditQueue?: () => void;
}

function EditingQueueBanner({
  number,
  onCancel,
  disabled,
}: {
  number: number;
  onCancel: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[13px] text-amber-900">
      <span className="min-w-0 truncate font-medium">대기 {number}번 게임 수정 중</span>
      <button
        type="button"
        onClick={onCancel}
        disabled={disabled}
        className="h-9 shrink-0 px-2 font-medium text-amber-900 underline disabled:opacity-40"
      >
        수정 취소
      </button>
    </div>
  );
}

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

function getGenderColor(gender?: 'male' | 'female'): string {
  if (gender === 'male') return 'text-blue-600';
  if (gender === 'female') return 'text-pink-600';
  return 'text-gray-400';
}

function getGameCount(playerId: string, games: GameRecord[]): number {
  return games.filter((g) => g.players.includes(playerId)).length;
}

export default function CustomTeamPicker({
  players,
  games,
  selectedPlayers,
  onSelectedPlayersChange,
  onConfirm,
  onCancel,
  onRandomPick,
  onRecommendPick,
  pickMode,
  randomDisabled,
  history,
  includePlaying,
  onIncludePlayingChange,
  onOpenAttendancePicker,
  isEditingSelection,
  onEditingSelectionChange,
  boundedOnDesktop = false,
  isSubmitting = false,
  queuedPlayerIds,
  editingQueueNumber = null,
  onCancelEditQueue,
}: CustomTeamPickerProps) {
  const now = useTicker();
  const isMobile = useIsMobile();
  const [sort, setSort] = useState<SortOption>('wait');

  const sortPlayers = (list: Player[]) =>
    [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'ko');
      if (sort === 'game') {
        const aCount = getGameCount(a.id, games);
        const bCount = getGameCount(b.id, games);
        if (aCount !== bCount) return aCount - bCount;
        return a.name.localeCompare(b.name, 'ko');
      }
      const aT = a.waitingSince ? new Date(a.waitingSince).getTime() : Number.POSITIVE_INFINITY;
      const bT = b.waitingSince ? new Date(b.waitingSince).getTime() : Number.POSITIVE_INFINITY;
      if (aT !== bT) return aT - bT; // 오래 기다린 순
      return a.name.localeCompare(b.name, 'ko');
    });

  const activePlayers = sortPlayers(players.filter((p) => p.status === 'active'));
  // 게임중이면서 아직 대기 게임에 없는 선수만 — 끝나자마자 다음 게임에 들어갈 수 있게 미리 넣는 용도
  const playingPlayers = includePlaying
    ? sortPlayers(players.filter((p) => p.status === 'playing' && !queuedPlayerIds.has(p.id)))
    : [];

  const pickCandidates = getPickCandidates(players, includePlaying, queuedPlayerIds);

  /** 1~3명을 골랐을 때, 이미 고른 선수들과 이 후보의 관계. 고른 선수가 없거나 이미 고른 본인이면 null. */
  const getRelation = (player: Player): { kind: 'last' | 'first' | 'count'; count: number } | null => {
    if (selectedPlayers.length === 0 || selectedPlayers.length >= 4) return null;
    if (selectedPlayers.some((p) => p.id === player.id)) return null;
    if (selectedPlayers.some((p) => history.lastTogether(player.id, p.id))) return { kind: 'last', count: 0 };
    const count = selectedPlayers.reduce((sum, p) => sum + history.together(player.id, p.id), 0);
    return count === 0 ? { kind: 'first', count } : { kind: 'count', count };
  };

  const handleTogglePlayer = (player: Player) => {
    const isSelected = selectedPlayers.find((p) => p.id === player.id);
    if (isSelected) {
      onSelectedPlayersChange(selectedPlayers.filter((p) => p.id !== player.id));
    } else if (selectedPlayers.length < 4) {
      const next = [...selectedPlayers, player];
      onSelectedPlayersChange(next);
      if (next.length === 4) onEditingSelectionChange(false);
    }
  };

  const renderPlayerButton = (player: Player) => {
    const isSelected = selectedPlayers.find((p) => p.id === player.id);
    const isPinned = player.pinned === true;
    const canSelect = selectedPlayers.length < 4 || isSelected;
    const waitingLabel = formatWaiting(player.waitingSince, now);
    const genderColor = getGenderColor(player.gender);
    const relation = getRelation(player);

    return (
      <button
        key={player.id}
        onClick={() => handleTogglePlayer(player)}
        disabled={!canSelect}
        className={`flex items-center justify-between p-2 border rounded-lg text-left transition-colors ${
          isSelected
            ? 'bg-blue-50 border-blue-300'
            : canSelect
              ? 'hover:bg-gray-50 border-gray-200'
              : 'opacity-50 cursor-not-allowed border-gray-200'
        }`}
      >
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className={`text-lg ${genderColor}`}>{getGenderIcon(player.gender)}</span>
          <span className={`font-medium ${genderColor}`}>{player.name}</span>
          {isPinned && (
            <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-yellow-300">
              <Star className="h-3 w-3 mr-1 fill-yellow-400" />
              필수
            </Badge>
          )}
          {player.status === 'playing' && (
            <Badge variant="outline" className="bg-green-100 text-green-800 border-green-300">
              게임중
            </Badge>
          )}
          {player.skillLevel && <Badge className={getSkillLevelColor(player.skillLevel)}>{player.skillLevel}</Badge>}
          {waitingLabel && (
            <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
              <Clock className="h-3 w-3 mr-1" />
              {waitingLabel}
            </Badge>
          )}
          {/* 인원 풀과 달리 0게임도 보여준다 — 누가 덜 뛰었는지 비교하는 화면이라서 */}
          <span className="flex items-center gap-1 text-xs text-gray-600">
            <Trophy className="h-3 w-3" />
            {getGameCount(player.id, games)}게임
          </span>
        </div>
        {relation && (
          <span
            className={`shrink-0 text-xs whitespace-nowrap ${relation.kind === 'last' ? 'font-medium text-red-600' : 'text-gray-500'}`}
          >
            {relation.kind === 'last'
              ? '직전 같이'
              : relation.kind === 'first'
                ? '고른 선수와 처음'
                : `같이 ${relation.count}번`}
          </span>
        )}
        {isSelected && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
      </button>
    );
  };

  const eligibleCount = activePlayers.length + playingPlayers.length;
  const absentCount = players.filter((p) => !p.attending).length;
  // 게임중 선수를 포함하면 4명이 되는 경우 — 대기열에 이미 있는 선수는 어느 쪽이든 못 고른다
  const hiddenPlayingCount = includePlaying
    ? 0
    : players.filter((p) => p.status === 'playing' && !queuedPlayerIds.has(p.id)).length;
  const canReachWithPlaying = eligibleCount + hiddenPlayingCount >= 4;
  const isComplete = selectedPlayers.length === 4;
  const showList = !isComplete || isEditingSelection;
  const b = boundedOnDesktop;

  if (isMobile) {
    const SORTS: SortOption[] = ['wait', 'name', 'game'];
    const SORT_LABEL: Record<SortOption, string> = { wait: '대기시간순', name: '가나다순', game: '게임수순' };
    const SORT_HINT: Record<SortOption, string> = {
      wait: '오래 쉰 선수가 위에 있어요. 탭해서 고르세요',
      name: '이름 가나다순으로 보여줘요. 탭해서 고르세요',
      game: '게임을 적게 한 선수가 위에 있어요. 탭해서 고르세요',
    };

    // 선택해도 행 높이가 변하지 않도록 높이를 고정하고, 선택 표시는 배경과 체크 칸만 바꾼다.
    const renderMobileRow = (player: Player) => {
      const isSelected = selectedPlayers.some((p) => p.id === player.id);
      const canSelect = selectedPlayers.length < 4 || isSelected;
      const waitingLabel = formatWaiting(player.waitingSince, now);
      const relation = getRelation(player);
      const meta = [player.skillLevel, `${getGameCount(player.id, games)}게임`].filter(Boolean).join(' · ');
      return (
        <button
          key={player.id}
          type="button"
          aria-pressed={isSelected}
          onClick={() => handleTogglePlayer(player)}
          disabled={!canSelect}
          className={`flex h-[60px] w-full items-center gap-2 border-b border-gray-100 px-4 text-left ${
            isSelected ? 'bg-blue-50' : 'bg-white'
          } ${canSelect ? '' : 'opacity-50'}`}
        >
          <span
            aria-hidden
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border ${
              isSelected ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white'
            }`}
          >
            {isSelected && <Check className="h-4 w-4" />}
          </span>
          <span className={`min-w-0 truncate text-base font-medium ${getGenderColor(player.gender)}`}>
            {player.pinned === true && <span aria-label="필수 포함">★ </span>}
            {player.name}
          </span>
          <span className="shrink-0 text-xs text-gray-500">{meta}</span>
          <span className="flex-1" />
          {player.status === 'playing' && (
            <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
              게임중
            </span>
          )}
          {relation && (
            <span
              className={`shrink-0 text-xs ${relation.kind === 'last' ? 'font-medium text-red-600' : 'text-gray-500'}`}
            >
              {relation.kind === 'last' ? '직전 같이' : relation.kind === 'first' ? '처음' : `같이 ${relation.count}번`}
            </span>
          )}
          {waitingLabel && <span className="shrink-0 text-[13px] text-blue-800">{waitingLabel}</span>}
        </button>
      );
    };

    return (
      <div className="flex flex-col">
        {editingQueueNumber !== null && onCancelEditQueue && (
          <div className="flex flex-col px-4 pt-3">
            <EditingQueueBanner number={editingQueueNumber} onCancel={onCancelEditQueue} disabled={isSubmitting} />
          </div>
        )}
        <div className="flex flex-col gap-0.5 px-4 pb-2.5 pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">선수 4명 고르기</h2>
            <button
              type="button"
              role="switch"
              aria-checked={includePlaying}
              onClick={() => onIncludePlayingChange(!includePlaying)}
              className="flex h-11 items-center gap-2 text-[13px] text-gray-700"
            >
              게임중 포함
              <span
                aria-hidden
                className={`relative inline-block h-[26px] w-11 rounded-full transition-colors ${
                  includePlaying ? 'bg-blue-600' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`absolute top-[3px] h-5 w-5 rounded-full bg-white transition-all ${
                    includePlaying ? 'left-[21px]' : 'left-[3px]'
                  }`}
                />
              </span>
            </button>
          </div>
          {showList && (
            <div className="mt-1 flex items-center gap-2">
              <span className="shrink-0 text-[13px] font-medium text-gray-500">정렬</span>
              <div role="group" aria-label="정렬" className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1">
                {SORTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sort === value}
                    onClick={() => setSort(value)}
                    className={`h-11 rounded-lg text-sm font-medium ${
                      sort === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                    }`}
                  >
                    {SORT_LABEL[value]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-1 text-[13px] text-gray-600">
            {showList ? SORT_HINT[sort] : '선수를 탭한 뒤 다른 선수를 탭하면 자리가 바뀝니다'}
          </p>
        </div>

        {!showList ? (
          <div className="flex flex-col gap-3 px-4">
            <TeamCourtBox
              players={selectedPlayers as [Player, Player, Player, Player]}
              size="hero"
              interactive
              onChange={onSelectedPlayersChange}
              games={games}
            />
            <PickCheckPanel selectedPlayers={selectedPlayers} candidates={pickCandidates} history={history} now={now} />
          </div>
        ) : (
          <div className="border-t border-gray-100">
            {eligibleCount < 4 && (
              <div className="flex flex-col items-center gap-2 px-4 py-4 text-center">
                <p className="text-sm text-gray-500">
                  {!includePlaying && canReachWithPlaying
                    ? `쉬는 선수가 ${eligibleCount}명뿐이에요. 위의 '게임중 포함'을 켜면 게임중인 선수도 고를 수 있어요`
                    : absentCount > 0
                      ? `참석한 선수가 부족해요 (고를 수 있는 선수 ${eligibleCount}명)`
                      : `고를 수 있는 선수가 부족해요 (${eligibleCount}명)`}
                </p>
                {queuedPlayerIds.size > 0 && <p className="text-xs text-gray-400">대기열에 있는 선수는 제외돼요</p>}
                {onOpenAttendancePicker && absentCount > 0 && (
                  <Button variant="secondary" className="h-11" onClick={onOpenAttendancePicker}>
                    미참석 {absentCount}명 중 참석자 체크
                  </Button>
                )}
              </div>
            )}
            {activePlayers.length > 0 && (
              <div role="group" aria-label="쉬는 선수">
                {activePlayers.map(renderMobileRow)}
              </div>
            )}
            {playingPlayers.length > 0 && (
              <div role="group" aria-label="게임중 — 끝나면 바로 다음 게임">
                <p className="bg-gray-50 px-4 py-1.5 text-xs font-medium text-gray-500">
                  게임중 — 끝나면 바로 다음 게임
                </p>
                {playingPlayers.map(renderMobileRow)}
              </div>
            )}
          </div>
        )}
        <div aria-hidden className="h-52" />

        <PickSlotBar
          variant="mobile"
          selectedPlayers={selectedPlayers}
          isComplete={isComplete}
          isEditingSelection={isEditingSelection}
          pickMode={pickMode}
          randomDisabled={randomDisabled}
          isSubmitting={isSubmitting}
          isEditingQueue={editingQueueNumber !== null}
          onConfirm={onConfirm}
          onRandomPick={onRandomPick}
          onRecommendPick={onRecommendPick}
          onEditSelection={() => onEditingSelectionChange(true)}
          onCancel={onCancel}
        />
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-3 ${b ? 'md:h-full md:min-h-0' : ''}`}>
      {editingQueueNumber !== null && onCancelEditQueue && (
        <EditingQueueBanner number={editingQueueNumber} onCancel={onCancelEditQueue} disabled={isSubmitting} />
      )}
      {/* 데스크톱 슬롯 바는 패널 맨 위에 둔다. 아래에 sticky로 두면 짧은 화면(잠금 해제 레이아웃)에서 스크롤해야 보였다. */}
      <PickSlotBar
        variant="desktop"
        selectedPlayers={selectedPlayers}
        isComplete={isComplete}
        isEditingSelection={isEditingSelection}
        pickMode={pickMode}
        randomDisabled={randomDisabled}
        isSubmitting={isSubmitting}
        isEditingQueue={editingQueueNumber !== null}
        onConfirm={onConfirm}
        onRandomPick={onRandomPick}
        onRecommendPick={onRecommendPick}
        onEditSelection={() => onEditingSelectionChange(true)}
        onCancel={onCancel}
      />
      {!showList ? (
        /* 4명 선택 완료 — 랜덤 뽑기 결과와 동일하게 탭해서 자리를 바꾸는 UI로 전환 */
        <div className={`flex flex-col items-center gap-2 ${b ? 'md:flex-1 md:min-h-0 md:overflow-y-auto' : ''}`}>
          {/* justify-center + overflow는 넘칠 때 위쪽이 스크롤로도 안 보이게 잘린다. 가운데 정렬은 안쪽 my-auto로 한다 */}
          <div className={`flex w-full max-w-md flex-col gap-3 ${b ? 'board-fit:my-auto' : ''}`}>
            <TeamCourtBox
              players={selectedPlayers as [Player, Player, Player, Player]}
              size="hero"
              interactive
              onChange={onSelectedPlayersChange}
              games={games}
            />
            <p className="text-center text-sm text-gray-500 -mt-1">선수를 탭한 뒤 다른 선수를 탭하면 자리가 바뀝니다</p>
            <PickCheckPanel selectedPlayers={selectedPlayers} candidates={pickCandidates} history={history} now={now} />
          </div>
        </div>
      ) : (
        <div className={`flex flex-col border rounded-xl ${b ? 'md:flex-1 md:min-h-0' : ''}`}>
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-2">
            <h3 className="text-base md:text-lg font-semibold flex items-center gap-2">
              선수 4명 고르기
              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                {selectedPlayers.length}/4 선택
              </Badge>
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePlaying}
                  onChange={(e) => onIncludePlayingChange(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                게임중인 선수 포함
              </label>
              <span className="text-gray-400 font-medium">정렬</span>
              <div className="flex rounded-md border border-gray-200 overflow-hidden">
                {(
                  [
                    ['wait', '대기시간순'],
                    ['name', '가나다순'],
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
          </div>
          <div
            className={`px-4 pb-3 max-h-[55vh] overflow-y-auto scroll-fade ${b ? 'board-fit:max-h-none md:flex-1 md:min-h-0' : ''}`}
          >
            {eligibleCount < 4 && (
              <div className="flex flex-col items-center gap-2 py-3 text-center">
                {!includePlaying && canReachWithPlaying ? (
                  <>
                    <p className="text-sm text-gray-500">
                      쉬는 선수가 {eligibleCount}명뿐이에요. 게임중인 선수도 고를 수 있어요
                    </p>
                    <Button variant="secondary" size="sm" onClick={() => onIncludePlayingChange(true)}>
                      게임중인 선수 포함
                    </Button>
                  </>
                ) : (
                  <p className="text-sm text-gray-500">
                    {absentCount > 0
                      ? `참석한 선수가 부족해요 (고를 수 있는 선수 ${eligibleCount}명)`
                      : `고를 수 있는 선수가 부족해요 (${eligibleCount}명)`}
                  </p>
                )}
                {queuedPlayerIds.size > 0 && <p className="text-xs text-gray-400">대기열에 있는 선수는 제외돼요</p>}
                {onOpenAttendancePicker && absentCount > 0 && (
                  <Button variant="secondary" size="sm" onClick={onOpenAttendancePicker}>
                    미참석 {absentCount}명 중 참석자 선택
                  </Button>
                )}
              </div>
            )}
            {eligibleCount > 0 && (
              <div className="flex flex-col gap-3">
                {activePlayers.length > 0 && (
                  <div
                    role="group"
                    aria-label="쉬는 선수"
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2"
                  >
                    {activePlayers.map(renderPlayerButton)}
                  </div>
                )}
                {playingPlayers.length > 0 && (
                  <div role="group" aria-label="게임중 — 끝나면 바로 다음 게임">
                    <p className="text-xs font-medium text-gray-500 mb-1.5">게임중 — 끝나면 바로 다음 게임</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {playingPlayers.map(renderPlayerButton)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
