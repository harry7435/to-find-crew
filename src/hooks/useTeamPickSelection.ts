'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Player } from '@/hooks/useGameManager';
import { fillRandomTeam, fillRecommendedTeam, getPickCandidates } from '@/utils/smartTeamPicker';
import type { PairHistory } from '@/utils/pairHistory';

export type PickMode = 'random' | 'recommend';

/**
 * 팀 뽑기 탭의 선택 상태. OrganizerBoard와 /game-manager가 같은 모양으로 쓴다.
 *
 * 랜덤 뽑기는 별도 상태가 아니다 — 결과는 그냥 "4명이 다 찬 selectedPlayers"이고,
 * randomFixedIds만 "그 랜덤 직전에 고정돼 있던 사람"을 기억해 다시 뽑기가 나머지 자리만 굴리게 한다.
 * 사용자가 직접 토글하거나 다시 선택을 누르면 기억을 지워 선택이 온전히 사용자의 것이 된다.
 */
export function useTeamPickSelection(players: Player[], queuedPlayerIds: Set<string>, history: PairHistory) {
  const [selectedPlayers, setSelectedPlayersState] = useState<Player[]>([]);
  const [isEditingSelection, setIsEditingSelectionState] = useState(false);
  const [includePlaying, setIncludePlayingState] = useState(false);
  const [randomFixedIds, setRandomFixedIdsState] = useState<string[] | null>(null);
  const [pickMode, setPickMode] = useState<PickMode | null>(null);
  // 고정 인원 기억과 만든 방식은 항상 함께 지운다
  const setRandomFixedIds = useCallback((ids: string[] | null) => {
    setRandomFixedIdsState(ids);
    if (ids === null) setPickMode(null);
  }, []);

  // 같은 사람끼리 자리만 바뀐 경우(TeamCourtBox 탭 교체)는 랜덤 기억을 유지하고, 사람이 달라지면 지운다.
  const setSelectedPlayers = useCallback(
    (next: Player[]) => {
      const prevIds = new Set(selectedPlayers.map((p) => p.id));
      const sameSet = next.length === selectedPlayers.length && next.every((p) => prevIds.has(p.id));
      if (!sameSet) setRandomFixedIds(null);
      setSelectedPlayersState(next);
    },
    [selectedPlayers, setRandomFixedIds],
  );

  const setIsEditingSelection = useCallback(
    (value: boolean) => {
      setIsEditingSelectionState(value);
      if (value) setRandomFixedIds(null);
    },
    [setRandomFixedIds],
  );

  // 끄면 이미 고른 게임중 선수가 보이지 않는 채로 확정되지 않도록, 아래 effect가 선택에서 뺀다.
  const setIncludePlaying = useCallback((checked: boolean) => setIncludePlayingState(checked), []);

  /** 선택·랜덤 기억을 모두 비운다(취소, 확정 성공, 일괄 변경). */
  const reset = useCallback(() => {
    setSelectedPlayersState([]);
    setIsEditingSelectionState(false);
    setRandomFixedIds(null);
  }, [setRandomFixedIds]);

  /** 삭제·미참석으로 더 못 고르게 된 선수를 선택에서 뺀다. */
  const dropPlayers = useCallback(
    (ids: string[]) => {
      if (!selectedPlayers.some((p) => ids.includes(p.id))) return;
      setRandomFixedIds(null);
      setSelectedPlayersState(selectedPlayers.filter((p) => !ids.includes(p.id)));
    },
    [selectedPlayers, setRandomFixedIds],
  );

  // 선택한 선수가 목록에서 사라지거나 고를 수 없는 상태(휴식·대기열 합류·게임중 토글 해제)가 되면 뺀다.
  useEffect(() => {
    const candidateIds = new Set(getPickCandidates(players, includePlaying, queuedPlayerIds).map((p) => p.id));
    if (selectedPlayers.every((p) => candidateIds.has(p.id))) return;
    setRandomFixedIds(null);
    setSelectedPlayersState(selectedPlayers.filter((p) => candidateIds.has(p.id)));
  }, [players, includePlaying, queuedPlayerIds, selectedPlayers, setRandomFixedIds]);

  const isRandomResult = randomFixedIds !== null;
  // 처음 랜덤은 4명이 이미 찼으면 채울 자리가 없다. 다시 뽑기는 기억해 둔 고정 인원 기준이라 항상 가능하다.
  const randomDisabled = !isRandomResult && selectedPlayers.length >= 4;

  const pick = useCallback(
    (mode: PickMode) => {
      const candidates = getPickCandidates(players, includePlaying, queuedPlayerIds);
      const byId = new Map(candidates.map((p) => [p.id, p]));
      let fixedIds: string[];
      if (randomFixedIds) {
        fixedIds = randomFixedIds.filter((id) => byId.has(id));
      } else {
        // 직접 체크한 선수 + 인원 풀에서 필수(pinned)로 표시한 선수
        const ids = new Set(selectedPlayers.map((p) => p.id));
        candidates.forEach((p) => {
          if (p.pinned === true) ids.add(p.id);
        });
        fixedIds = Array.from(ids).filter((id) => byId.has(id));
        // 직접 고른 건 4명 이하인데 인원 풀의 필수 표시가 더해져 넘치면, 이유가 보이도록 따로 알린다.
        const pinnedExtra = fixedIds.length - selectedPlayers.filter((p) => byId.has(p.id)).length;
        if (fixedIds.length > 4 && pinnedExtra > 0) {
          toast.error(
            `직접 고른 ${fixedIds.length - pinnedExtra}명과 인원 풀의 필수 ${pinnedExtra}명을 합치면 4명을 넘어요. 필수 표시를 풀거나 선택을 줄여주세요`,
          );
          return;
        }
      }
      try {
        const fixed = fixedIds.map((id) => byId.get(id)!);
        const team =
          mode === 'recommend' ? fillRecommendedTeam(candidates, fixed, history) : fillRandomTeam(candidates, fixed);
        setSelectedPlayersState(team);
        setRandomFixedIdsState(fixedIds);
        setPickMode(mode);
        setIsEditingSelectionState(false);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '선수를 뽑는데 실패했습니다');
      }
    },
    [players, includePlaying, queuedPlayerIds, randomFixedIds, selectedPlayers, history],
  );

  const randomPick = useCallback(() => pick('random'), [pick]);
  const recommendPick = useCallback(() => pick('recommend'), [pick]);

  return {
    selectedPlayers,
    setSelectedPlayers,
    isEditingSelection,
    setIsEditingSelection,
    includePlaying,
    setIncludePlaying,
    isRandomResult,
    randomDisabled,
    randomPick,
    recommendPick,
    pickMode,
    reset,
    dropPlayers,
  };
}
