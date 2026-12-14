'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { genderLabel, skillLevelLabel } from '@/utils/guestLabels';

export interface LinkableGuest {
  id: string;
  name: string;
  gender: string;
  skill_level: number;
}

interface LinkGuestStepProps {
  guests: LinkableGuest[];
  /** 내 프로필 이름. 같은 이름의 등록 명단을 목록 맨 위로 올리는 데만 쓴다(미리 선택하지 않는다). */
  myName?: string | null;
  /** 참가 호출 중이면 true. */
  isJoining: boolean;
  /** 고른 명단과 연결 요청을 남기며 참가한다. */
  onConfirm: (guestId: string) => void;
  /** 명단에 없으면 연결 요청 없이 참가한다. */
  onNotInList: () => void;
  /** 참가하지 않고 이전 화면으로 돌아간다. */
  onBack: () => void;
}

/** 이름 비교용 정규화: 앞뒤·중간 공백을 모두 없애고 대소문자를 무시한다. */
export function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

/**
 * 로그인 사용자가 참가자로 추가되기 *전에* "운영진이 미리 등록해 둔 명단 중 나"를 고르는 단계.
 * 이 화면에서는 서버에 아무것도 쓰지 않는다. 고르면 참가 API가 참가와 연결 요청을 같이 처리한다.
 * 계정 이름이 별명인 경우가 많아 전체 명단을 보여주고, 프로필 이름과 같은 항목만 위로 정렬한다.
 * 이름이 같아도 자동으로 합치거나 선택하지 않는다. 합치기는 운영진이 승인해야 일어난다.
 */
export default function LinkGuestStep({
  guests,
  myName,
  isJoining,
  onConfirm,
  onNotInList,
  onBack,
}: LinkGuestStepProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const sortedGuests = useMemo(() => {
    const mine = myName ? normalizeName(myName) : null;
    const isMatch = (g: LinkableGuest) => mine !== null && mine !== '' && normalizeName(g.name) === mine;
    // 정렬은 안정적이라 일치 항목끼리, 나머지끼리는 받은 순서(이름순)를 유지한다.
    return [...guests].sort((a, b) => Number(isMatch(b)) - Number(isMatch(a)));
  }, [guests, myName]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold">혹시 운영진이 미리 등록해 둔 분이세요?</h3>
        <p className="mt-1 text-sm text-gray-600">운영진이 미리 명단에 등록해 둔 분이면 본인 이름을 골라 주세요.</p>
      </div>
      <div role="radiogroup" aria-label="등록 명단" className="space-y-2 max-h-72 overflow-y-auto">
        {sortedGuests.map((g) => (
          <label
            key={g.id}
            className={`flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm ${
              selectedId === g.id ? 'border-blue-500 bg-blue-50' : 'border-gray-200'
            }`}
          >
            <input
              type="radio"
              name="link-guest"
              value={g.id}
              checked={selectedId === g.id}
              onChange={() => setSelectedId(g.id)}
              disabled={isJoining}
            />
            <span className="font-medium">{g.name}</span>
            <span className="text-xs text-gray-500">
              {genderLabel(g.gender)} · {skillLevelLabel(g.skill_level)}
            </span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-500">
        고르면 참가하면서 운영진에게 연결 요청이 가요. 운영진이 확인하고 승인해야 명단이 합쳐져요.
      </p>
      <Button
        onClick={() => selectedId && onConfirm(selectedId)}
        disabled={!selectedId || isJoining}
        className="w-full"
      >
        {isJoining ? '참가 중...' : '이 분이 저예요, 참가하기'}
      </Button>
      <Button variant="outline" onClick={onNotInList} disabled={isJoining} className="w-full">
        명단에 없어요, 그냥 참가하기
      </Button>
      <Button variant="ghost" onClick={onBack} disabled={isJoining} className="w-full">
        돌아가기
      </Button>
    </div>
  );
}
