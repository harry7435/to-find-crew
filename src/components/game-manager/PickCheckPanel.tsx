'use client';

import { Check, AlertTriangle } from 'lucide-react';
import { Player } from '@/hooks/useGameManager';
import type { PairHistory } from '@/utils/pairHistory';
import { formatElapsed } from '@/utils/formatElapsed';
import { validWaitingMs } from '@/utils/smartTeamPicker';

interface PickCheckPanelProps {
  /** 고른 4명 */
  selectedPlayers: Player[];
  /** 지금 고를 수 있는 전체 후보(고른 선수 포함) */
  candidates: Player[];
  history: PairHistory;
  now: number;
}

/** 4명을 골랐을 때 "같이 친 적 있나 / 오래 기다린 순서대로 골랐나"를 한눈에 보여주는 확인 패널. */
export default function PickCheckPanel({ selectedPlayers: picked, candidates, history, now }: PickCheckPanelProps) {
  // 선택 목록은 고른 순간의 객체라 상태·대기 시각이 낡을 수 있다(고른 뒤 게임이 끝난 경우 등). 최신 후보 객체로 바꿔 판정한다.
  const selectedPlayers = picked.map((p) => candidates.find((c) => c.id === p.id) ?? p);
  const pairs: { a: Player; b: Player; together: number; partner: number; opponent: number; last: boolean }[] = [];
  for (let i = 0; i < selectedPlayers.length; i++) {
    for (let j = i + 1; j < selectedPlayers.length; j++) {
      const a = selectedPlayers[i];
      const b = selectedPlayers[j];
      pairs.push({
        a,
        b,
        together: history.together(a.id, b.id),
        partner: history.partner(a.id, b.id),
        opponent: history.opponent(a.id, b.id),
        last: history.lastTogether(a.id, b.id),
      });
    }
  }
  pairs.sort((x, y) => Number(y.last) - Number(x.last) || y.together - x.together);

  // 고른 쉬는 선수 중 가장 늦게 기다리기 시작한 시각. 없으면(전원 게임중 등) 대기 정보가 있는 후보 모두가 더 오래 기다린 셈이다.
  const selectedIds = new Set(selectedPlayers.map((p) => p.id));
  let threshold = Number.POSITIVE_INFINITY;
  const selectedWaits = selectedPlayers
    .filter((p) => p.status === 'active')
    .map((p) => validWaitingMs(p.waitingSince, now))
    .filter((t): t is number => t !== null);
  if (selectedWaits.length > 0) threshold = Math.max(...selectedWaits);
  const longer = candidates
    .filter((p) => !selectedIds.has(p.id) && p.status === 'active')
    .map((p) => ({ p, t: validWaitingMs(p.waitingSince, now) }))
    .filter((x): x is { p: Player; t: number } => x.t !== null && x.t < threshold)
    .sort((x, y) => x.t - y.t);

  return (
    <div
      role="region"
      aria-label="뽑기 확인"
      className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3"
    >
      <ul className="flex flex-col gap-1">
        {pairs.map(({ a, b, together, partner, opponent, last }) => (
          <li
            key={`${a.id}-${b.id}`}
            className={`flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm ${
              last ? 'bg-red-50 text-red-700' : 'text-gray-800'
            }`}
          >
            <span className="min-w-0 flex-1 truncate font-medium">
              {a.name}–{b.name}
            </span>
            {last && (
              <span className="flex shrink-0 items-center gap-0.5 text-xs font-medium">
                <AlertTriangle className="h-3 w-3" aria-hidden />
                직전 게임 같이
              </span>
            )}
            <span className="shrink-0">{together === 0 ? '처음' : `같은 게임 ${together}번`}</span>
            {together > 0 && (
              <span className="shrink-0 text-xs text-gray-500">
                짝 {partner} · 상대 {opponent}
              </span>
            )}
          </li>
        ))}
      </ul>
      {longer.length > 0 ? (
        <p className="flex items-start gap-1 text-sm text-amber-700">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            더 오래 기다린 선수가 있어요:{' '}
            {longer
              .slice(0, 3)
              .map((x) => `${x.p.name} ${formatElapsed(x.p.waitingSince, now)}`)
              .join(', ')}
            {longer.length > 3 ? ` 외 ${longer.length - 3}명` : ''}
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-1 text-sm text-green-700">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
          오래 기다린 순서대로 골랐어요
        </p>
      )}
    </div>
  );
}
