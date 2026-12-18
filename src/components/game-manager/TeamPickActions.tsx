'use client';

import { Button } from '@/components/ui/button';

interface TeamPickActionsProps {
  size: 'sm' | 'lg';
  /** 4명이 다 찼는지 */
  isComplete: boolean;
  isEditingSelection: boolean;
  /** 지금 선택이 랜덤 채우기 결과면 "다시 뽑기"로 바뀐다 */
  isRandomResult: boolean;
  randomDisabled: boolean;
  isSubmitting?: boolean;
  onConfirm: () => void;
  onRandomPick: () => void;
  onEditSelection: () => void;
  onCancel: () => void;
  className?: string;
}

/** 팀 뽑기 버튼 묶음. PC 카드 헤더(부모)와 모바일 하단(CustomTeamPicker)이 같은 구성을 쓰도록 한 곳에 둔다. */
export default function TeamPickActions({
  size,
  isComplete,
  isEditingSelection,
  isRandomResult,
  randomDisabled,
  isSubmitting = false,
  onConfirm,
  onRandomPick,
  onEditSelection,
  onCancel,
  className,
}: TeamPickActionsProps) {
  return (
    <div className={className}>
      <Button size={size} onClick={onConfirm} disabled={!isComplete || isSubmitting}>
        {isSubmitting ? '대기열에 넣는 중…' : '대기열에 넣기'}
      </Button>
      <Button size={size} variant="outline" onClick={onRandomPick} disabled={randomDisabled || isSubmitting}>
        {isRandomResult ? '다시 뽑기' : '랜덤 뽑기 🎲'}
      </Button>
      {isComplete && !isEditingSelection && (
        <Button size={size} variant="outline" onClick={onEditSelection} disabled={isSubmitting}>
          선수 바꾸기
        </Button>
      )}
      <Button size={size} variant="outline" onClick={onCancel} disabled={isSubmitting}>
        선택 비우기
      </Button>
    </div>
  );
}
