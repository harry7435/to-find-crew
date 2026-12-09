'use client';

import { useEffect, useState } from 'react';
import { Calendar, ChevronRight, MapPin } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { recordApiFailure, reportError } from '@/lib/monitoring';
import { supabase } from '@/lib/supabase';
import { getFavoriteSessionIds } from '@/utils/guestFavorites';

interface HomeSession {
  id: string;
  name: string;
  venue_name: string;
  session_date: string;
  status: string;
}

const MAX_ITEMS = 3;

// 완료되지 않은 모임만 최근 날짜순으로 최대 3개. 운영진이 '완료'로 바꾸지 않은 지난 모임이 많아서,
// 오름차순으로 두면 오래된 모임이 맨 위를 차지한다.
function pickActive(sessions: HomeSession[]): HomeSession[] {
  return sessions
    .filter((s) => s.status !== 'completed')
    .sort((a, b) => new Date(b.session_date).getTime() - new Date(a.session_date).getTime())
    .slice(0, MAX_ITEMS);
}

// 폭을 아끼려고 올해 모임은 연도를 뺀다. 지난해 모임까지 빼면 앞으로 열릴 모임처럼 보인다.
function formatDate(dateString: string) {
  const date = new Date(dateString);
  return date.toLocaleString('ko-KR', {
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'open') return <Badge className="bg-green-100 text-green-800">모집중</Badge>;
  if (status === 'in_progress') return <Badge className="bg-blue-100 text-blue-800">진행중</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

// 기존의 얇은 "내 모임" 입구. 로그인했지만 진행 중인 모임이 없을 때도 입구가 사라지지 않게 쓴다.
function ThinEntry() {
  return (
    <Link
      href="/badminton/my-sessions"
      className="group flex items-center gap-3 rounded-xl border border-gray-200 bg-white/70 px-4 py-3 outline-none transition-colors hover:bg-white focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className="text-xl">
        📋
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-foreground">내 모임</span>
        <span className="text-xs text-muted-foreground">만든 모임과 참여 중인 모임</span>
      </span>
      <ChevronRight className="ml-auto h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

// 홈 상단의 "이어서 들어가기" 목록. 로그인 사용자는 my-sessions, 게스트는 이 기기의 즐겨찾기를 보여준다.
// auth/데이터 로딩 중에는 null을 돌려줘서, 로그아웃 방문자에게 잠깐 보였다 사라지는 깜빡임을 막는다.
export default function MySessionsEntry() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const [sessions, setSessions] = useState<HomeSession[] | null>(null);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    setSessions(null);

    const loadMine = async () => {
      try {
        const response = await fetch('/api/badminton/sessions/my-sessions').catch((error) => {
          recordApiFailure('GET', '/api/badminton/sessions/my-sessions', 'network');
          throw error;
        });
        if (!response.ok) {
          recordApiFailure('GET', '/api/badminton/sessions/my-sessions', response.status);
          throw new Error(`my-sessions ${response.status}`);
        }
        const result = await response.json();
        if (!cancelled) setSessions(pickActive((result.sessions ?? []) as HomeSession[]));
      } catch (error) {
        console.error('Home my sessions fetch error:', error);
        if (!cancelled) setSessions([]);
      }
    };

    const loadFavorites = async () => {
      const ids = getFavoriteSessionIds();
      if (ids.length === 0) {
        setSessions([]);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('badminton_sessions')
          .select('id, name, venue_name, session_date, status')
          .in('id', ids)
          .neq('status', 'completed');
        if (error) throw error;
        if (!cancelled) setSessions(pickActive((data ?? []) as HomeSession[]));
      } catch (error) {
        console.error('Home favorites fetch error:', error);
        reportError('홈 즐겨찾기 모임 조회에 실패했습니다', error);
        if (!cancelled) setSessions([]);
      }
    };

    if (userId) loadMine();
    else loadFavorites();

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  if (authLoading || sessions === null) return null;

  if (sessions.length === 0) {
    // 로그인 사용자는 진행 중인 모임이 없거나 조회에 실패해도 입구를 유지한다. 게스트는 아무것도 그리지 않는다.
    return userId ? <ThinEntry /> : null;
  }

  return (
    <section
      aria-label={userId ? '내 모임' : '즐겨찾기한 모임'}
      className="rounded-xl border border-gray-200 bg-white/70 px-4 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{userId ? '내 모임' : '즐겨찾기한 모임'}</h2>
        <Link
          href={userId ? '/badminton/my-sessions' : '/badminton/favorites'}
          className="flex items-center text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          전체 보기
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      <ul className="flex flex-col gap-2">
        {sessions.map((s) => (
          <li key={s.id}>
            <Link
              href={`/badminton/${s.id}`}
              className="group flex items-center gap-2 rounded-lg border border-gray-100 bg-white px-3 py-2 outline-none transition-colors hover:bg-gray-50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{s.name}</span>
                  <span className="shrink-0">
                    <StatusBadge status={s.status} />
                  </span>
                </span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{s.venue_name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {formatDate(s.session_date)}
                  </span>
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
