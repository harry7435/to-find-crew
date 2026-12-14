'use client';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { skillLevelLabel, genderLabel } from '@/utils/guestLabels';
import type { LinkRequestItem } from '@/hooks/useLinkRequests';

interface LinkRequestsModalProps {
  isOpen: boolean;
  onClose: () => void;
  requests: LinkRequestItem[];
  busyIds: Set<string>;
  onApprove: (requestId: string) => void;
  onReject: (requestId: string) => void;
}

/** 참가자가 "이 등록 명단이 나"라고 보낸 요청을 운영진이 합치거나 거절하는 모달. */
export default function LinkRequestsModal({
  isOpen,
  onClose,
  requests,
  busyIds,
  onApprove,
  onReject,
}: LinkRequestsModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>연결 요청</DialogTitle>
          <DialogDescription>
            합치면 등록 명단의 정보와 게임 기록이 로그인 참가자로 옮겨지고, 등록 명단 항목은 사라져요.
          </DialogDescription>
        </DialogHeader>
        {requests.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">대기 중인 요청이 없어요</p>
        ) : (
          <ul className="space-y-2 max-h-[60vh] overflow-y-auto">
            {requests.map((r) => {
              const busy = busyIds.has(r.id);
              return (
                <li key={r.id} className="rounded-md border p-3 space-y-2">
                  <p className="text-sm">
                    <span className="font-semibold">{r.requesterName}</span>
                    <span className="mx-1 text-gray-400">→</span>
                    등록 명단의 <span className="font-semibold">{r.guestName}</span>
                    <span className="ml-1 text-xs text-gray-500">
                      ({genderLabel(r.guestGender)} · {skillLevelLabel(r.guestSkillLevel)})
                    </span>
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => onReject(r.id)}>
                      거절
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => onApprove(r.id)}>
                      {busy ? '처리 중...' : '합치기'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
