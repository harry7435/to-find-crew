'use client';

import { Player } from '@/hooks/useGameManager';

interface PickSlotBarProps {
  /** mobile: 하단 탭 바 위에 고정. desktop: 팀 뽑기 패널 맨 위에 두는 바. */
  variant: 'mobile' | 'desktop';
  selectedPlayers: Player[];
  isComplete: boolean;
  isEditingSelection: boolean;
  /** 지금 선택이 채우기 결과이고 어느 방식이었는지. 그 방식의 버튼이 "다시 뽑기"로 바뀐다 */
  pickMode: 'random' | 'recommend' | null;
  randomDisabled: boolean;
  isSubmitting?: boolean;
  /** 대기 게임을 수정하는 중이면 확정 버튼이 "대기열 수정"이 된다. */
  isEditingQueue?: boolean;
  onConfirm: () => void;
  onRandomPick: () => void;
  onRecommendPick: () => void;
  onEditSelection: () => void;
  onCancel: () => void;
}

/**
 * 팀 뽑기 작업 바: 몇 명 골랐는지, 4칸 슬롯, [랜덤으로 채우기] [추천으로 채우기](해당 방식 결과면 다시 뽑기), [대기열에 넣기].
 * 모바일 하단 바와 PC 패널 하단 바가 같은 구성을 쓰도록 한 곳에 둔다.
 */
export default function PickSlotBar({
  variant,
  selectedPlayers,
  isComplete,
  isEditingSelection,
  pickMode,
  randomDisabled,
  isSubmitting = false,
  isEditingQueue = false,
  onConfirm,
  onRandomPick,
  onRecommendPick,
  onEditSelection,
  onCancel,
}: PickSlotBarProps) {
  const isMobile = variant === 'mobile';
  const pickedCount = selectedPlayers.length;
  return (
    <div
      role="region"
      aria-label="팀 뽑기 작업"
      className={
        isMobile
          ? 'fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex flex-col gap-2 border-t border-gray-200 bg-white px-4 py-2.5 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]'
          : 'flex shrink-0 flex-col gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5'
      }
    >
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-bold">{pickedCount}/4명 골랐어요</span>
        <div className="flex items-center">
          {isComplete && !isEditingSelection && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onEditSelection}
              className={`px-2 text-blue-600 disabled:opacity-40 ${isMobile ? 'h-11' : 'h-9'}`}
            >
              선수 바꾸기
            </button>
          )}
          <button
            type="button"
            disabled={pickedCount === 0 || isSubmitting}
            onClick={onCancel}
            className={`px-2 text-gray-600 disabled:opacity-40 ${isMobile ? 'h-11' : 'h-9'}`}
          >
            비우기
          </button>
        </div>
      </div>
      <div className="flex gap-1.5">
        {[0, 1, 2, 3].map((i) => {
          const picked = selectedPlayers[i];
          return picked ? (
            <span
              key={picked.id}
              className={`flex h-9 min-w-0 flex-1 items-center justify-center truncate rounded-lg px-1 text-[13px] font-medium ${
                picked.gender === 'female' ? 'bg-pink-50 text-pink-700' : 'bg-blue-50 text-blue-700'
              }`}
            >
              <span className="truncate">{picked.name}</span>
            </span>
          ) : (
            <span
              key={`empty-${i}`}
              className="flex h-9 min-w-0 flex-1 items-center justify-center truncate rounded-lg border-[1.5px] border-dashed border-slate-300 px-1 text-[13px] text-gray-500"
            >
              선수 {i + 1}
            </span>
          );
        })}
      </div>
      <div className="flex gap-2">
        {(
          [
            ['random', '랜덤으로 채우기', onRandomPick],
            ['recommend', '추천으로 채우기', onRecommendPick],
          ] as const
        ).map(([mode, label, onClick]) => (
          <button
            key={mode}
            type="button"
            onClick={onClick}
            disabled={randomDisabled || isSubmitting}
            className={`min-w-0 flex-1 truncate rounded-xl border border-gray-300 bg-white font-medium hover:bg-gray-50 disabled:opacity-40 ${
              isMobile ? 'h-12 px-1 text-[13px]' : 'h-10 text-sm'
            }`}
          >
            {pickMode === mode ? '다시 뽑기' : label}
          </button>
        ))}
        <button
          type="button"
          onClick={onConfirm}
          disabled={!isComplete || isSubmitting}
          className={`min-w-0 flex-[1.2] truncate rounded-xl bg-gray-900 font-bold text-white disabled:bg-gray-400 ${
            isMobile ? 'h-12 px-1 text-sm' : 'h-10 text-sm'
          }`}
        >
          {isEditingQueue
            ? isSubmitting
              ? isMobile
                ? '수정 중…'
                : '대기열 수정 중…'
              : '대기열 수정'
            : isSubmitting
              ? isMobile
                ? '넣는 중…'
                : '대기열에 넣는 중…'
              : '대기열에 넣기'}
        </button>
      </div>
    </div>
  );
}
