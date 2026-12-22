'use client';

import { MOBILE_TAB_BAR_PADDING } from '@/components/layout/MobileTabBar';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import OrganizerBoard from '@/components/badminton/OrganizerBoard';
import SpectatorBoard from '@/components/badminton/SpectatorBoard';
import UserInfoModal from '@/components/badminton/UserInfoModal';
import { BadmintonSession } from '@/types/badminton';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/api-fetch';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  ArrowLeft,
  Calendar,
  Eye,
  History,
  LogOut,
  MapPin,
  Copy,
  Share2,
  UserPlus,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { createRealtimeStatusReporter, recordApiFailure, reportError } from '@/lib/monitoring';
import { QRCodeSVG } from 'qrcode.react';
import { addFavoriteSessionId } from '@/utils/guestFavorites';
import { recordSessionView } from '@/utils/sessionViews';

export default function SessionDetailPage() {
  const params = useParams();
  const sessionId = params.id as string;
  const { user, loading: authLoading, emailOnboarding } = useAuth();
  const router = useRouter();
  const confirm = useConfirm();

  const [session, setSession] = useState<BadmintonSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showUserInfoModal, setShowUserInfoModal] = useState(false);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [showQRCode, setShowQRCode] = useState(false);
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);
  // 모바일 전용: 헤더 한 줄의 ⋯ 메뉴 시트
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  // 운영진이 참가자에게 보이는 현황판을 그대로 확인하는 보기 전용 모드. 새로고침하면 게임 관리로 돌아온다.
  const [isViewOnly, setIsViewOnly] = useState(false);

  const fetchSession = useCallback(async () => {
    try {
      const response = await fetch(`/api/badminton/sessions/${sessionId}`).catch((error) => {
        recordApiFailure('GET', `/api/badminton/sessions/${sessionId}`, 'network');
        throw error;
      });
      if (!response.ok) recordApiFailure('GET', `/api/badminton/sessions/${sessionId}`, response.status);
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to fetch session');
      }

      setSession(result.session);
    } catch (error) {
      console.error('Session fetch error:', error);
      setError(error instanceof Error ? error.message : '번개 모임을 불러올 수 없습니다');
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  // 프로필 확인 및 모달 표시 로직 (로그인한 사용자만)
  const checkUserProfile = useCallback(async () => {
    if (!user) return;

    try {
      const { data: profile, error } = await supabase
        .from('users')
        .select('gender, skill_level')
        .eq('id', user.id)
        .single();
      // 프로필 행이 없는 경우(PGRST116)는 모달로 안내하는 정상 흐름이라 보고하지 않는다.
      if (error && error.code !== 'PGRST116') {
        reportError('프로필 확인에 실패했습니다', error, { userId: user.id });
      }

      // 프로필 정보가 없거나 불완전하면 모달 표시
      if (!profile || !profile.gender || !profile.skill_level) {
        setShowUserInfoModal(true);
      }
    } catch (error) {
      console.error('Failed to check user profile:', error);
      reportError('프로필 확인에 실패했습니다', error, { userId: user.id });
      // 프로필 확인 실패 시에도 모달 표시
      setShowUserInfoModal(true);
    }
  }, [user]);

  useEffect(() => {
    fetchSession();
    checkUserProfile();
  }, [fetchSession, checkUserProfile]);

  // 역할과 관계없이 이 기기에서 연 시각을 남겨, 홈·내 모임 목록을 최근 본 순으로 정렬한다.
  const loadedSessionId = session?.id;
  useEffect(() => {
    if (loadedSessionId) recordSessionView(loadedSessionId);
  }, [loadedSessionId]);

  // 관전자(로그아웃 방문자, 또는 운영진·참가자가 아닌 로그인 사용자)로 현황판을 보면 이 기기의 '최근 본 모임'에
  // 자동 추가해 홈에서 바로 돌아올 수 있게 한다. 운영진·참가자는 홈의 '내 모임'에 이미 나오므로 넣지 않는다.
  // authLoading이 끝나기 전에는 user가 null이라 역할 판단이 틀릴 수 있어 반드시 기다린다. (제거는 최근 본 모임 페이지에서)
  const viewerId = user?.id;
  useEffect(() => {
    if (authLoading || !session || session.status === 'completed') return;
    if (viewerId) {
      const isMine =
        session.creator_id === viewerId ||
        (session.session_organizers ?? []).some((o) => o.user_id === viewerId) ||
        (session.session_participants ?? []).some((p) => p.user_id === viewerId);
      if (isMine) return;
    }
    addFavoriteSessionId(session.id);
  }, [authLoading, viewerId, session]);

  // 참가자 목록 실시간 반영 (다른 브라우저에서 참가/게스트 등록/퇴장 시 자동 새로고침)
  useEffect(() => {
    const reporter = createRealtimeStatusReporter('badminton-session-page', { sessionId });
    const channel = supabase
      .channel(`session-participants-${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'guest_participants', filter: `session_id=eq.${sessionId}` },
        () => fetchSession(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'session_participants', filter: `session_id=eq.${sessionId}` },
        () => fetchSession(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'session_organizers', filter: `session_id=eq.${sessionId}` },
        () => fetchSession(),
      )
      .subscribe((status, err) => {
        reporter.onStatus(status, err);
      });

    // 모바일(특히 PWA)은 백그라운드로 가면 소켓이 멈추거나 끊기고, 그동안의 이벤트는 다시 오지 않는다.
    // 재구독이 감지되지 않는 경우에도 최신 상태가 보이도록 화면 복귀·네트워크 복구 시 직접 다시 받는다.
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible') fetchSession();
    };
    document.addEventListener('visibilitychange', refreshOnReturn);
    window.addEventListener('online', refreshOnReturn);

    return () => {
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.removeEventListener('online', refreshOnReturn);
      reporter.dispose();
      supabase.removeChannel(channel);
    };
  }, [sessionId, fetchSession]);

  // 사용자 정보 업데이트 함수
  const handleUserInfoSubmit = async (data: { gender: string; age_group: string; skill_level: string }) => {
    setIsUpdatingProfile(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        throw new Error('User not authenticated');
      }

      // 실력 급수를 숫자로 변환
      const skillLevelMap: { [key: string]: number } = {
        S: 5,
        A: 4,
        B: 3,
        C: 2,
        D: 1,
        E: 0,
      };

      const { error } = await supabase
        .from('users')
        .update({
          gender: data.gender,
          skill_level: skillLevelMap[data.skill_level],
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (error) {
        throw error;
      }

      toast.success('프로필이 업데이트되었습니다!');
      setShowUserInfoModal(false);
    } catch (error) {
      console.error('Profile update error:', error);
      reportError('프로필 업데이트에 실패했습니다', error, { userId: user?.id });
      toast.error('프로필 업데이트에 실패했습니다', {
        description: error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다',
      });
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handleLeaveSession = async () => {
    if (
      !(await confirm({
        title: '이 모임 참가를 취소하시겠습니까?',
        confirmText: '참가 취소',
        cancelText: '닫기',
      }))
    )
      return;

    setIsLeaving(true);
    try {
      const response = await apiFetch('/api/badminton/sessions/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId }),
      }).catch((error) => {
        recordApiFailure('POST', '/api/badminton/sessions/leave', 'network');
        throw error;
      });
      if (!response.ok) recordApiFailure('POST', '/api/badminton/sessions/leave', response.status);
      const result = await response.json();

      if (!response.ok) {
        toast.error(
          result.code === 'IN_GAME'
            ? '게임 중이거나 대기열에 있을 때는 참가를 취소할 수 없습니다'
            : '참가 취소에 실패했습니다',
        );
        return;
      }

      toast.success('참가를 취소했습니다');
      router.push('/badminton/my-sessions');
    } catch (error) {
      console.error('Leave session error:', error);
      toast.error('참가 취소에 실패했습니다');
    } finally {
      setIsLeaving(false);
    }
  };

  const copyAccessCode = () => {
    if (session?.access_code) {
      navigator.clipboard.writeText(session.access_code);
      toast.success('접근 코드가 복사되었습니다!');
    }
  };

  const copyInviteLink = () => {
    if (session?.access_code) {
      const inviteUrl = `${window.location.origin}/badminton/invite/${session.access_code}`;
      navigator.clipboard.writeText(inviteUrl);
      toast.success('초대 링크가 복사되었습니다!');
    }
  };

  // 공유는 현황판(관전) 링크만 보낸다. 참가 초대는 QR 코드 · 초대 링크로 따로 한다.
  const shareSession = async () => {
    if (!session) return;
    const url = `${window.location.origin}/badminton/${session.id}`;

    if (navigator.share) {
      try {
        await navigator.share({ url });
      } catch (error) {
        // 사용자가 취소한 경우 무시
        if (error instanceof Error && error.name !== 'AbortError') {
          copyShareLink(url);
        }
      }
    } else {
      copyShareLink(url);
    }
  };

  const copyShareLink = (url: string) => {
    navigator.clipboard.writeText(url);
    toast.success('현황판 링크가 복사되었습니다!');
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'open':
        return <Badge className="bg-green-100 text-green-800">모집중</Badge>;
      case 'in_progress':
        return <Badge className="bg-blue-100 text-blue-800">진행중</Badge>;
      case 'completed':
        return <Badge className="bg-gray-100 text-gray-800">완료</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (isLoading || authLoading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto"></div>
          <p className="mt-2 text-gray-600">번개 모임 정보를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center">
          <p className="text-red-600 mb-4">{error || '번개 모임을 찾을 수 없습니다'}</p>
          <Link href="/badminton/join">
            <Button>다시 시도하기</Button>
          </Link>
        </div>
      </div>
    );
  }

  const sessionDateTime = new Date(session.session_date).toLocaleString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const isCreator = user?.id === session.creator_id;
  const isOrganizer = isCreator || (!!user && (session.session_organizers ?? []).some((o) => o.user_id === user.id));
  // 모임장은 나갈 수 없고(모임 삭제는 모임 설정에서), 게스트는 본인 확인 수단이 없어 운영진이 빼준다.
  const canLeave =
    !!user &&
    !isCreator &&
    session.status !== 'completed' &&
    (session.session_participants ?? []).some((p) => p.user_id === user.id);
  const showOrganizerBoard = isOrganizer && !isViewOnly;
  const showSpectatorBoard = session.status !== 'completed' && !showOrganizerBoard;
  // 알림 받기에서 로그인 참가자 본인 이름을 고정하는 데 쓴다. 이 시점에는 위의 authLoading 가드를 지났으므로
  // user 가 확정돼 있다 (CLAUDE.md의 useAuth() loading race).
  const myParticipantId = (user && session.session_participants?.find((p) => p.user_id === user.id)?.id) ?? null;

  return (
    <>
      {/* 보드가 렌더될 때만 하단 탭 바 여백을 둔다 (종료된 모임엔 바가 없다). 보드 뒤에 오는 내용까지 가리지 않도록 바깥 래퍼에 둔다. */}
      {/* 높이 고정은 화면이 충분히 높을 때만(board-fit, globals.css). 낮은 화면·확대 시엔 페이지 전체가 스크롤된다. */}
      {/* 모바일 운영 보드는 목록이 화면 가장자리까지 닿도록 좌우·상하 여백과 간격을 걷는다(md 이상은 그대로). 관전 보드는 건드리지 않는다. */}
      <div
        className={`flex flex-col gap-3 px-4 sm:px-6 lg:px-8 py-4 board-fit:h-[calc(100vh-4rem)] board-fit:overflow-hidden ${showOrganizerBoard ? 'max-md:gap-0 max-md:px-0 max-md:py-0' : ''} ${session.status !== 'completed' ? MOBILE_TAB_BAR_PADDING : ''}`}
      >
        {/* 모바일 헤더: 한 줄(← 모임명 상태 ⋯). 나머지 기능은 ⋯ 시트로 모았다. */}
        {(isOrganizer || canLeave) && (
          <div
            className={`shrink-0 flex h-[52px] items-center gap-2 border-b bg-white pl-2 pr-1 md:hidden ${
              showOrganizerBoard ? '' : 'rounded-lg border'
            }`}
          >
            {isOrganizer && (
              <button
                type="button"
                aria-label="내 모임으로"
                onClick={() => router.push('/badminton/my-sessions')}
                className="flex h-11 w-11 shrink-0 items-center justify-center"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <span className={`min-w-0 truncate text-base font-bold text-gray-900 ${isOrganizer ? '' : 'pl-2'}`}>
              {session.name}
            </span>
            <span className="shrink-0">{getStatusBadge(session.status)}</span>
            <span className="flex-1" />
            <button
              type="button"
              aria-label="모임 메뉴"
              onClick={() => setIsMenuOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </div>
        )}
        {!isOrganizer && !canLeave && (
          <div className="shrink-0 flex h-[52px] items-center gap-2 rounded-lg border bg-white px-3 md:hidden">
            <span className="min-w-0 truncate text-base font-bold text-gray-900">{session.name}</span>
            <span className="shrink-0">{getStatusBadge(session.status)}</span>
          </div>
        )}

        {/* 헤더 + 번개 모임 정보 요약 (한 줄로 축소) */}
        <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-white px-3 py-2 max-md:hidden">
          {/* 관전자는 보통 링크·QR로 바로 들어와서 돌아갈 곳이 없으니 버튼을 두지 않는다.
              운영진도 브라우저 기록(router.back)은 편집 화면·로그인 등 어디로 갈지 몰라 내 모임으로 고정한다. */}
          {isOrganizer && (
            <Button variant="ghost" size="sm" onClick={() => router.push('/badminton/my-sessions')}>
              <ArrowLeft className="h-4 w-4 mr-1.5" />내 모임
            </Button>
          )}

          <span className="text-base font-semibold text-gray-900">{session.name}</span>
          {getStatusBadge(session.status)}

          <span className="hidden sm:flex items-center gap-1 text-xs text-gray-600">
            <MapPin className="h-3.5 w-3.5 text-gray-500" />
            {session.venue_name}
          </span>
          <span className="hidden sm:flex items-center gap-1 text-xs text-gray-600">
            <Calendar className="h-3.5 w-3.5 text-gray-500" />
            {sessionDateTime}
          </span>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* 초대(코드·QR·공유)는 운영진 몫이다. 관전자 화면에는 보는 기능만 둔다. */}
            {isOrganizer && (
              <>
                <Link href={`/badminton/edit/${session.id}`}>
                  <Button variant="outline" size="sm" className="cursor-pointer text-xs">
                    <Settings className="h-3.5 w-3.5 mr-1" />
                    모임 설정
                  </Button>
                </Link>
                <Button variant="outline" size="sm" onClick={() => setShowQRCode(true)} className="text-xs">
                  <UserPlus className="h-3.5 w-3.5 mr-1" />
                  초대·공유
                </Button>
              </>
            )}
            {canLeave && isOrganizer && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" aria-label="더보기" className="px-2">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={handleLeaveSession}
                    disabled={isLeaving}
                    className="text-red-600 focus:text-red-700"
                  >
                    <LogOut className="h-3.5 w-3.5 mr-1" />
                    참가 취소
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canLeave && !isOrganizer && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleLeaveSession}
                disabled={isLeaving}
                className="text-xs text-red-600 hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5 mr-1" />
                참가 취소
              </Button>
            )}
          </div>
        </div>

        {/* 게임 관리 제목 줄. 현황판은 공간을 아끼려고 제목 · 알림 · 게임 기록을 보드 안 한 줄에 함께 그린다. */}
        {!showSpectatorBoard && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-y-1 max-md:hidden">
            <h2 className="text-lg font-semibold">{showOrganizerBoard ? '게임 관리' : '실시간 현황판'}</h2>
            {showOrganizerBoard && session.status !== 'completed' && (
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => setIsViewOnly(true)}>
                  <Eye className="h-4 w-4 mr-1" />
                  현황판 보기
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setIsMoreSheetOpen(true)}>
                  <History className="h-4 w-4 mr-1" />
                  게임 기록 · 초기화
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="md:flex-1 md:min-h-0 md:overflow-hidden">
          {session.status === 'completed' ? (
            <p className="text-sm text-gray-500">
              종료된 모임입니다. {isOrganizer ? '게임 관리' : '현황판'} 기능은 사용할 수 없습니다.
            </p>
          ) : showOrganizerBoard ? (
            <OrganizerBoard
              sessionId={session.id}
              isMoreSheetOpen={isMoreSheetOpen}
              onMoreSheetOpenChange={setIsMoreSheetOpen}
            />
          ) : (
            <SpectatorBoard
              sessionId={session.id}
              myParticipantId={myParticipantId}
              headerExtra={
                isOrganizer && (
                  <Button size="sm" variant="ghost" onClick={() => setIsViewOnly(false)}>
                    <Settings className="h-4 w-4 mr-1" />
                    게임 관리로 돌아가기
                  </Button>
                )
              }
            />
          )}
        </div>
      </div>

      {/* 모바일 ⋯ 메뉴 시트 */}
      <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
        <SheetContent side="bottom" className="gap-1 rounded-t-2xl pb-4 md:hidden">
          <SheetHeader className="pb-1">
            <SheetTitle className="text-lg font-bold">{session.name}</SheetTitle>
            <SheetDescription>{[session.venue_name, sessionDateTime].filter(Boolean).join(' · ')}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col">
            {isOrganizer && (
              <button
                type="button"
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowQRCode(true);
                }}
                className="flex min-h-14 items-center gap-3 px-5 text-left active:bg-gray-100"
              >
                <UserPlus className="h-5 w-5 text-gray-600" />
                <span className="flex flex-col">
                  <b className="text-[15px] font-semibold">초대·공유</b>
                  <span className="text-xs text-gray-500">QR · 참가 코드 · 현황판 링크</span>
                </span>
              </button>
            )}
            {showOrganizerBoard && session.status !== 'completed' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsViewOnly(true);
                  }}
                  className="flex min-h-14 items-center gap-3 px-5 text-left active:bg-gray-100"
                >
                  <Eye className="h-5 w-5 text-gray-600" />
                  <span className="flex flex-col">
                    <b className="text-[15px] font-semibold">현황판 보기</b>
                    <span className="text-xs text-gray-500">참가자 화면으로 보기</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsMoreSheetOpen(true);
                  }}
                  className="flex min-h-14 items-center gap-3 px-5 text-left active:bg-gray-100"
                >
                  <History className="h-5 w-5 text-gray-600" />
                  <span className="flex flex-col">
                    <b className="text-[15px] font-semibold">게임 기록</b>
                    <span className="text-xs text-gray-500">기록 · 초기화 · 모임 마무리</span>
                  </span>
                </button>
              </>
            )}
            {isOrganizer && (
              <Link
                href={`/badminton/edit/${session.id}`}
                onClick={() => setIsMenuOpen(false)}
                className="flex min-h-14 items-center gap-3 px-5 text-left active:bg-gray-100"
              >
                <Settings className="h-5 w-5 text-gray-600" />
                <span className="flex flex-col">
                  <b className="text-[15px] font-semibold">모임 설정</b>
                  <span className="text-xs text-gray-500">이름 · 장소 · 시간 · 코트 수</span>
                </span>
              </Link>
            )}
            {canLeave && (
              <>
                <div className="mx-5 my-2 h-px bg-gray-100" />
                <button
                  type="button"
                  disabled={isLeaving}
                  onClick={() => {
                    setIsMenuOpen(false);
                    void handleLeaveSession();
                  }}
                  className="flex min-h-14 items-center gap-3 px-5 text-left text-red-600 active:bg-gray-100 disabled:opacity-50"
                >
                  <LogOut className="h-5 w-5" />
                  <b className="text-[15px] font-semibold">참가 취소</b>
                </button>
              </>
            )}
            <button type="button" onClick={() => setIsMenuOpen(false)} className="h-[52px] text-[15px] text-gray-600">
              닫기
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* QR 코드 다이얼로그 */}
      <Dialog open={showQRCode} onOpenChange={setShowQRCode}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>초대·공유</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            <section className="flex flex-col items-center space-y-3">
              <h3 className="self-start text-sm font-semibold text-gray-900">참가 초대</h3>
              <div className="p-4 bg-white rounded-lg border-2">
                <QRCodeSVG
                  value={`${window.location.origin}/badminton/invite/${session.access_code}`}
                  size={200}
                  level="H"
                />
              </div>
              <p className="text-sm text-gray-600">QR 코드를 스캔하면 바로 참가할 수 있습니다</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="outline" size="sm" onClick={copyAccessCode} className="font-mono text-xs">
                  <Copy className="h-3.5 w-3.5 mr-1" />
                  {session.access_code}
                </Button>
                <Button variant="outline" size="sm" onClick={copyInviteLink}>
                  <Copy className="h-4 w-4 mr-2" />
                  초대 링크 복사
                </Button>
              </div>
            </section>
            <section className="space-y-2 border-t pt-4">
              <h3 className="text-sm font-semibold text-gray-900">관전용 현황판</h3>
              <p className="text-sm text-gray-600">참가 없이 게임 현황만 보는 링크</p>
              <Button variant="outline" size="sm" onClick={shareSession}>
                <Share2 className="h-4 w-4 mr-2" />
                현황판 링크 공유
              </Button>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {/* 사용자 정보 입력 모달 (로그인한 참가자만 — 관전만 하러 온 사람에게 게임 정보를 묻지 않는다) */}
      {user && (
        <UserInfoModal
          // 이메일 가입자가 초대 링크로 처음 들어오면 온보딩 모달과 동시에 뜰 수 있다.
          // 온보딩을 먼저 보여주고, 끝나거나 닫히면 이어서 띄운다.
          isOpen={showUserInfoModal && !emailOnboarding.isPending && !!myParticipantId}
          onClose={() => setShowUserInfoModal(false)}
          onSubmit={handleUserInfoSubmit}
          isLoading={isUpdatingProfile}
        />
      )}
    </>
  );
}
