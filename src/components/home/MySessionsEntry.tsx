'use client';

import { useEffect, useState } from 'react';
import { Calendar, ChevronRight, MapPin } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/api-fetch';
import { recordApiFailure, reportError } from '@/lib/monitoring';
import { supabase } from '@/lib/supabase';
import { getFavoriteSessionIds } from '@/utils/guestFavorites';
import { sortByRecentView } from '@/utils/sessionViews';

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

function SessionList({ title, href, sessions }: { title: string; href: string; sessions: HomeSession[] }) {
  return (
    <section aria-label={title} className="rounded-xl border border-gray-200 bg-white/70 px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <Link
          href={href}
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

// 조회가 끝나기 전 자리 표시. 로그인 사용자는 '내 모임' 입구가 반드시 생기고, 게스트도 이 기기에 본 모임이 있으면
// 목록이 생길 가능성이 높다. 그런데 결과가 올 때까지 빈칸으로 두면 "내 모임이 없다"로 읽히고 지나쳐 버린다.
// 실제 목록과 헷갈리지 않게 region이 아닌 status로 두고, 제목만 미리 보여준다.
function LoadingList({ title }: { title: string }) {
  return (
    <div role="status" aria-busy="true" className="rounded-xl border border-gray-200 bg-white/70 px-4 py-3">
      <div className="mb-2 text-sm font-semibold text-foreground">{title}</div>
      <span className="sr-only">불러오는 중</span>
      <div aria-hidden="true" className="flex flex-col gap-2">
        <Skeleton className="h-[52px] rounded-lg" />
        <Skeleton className="h-[52px] rounded-lg" />
      </div>
    </div>
  );
}

async function loadMine(): Promise<HomeSession[]> {
  try {
    const response = await apiFetch('/api/badminton/sessions/my-sessions').catch((error) => {
      recordApiFailure('GET', '/api/badminton/sessions/my-sessions', 'network');
      throw error;
    });
    if (!response.ok) {
      recordApiFailure('GET', '/api/badminton/sessions/my-sessions', response.status);
      throw new Error(`my-sessions ${response.status}`);
    }
    const result = await response.json();
    return ((result.sessions ?? []) as HomeSession[]).filter((s) => s.status !== 'completed');
  } catch (error) {
    console.error('Home my sessions fetch error:', error);
    return [];
  }
}

async function loadFavorites(): Promise<HomeSession[]> {
  const ids = getFavoriteSessionIds();
  if (ids.length === 0) return [];
  try {
    const { data, error } = await supabase
      .from('badminton_sessions')
      .select('id, name, venue_name, session_date, status')
      .in('id', ids)
      .neq('status', 'completed');
    if (error) throw error;
    return (data ?? []) as HomeSession[];
  } catch (error) {
    console.error('Home favorites fetch error:', error);
    reportError('홈 최근 본 모임 조회에 실패했습니다', error);
    return [];
  }
}

// 홈의 "이어서 들어가기" 목록. '내 모임'은 계정 기준(만든·운영하는·로그인해서 참가한 모임), '최근 본 모임'은
// 이 기기 기준(게스트로 참가했거나 관전한 모임, localStorage)이다. 로그인 사용자는 둘 다, 게스트는 최근 본 모임만
// 보여준다. 게스트 참가·관전한 모임은 my-sessions에 없어서, 로그인했다고 최근 본 모임을 숨기면 그 모임으로
// 돌아갈 길이 홈에서 사라진다. 내 모임과 겹치는 모임은 최근 본 모임 쪽에서 뺀다.
// auth 확인 중(localStorage만 읽어 금방 끝남)에는 null을 돌려줘서, 로그아웃 방문자에게 잠깐 보였다 사라지는
// 깜빡임을 막는다. 그 뒤 데이터 조회 중에는 무언가 뜰 게 확실할 때만 스켈레톤을 보여준다.
// 두 목록이 다 준비된 뒤 한 번에 그려서, 최근 본 모임이 늦게 붙으며 아래 버튼이 밀리지 않게 한다.
export default function MySessionsEntry() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const [data, setData] = useState<{ mine: HomeSession[]; favorites: HomeSession[] } | null>(null);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    setData(null);

    Promise.all([userId ? loadMine() : Promise.resolve([]), loadFavorites()]).then(([mine, favorites]) => {
      if (!cancelled) setData({ mine, favorites });
    });

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  if (authLoading) return null;
  if (data === null) {
    if (userId) return <LoadingList title="내 모임" />;
    if (getFavoriteSessionIds().length > 0) return <LoadingList title="최근 본 모임" />;
    return null;
  }

  const mineIds = new Set(data.mine.map((s) => s.id));
  // 내 모임은 이 기기에서 최근 연 모임이 먼저 온다. 본 적 없는 모임은 날짜순으로 그 뒤에 둔다.
  const mine = sortByRecentView(data.mine.filter((s) => s.status !== 'completed')).slice(0, MAX_ITEMS);
  const favorites = pickActive(data.favorites.filter((s) => !mineIds.has(s.id)));

  // 로그인 사용자는 진행 중인 모임이 없거나 조회에 실패해도 '내 모임' 입구를 유지한다.
  const mineBlock = userId ? (
    mine.length > 0 ? (
      <SessionList title="내 모임" href="/badminton/my-sessions" sessions={mine} />
    ) : (
      <ThinEntry />
    )
  ) : null;
  const favoritesBlock =
    favorites.length > 0 ? <SessionList title="최근 본 모임" href="/badminton/favorites" sessions={favorites} /> : null;

  if (!mineBlock && !favoritesBlock) return null;

  return (
    <div className="flex flex-col gap-3">
      {mineBlock}
      {favoritesBlock}
    </div>
  );
}
