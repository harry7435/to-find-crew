'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import PlayerForm, { type PlayerFormHandle, type StagedPlayerData } from '@/components/game-manager/PlayerForm';

interface PlayerAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  // 실패하면 false. 실패한 선수는 목록에 남아 다시 시도할 수 있다.
  onAddPlayer: (player: StagedPlayerData) => Promise<boolean> | boolean;
  showOneTime?: boolean;
}

type StagedPlayer = StagedPlayerData & { key: number };

const AGE_LABELS: Record<string, string> = {
  '10s': '10대',
  '20s': '20대',
  '30s': '30대',
  '40s': '40대',
  '50s': '50대',
  '60s+': '60대 이상',
};

function genderIcon(gender?: 'male' | 'female') {
  if (!gender) return '👤';
  return gender === 'male' ? '♂️' : '♀️';
}

export default function PlayerAddModal({ isOpen, onClose, onAddPlayer, showOneTime = false }: PlayerAddModalProps) {
  const confirm = useConfirm();
  const formRef = useRef<PlayerFormHandle>(null);
  const nextKey = useRef(0);
  const [staged, setStaged] = useState<StagedPlayer[]>([]);
  const [hasPending, setHasPending] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const registeringRef = useRef(false);

  // 닫히면(다시 열 때 이전 목록이 남지 않도록) 목록을 비운다.
  useEffect(() => {
    if (!isOpen) {
      setStaged([]);
      setHasPending(false);
    }
  }, [isOpen]);

  const handleStage = useCallback((player: StagedPlayerData) => {
    setStaged((prev) => [...prev, { ...player, key: nextKey.current++ }]);
  }, []);

  const handleOpenChange = async (open: boolean) => {
    if (open || isRegistering) return;
    // 아래 등록 버튼과 같은 기준(목록 + 이름칸에 입력만 한 사람)으로 묻는다.
    const unsaved = staged.length + (hasPending ? 1 : 0);
    if (unsaved > 0) {
      const ok = await confirm({
        title: `입력한 ${unsaved}명을 등록하지 않고 닫을까요?`,
        confirmText: '닫기',
        cancelText: '계속 입력',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    onClose();
  };

  const handleRegister = async () => {
    // takePending의 검증을 기다리는 동안엔 isRegistering이 아직 false라 버튼이 잠기지 않는다.
    // 그 사이 두 번째 클릭이 목록 전체를 한 번 더 등록하지 않도록 ref로 막는다.
    if (registeringRef.current) return;
    registeringRef.current = true;
    try {
      await registerAll();
    } finally {
      registeringRef.current = false;
    }
  };

  const registerAll = async () => {
    const list = [...staged];
    const pending = await formRef.current?.takePending();
    if (pending === false) return;
    if (pending) list.push({ ...pending, key: nextKey.current++ });
    if (list.length === 0) return;

    setIsRegistering(true);
    const failed: StagedPlayer[] = [];
    // 입력 순서대로 들어가도록 하나씩 차례로 등록한다.
    for (const { key, ...player } of list) {
      let ok = false;
      try {
        ok = await onAddPlayer(player);
      } catch {
        ok = false;
      }
      if (!ok) failed.push({ ...player, key });
    }
    setIsRegistering(false);

    const done = list.length - failed.length;
    if (done > 0) toast.success(`${done}명을 등록했어요`);
    if (failed.length === 0) {
      onClose();
    } else {
      setStaged(failed);
    }
  };

  const count = staged.length + (hasPending ? 1 : 0);

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg flex flex-col max-h-[90dvh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>선수 등록</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-gray-500 -mt-2">여러 명을 추가한 뒤 한 번에 등록할 수 있습니다</p>

        {/* 스크롤 영역은 overflow로 자식의 포커스 링(바깥쪽 ring-offset)까지 잘라 낸다. 링이 들어갈 만큼
            안쪽 여백을 주고 같은 만큼 음수 마진으로 되돌려 정렬은 그대로 둔다. */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 -m-1 p-1">
          <PlayerForm
            ref={formRef}
            onStagePlayer={handleStage}
            onPendingChange={setHasPending}
            isDisabled={isRegistering}
            showOneTime={showOneTime}
          />

          <section aria-label="등록할 선수" className="space-y-2">
            <h3 className="text-sm font-medium">등록할 선수 {staged.length}명</h3>
            {staged.length === 0 ? (
              <p className="text-sm text-gray-500 rounded-md border border-dashed p-3 text-center">
                이름을 입력하고 [추가]를 누르면 여기에 모입니다
              </p>
            ) : (
              <ul className="max-h-48 overflow-y-auto rounded-md border divide-y">
                {staged.map((p) => (
                  <li key={p.key} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="shrink-0">{genderIcon(p.gender)}</span>
                    <span className="font-medium truncate">{p.name}</span>
                    {p.ageGroup && <span className="text-xs text-gray-500 shrink-0">{AGE_LABELS[p.ageGroup]}</span>}
                    {p.skillLevel && (
                      <Badge variant="outline" className="shrink-0">
                        {p.skillLevel}
                      </Badge>
                    )}
                    {p.isOneTime && (
                      <Badge variant="secondary" className="shrink-0">
                        1회성
                      </Badge>
                    )}
                    <button
                      type="button"
                      aria-label={`${p.name} 빼기`}
                      disabled={isRegistering}
                      onClick={() => setStaged((prev) => prev.filter((x) => x.key !== p.key))}
                      className="ml-auto shrink-0 rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <DialogFooter>
          <Button type="button" onClick={handleRegister} disabled={count === 0 || isRegistering}>
            {isRegistering ? '등록 중…' : `${count}명 등록`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
