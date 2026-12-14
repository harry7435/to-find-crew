'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { recordApiFailure } from '@/lib/monitoring';
import { genderLabel, skillLevelLabel } from '@/utils/guestLabels';

export interface LinkableGuest {
  id: string;
  name: string;
  gender: string;
  skill_level: number;
}

interface LinkGuestStepProps {
  sessionId: string;
  guests: LinkableGuest[];
  /** 내 프로필 이름. 같은 이름의 등록 명단을 목록 맨 위로 올리는 데만 쓴다(미리 선택하지 않는다). */
  myName?: string | null;
  /**
   * 세션으로 넘어갈 때 부른다. answered는 요청을 보냈거나 "명단에 없어요"로 답했으면 true,
   * 요청이 실패한 채 건너뛰었으면 false(다음 참가 때 다시 묻는다).
   */
  onDone: (answered: boolean) => void;
}

/** 이름 비교용 정규화: 앞뒤·중간 공백을 모두 없애고 대소문자를 무시한다. */
export function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

/**
 * 로그인으로 막 참가한 사람이 "운영진이 미리 등록해 둔 명단 중 나"를 고르는 단계.
 * 계정 이름이 별명인 경우가 많아 전체 명단을 보여주고, 프로필 이름과 같은 항목만 위로 정렬한다.
 * 이름이 같아도 자동으로 합치거나 선택하지 않는다. 여기서는 요청만 남기고, 합치기는 운영진이 승인해야 일어난다.
 * 요청이 실패해도 참가는 이미 끝났으므로 에러를 보여주고 세션으로 계속 진행할 수 있게 한다.
 */
export default function LinkGuestStep({ sessionId, guests, myName, onDone }: LinkGuestStepProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const sortedGuests = useMemo(() => {
    const mine = myName ? normalizeName(myName) : null;
    const isMatch = (g: LinkableGuest) => mine !== null && mine !== '' && normalizeName(g.name) === mine;
    // 정렬은 안정적이라 일치 항목끼리, 나머지끼리는 받은 순서(이름순)를 유지한다.
    return [...guests].sort((a, b) => Number(isMatch(b)) - Number(isMatch(a)));
  }, [guests, myName]);

  const handleSend = async () => {
    if (!selectedId) return;
    setIsSending(true);
    setFailed(false);
    const path = '/api/badminton/sessions/link-requests';
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, guest_participant_id: selectedId }),
      }).catch((error) => {
        recordApiFailure('POST', path, 'network');
        throw error;
      });
      if (!response.ok) recordApiFailure('POST', path, response.status);
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || '요청을 보내지 못했습니다');
      toast.success('운영진에게 요청을 보냈어요', { description: '운영진이 확인하면 명단이 합쳐져요' });
      onDone(true);
    } catch (error) {
      console.error('Link request error:', error);
      setFailed(true);
      toast.error('요청을 보내지 못했습니다', {
        description: error instanceof Error ? error.message : '잠시 후 다시 시도해 주세요',
      });
    } finally {
      setIsSending(false);
    }
  };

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
              disabled={isSending}
            />
            <span className="font-medium">{g.name}</span>
            <span className="text-xs text-gray-500">
              {genderLabel(g.gender)} · {skillLevelLabel(g.skill_level)}
            </span>
          </label>
        ))}
      </div>
      <p className="text-xs text-gray-500">
        요청만 보내져요. 운영진이 확인하고 승인해야 명단이 합쳐지고, 그 전에는 아무것도 바뀌지 않아요.
      </p>
      {failed && <p className="text-xs text-red-600">요청이 실패했어요. 다시 시도하거나 건너뛰고 입장할 수 있어요.</p>}
      <Button onClick={handleSend} disabled={!selectedId || isSending} className="w-full">
        {isSending ? '보내는 중...' : failed ? '다시 보내기' : '이 분이 저예요 (운영진에게 확인 요청)'}
      </Button>
      <Button variant="outline" onClick={() => onDone(!failed)} disabled={isSending} className="w-full">
        {failed ? '건너뛰고 입장하기' : '명단에 없어요'}
      </Button>
    </div>
  );
}
