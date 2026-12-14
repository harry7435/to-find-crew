'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { createRealtimeStatusReporter, recordApiFailure, reportError } from '@/lib/monitoring';

export interface LinkRequestItem {
  id: string;
  /** 요청한 로그인 참가자의 표시 이름(세션 override가 있으면 그 이름). */
  requesterName: string;
  guestName: string;
  guestGender: string;
  guestSkillLevel: number;
}

interface RawRequest {
  id: string;
  session_participant_id: string;
  created_at: string;
  session_participant: { user: { name: string } | null } | null;
  guest: { name: string; gender: string; skill_level: number } | null;
}

/**
 * 운영진이 보는 "등록 명단 연결 요청" 목록과 승인/거절.
 * useBoardRealtime과 일부러 따로 둔다: 쓰기(API 라우트)가 있는 훅에 읽기 전용 훅과 공유되는 경로를 만들지 않는다.
 * 합치기가 끝나면 게스트 삭제·override·상태·게임 변경이 보드의 기존 Realtime 구독으로 반영되므로 여기서 보드를 다시 받지 않는다.
 */
export function useLinkRequests(sessionId: string) {
  const [requests, setRequests] = useState<LinkRequestItem[]>([]);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    // users는 컬럼 단위 SELECT 권한이라 name만 고른다(docs/gotchas/users-table-column-grants.md).
    const [requestsResult, overridesResult] = await Promise.all([
      supabase
        .from('participant_link_requests')
        .select(
          'id, session_participant_id, created_at, session_participant:session_participants(user:users(name)), guest:guest_participants(name, gender, skill_level)',
        )
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true }),
      supabase.from('session_participant_overrides').select('session_participant_id, name').eq('session_id', sessionId),
    ]);
    if (requestsResult.error || overridesResult.error) {
      reportError('연결 요청 목록 조회에 실패했습니다', requestsResult.error ?? overridesResult.error, { sessionId });
      return;
    }
    // 더 늦게 시작한 조회가 있으면 이 결과는 버린다(응답 순서가 뒤바뀌어도 최신 상태 유지).
    if (seq !== loadSeq.current) return;

    const overrideNames = new Map<string, string>();
    for (const row of overridesResult.data ?? []) {
      if (row.name) overrideNames.set(row.session_participant_id, row.name);
    }
    const rows = (requestsResult.data ?? []) as unknown as RawRequest[];
    setRequests(
      rows
        .filter((r) => r.guest)
        .map((r) => ({
          id: r.id,
          requesterName:
            overrideNames.get(r.session_participant_id) ?? r.session_participant?.user?.name ?? '이름 없음',
          guestName: r.guest!.name,
          guestGender: r.guest!.gender,
          guestSkillLevel: r.guest!.skill_level,
        })),
    );
  }, [sessionId]);

  useEffect(() => {
    load();
    const reporter = createRealtimeStatusReporter('useLinkRequests', { sessionId });
    const channel = supabase
      .channel(`link-requests-${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'participant_link_requests', filter: `session_id=eq.${sessionId}` },
        () => load(),
      )
      .subscribe((status, err) => {
        reporter.onStatus(status, err);
        // 재연결 때 끊긴 동안의 변경을 놓치지 않도록 다시 받는다.
        if (status === 'SUBSCRIBED') load();
      });
    return () => {
      reporter.dispose();
      supabase.removeChannel(channel);
    };
  }, [sessionId, load]);

  const call = useCallback(
    async (requestId: string, method: 'POST' | 'DELETE', suffix: string, failMessage: string): Promise<boolean> => {
      const path = `/api/badminton/sessions/link-requests/${requestId}${suffix}`;
      setBusyIds((prev) => new Set(prev).add(requestId));
      try {
        const response = await fetch(path, { method }).catch((error) => {
          recordApiFailure(method, path, 'network');
          throw error;
        });
        if (!response.ok) {
          recordApiFailure(method, path, response.status);
          const body = await response.json().catch(() => null);
          const serverMessage = response.status === 409 ? '이미 처리되었거나 합칠 수 없는 요청입니다' : null;
          toast.error(failMessage, { description: serverMessage ?? body?.error ?? '잠시 후 다시 시도해 주세요' });
          return false;
        }
        return true;
      } catch {
        toast.error(failMessage, { description: '네트워크 상태를 확인해 주세요' });
        return false;
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(requestId);
          return next;
        });
        load();
      }
    },
    [load],
  );

  const approve = useCallback(
    async (requestId: string) => {
      const ok = await call(requestId, 'POST', '/approve', '합치지 못했습니다');
      if (ok) toast.success('등록 명단과 합쳤어요');
      return ok;
    },
    [call],
  );

  const reject = useCallback(
    async (requestId: string) => {
      const ok = await call(requestId, 'DELETE', '', '거절하지 못했습니다');
      if (ok) toast.success('요청을 거절했어요');
      return ok;
    },
    [call],
  );

  return { requests, busyIds, approve, reject };
}
