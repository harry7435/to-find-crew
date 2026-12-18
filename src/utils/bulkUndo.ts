import type { Player } from '@/hooks/useGameManager';

/** 일괄 변경 직전 한 명의 값. 되돌리기는 이 값을 그대로 다시 쓴다. */
export interface PlayerUndoEntry {
  id: string;
  attending: boolean;
  status: Player['status'];
  pinned: boolean;
  waitingSince: string | null;
  ready: boolean;
}

/**
 * 쓰기 전에 호출해 대상 선수들의 이전 값을 복사해 둔다.
 * 쓰기가 끝난 뒤 ref나 최신 state에서 읽으면 이미 바뀐 값이라 되돌릴 수 없다
 * (useBoardRealtime의 playersRef는 await 뒤에도 옛 값일 수 있어 믿을 수 없다).
 */
export function captureUndo(players: Player[], ids: string[], readyIds: Set<string>): PlayerUndoEntry[] {
  const wanted = new Set(ids);
  return players
    .filter((p) => wanted.has(p.id))
    .map((p) => ({
      id: p.id,
      attending: p.attending === true,
      status: p.status,
      pinned: p.pinned === true,
      waitingSince: p.waitingSince ?? null,
      ready: readyIds.has(p.id),
    }));
}

interface UndoActions {
  updatePlayer: (id: string, updates: Partial<Omit<Player, 'id'>>) => unknown;
  setAttending: (id: string, attending: boolean) => unknown;
  setReadyMany: (ids: string[], ready: boolean) => void;
}

export type UndoKind = 'rest' | 'unattend';

export interface UndoResult {
  restored: number;
  skipped: number;
  failed: number;
}

/** 일괄 변경 직후의 상태 그대로인 선수만 되돌릴 수 있다. 그 사이 다시 대기열·게임에 들어갔다면 덮어쓰면 이중 배정이 된다. */
function isStillInPostActionState(kind: UndoKind, current: Player | undefined): boolean {
  if (!current) return false;
  if (kind === 'rest') return current.attending === true && current.status === 'resting';
  return current.attending !== true && current.status !== 'playing' && current.status !== 'queued';
}

/**
 * 캡처해 둔 값으로 되돌린다. 되돌리는 시점의 최신 선수 목록(getCurrent)으로 한 명씩 확인해, 그새 상태가 바뀐 선수는 건너뛴다.
 * 참석 해제를 되돌릴 때는 setAttending이 대기 시작 시각을 지금으로 쓰므로, 참석을 먼저 켠 뒤 원래 상태·대기 시각을 덮어쓴다.
 * 준비완료는 실제로 복원된 선수에게만 다시 켠다.
 */
export async function restoreUndo(
  entries: PlayerUndoEntry[],
  actions: UndoActions,
  kind: UndoKind,
  getCurrent: () => Player[],
): Promise<UndoResult> {
  const current = new Map(getCurrent().map((p) => [p.id, p]));
  const eligible = entries.filter((e) => isStillInPostActionState(kind, current.get(e.id)));
  // 보드 쓰기는 실패하면 false를 돌려주고(알림은 자기가 띄운다), 체험판 쓰기는 값을 돌려주지 않는다.
  const results = await Promise.all(
    eligible.map(async (e) => {
      if (kind === 'unattend' && e.attending && (await actions.setAttending(e.id, true)) === false) return false;
      return (
        (await actions.updatePlayer(e.id, { status: e.status, pinned: e.pinned, waitingSince: e.waitingSince })) !==
        false
      );
    }),
  );
  const okEntries = eligible.filter((_, i) => results[i]);
  const ready = okEntries.filter((e) => e.ready).map((e) => e.id);
  if (ready.length > 0) actions.setReadyMany(ready, true);
  return {
    restored: okEntries.length,
    skipped: entries.length - eligible.length,
    failed: eligible.length - okEntries.length,
  };
}

/** 되돌리기 결과 토스트 문구. 실패(failed)는 각 쓰기가 이미 알렸으므로 따로 말하지 않는다. */
export function undoMessage({ restored, skipped }: UndoResult): { ok: boolean; text: string } | null {
  if (restored > 0)
    return {
      ok: true,
      text: skipped > 0 ? `${restored}명을 되돌렸어요 (${skipped}명은 이미 바뀌어 그대로 뒀어요)` : '되돌렸어요',
    };
  if (skipped > 0) return { ok: false, text: '이미 상태가 바뀌어서 되돌리지 않았어요' };
  return null;
}
