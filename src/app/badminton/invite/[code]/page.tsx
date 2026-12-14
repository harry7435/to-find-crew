'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { recordApiFailure, reportError } from '@/lib/monitoring';
import { BadmintonSession } from '@/types/badminton';
import { Calendar, MapPin, Users, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { addFavoriteSessionId } from '@/utils/guestFavorites';
import { setLoginReturnTo } from '@/utils/loginReturn';
import LinkGuestStep, { type LinkableGuest } from '@/components/badminton/LinkGuestStep';

export default function InvitePage() {
  const params = useParams();
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const accessCode = params.code as string;

  const [session, setSession] = useState<BadmintonSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 로그인 참가 전에, 운영진이 미리 등록한 명단 중 본인을 고르는 단계(명단이 있을 때만)
  const [linkGuests, setLinkGuests] = useState<LinkableGuest[] | null>(null);

  // 게스트 정보 입력 폼
  const [guestInfo, setGuestInfo] = useState({
    name: '',
    gender: '' as 'male' | 'female' | '',
    skill_level: '',
    age_group: '' as '10s' | '20s' | '30s' | '40s' | '50s' | '60s' | '',
  });

  useEffect(() => {
    const fetchSession = async () => {
      try {
        const { data, error } = await supabase
          .from('badminton_sessions')
          .select(
            `
            *,
            creator:users!creator_id(id, name),
            session_participants(id, user_id),
            guest_participants(id)
          `,
          )
          .eq('access_code', accessCode.toUpperCase())
          .single();

        // 존재하지 않는 코드(PGRST116)는 사용자 입력 탓이라 보고하지 않는다. 코드 자체는 context에 싣지 않는다.
        if (error && error.code !== 'PGRST116') {
          reportError('초대 코드로 모임 조회에 실패했습니다', error);
        }
        if (error || !data) {
          throw new Error('Invalid access code');
        }

        setSession(data as BadmintonSession);
      } catch (err) {
        console.error('Session fetch error:', err);
        setError(err instanceof Error ? err.message : '번개 모임을 찾을 수 없습니다');
      } finally {
        setIsLoading(false);
      }
    };

    if (accessCode) {
      fetchSession();
    }
  }, [accessCode]);

  const handleGuestJoin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!guestInfo.name || !guestInfo.gender || !guestInfo.skill_level || !guestInfo.age_group) {
      toast.error('모든 정보를 입력해주세요');
      return;
    }

    setIsJoining(true);
    try {
      const response = await fetch('/api/badminton/sessions/join-guest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_code: accessCode.toUpperCase(),
          ...guestInfo,
          skill_level: parseInt(guestInfo.skill_level),
        }),
      }).catch((error) => {
        recordApiFailure('POST', '/api/badminton/sessions/join-guest', 'network');
        throw error;
      });
      if (!response.ok) recordApiFailure('POST', '/api/badminton/sessions/join-guest', response.status);

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to join session');
      }

      toast.success('번개 모임에 참가했습니다!', {
        description: `${session?.name}에 참가하셨습니다`,
      });

      addFavoriteSessionId(result.session.id);
      router.push(`/badminton/${result.session.id}`);
    } catch (error) {
      console.error('Join error:', error);
      toast.error('참가에 실패했습니다', {
        description: error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다',
      });
    } finally {
      setIsJoining(false);
    }
  };

  // 실제 참가 호출. linkGuestId가 있으면 같은 요청 안에서 "이 등록 명단이 나" 연결 요청도 남긴다(합치기는 운영진 승인).
  const joinAsUser = async (linkGuestId: string | null) => {
    setIsJoining(true);
    try {
      const response = await fetch('/api/badminton/sessions/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_code: accessCode.toUpperCase(),
          ...(linkGuestId ? { link_guest_participant_id: linkGuestId } : {}),
        }),
      }).catch((error) => {
        recordApiFailure('POST', '/api/badminton/sessions/join', 'network');
        throw error;
      });
      if (!response.ok) recordApiFailure('POST', '/api/badminton/sessions/join', response.status);

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to join session');
      }

      if (result.link_request_failed) {
        // 참가는 끝났고 요청만 실패했다. 운영진이 보드에서 중복을 정리할 수 있다.
        toast.warning('참가했지만 운영진에게 연결 요청을 보내지 못했어요', {
          description: '운영진에게 직접 말씀해 주세요',
        });
      } else if (linkGuestId && !result.already_joined) {
        toast.success('번개 모임에 참가했습니다!', { description: '운영진이 확인하면 등록 명단과 합쳐져요' });
      } else {
        toast.success('번개 모임에 참가했습니다!');
      }
      router.push(`/badminton/${result.session.id}`);
    } catch (error) {
      console.error('Join error:', error);
      toast.error('참가에 실패했습니다', {
        description: error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다',
      });
    } finally {
      setIsJoining(false);
    }
  };

  // 참가 버튼: 아직 참가자가 아니고 운영진이 등록한 명단이 있으면, 참가자로 추가하기 *전에* 명단 중 본인이 있는지 묻는다.
  // 묻는 동안에는 서버에 아무것도 쓰지 않으므로 새로고침해도 다음에 다시 묻는다.
  const handleAuthenticatedJoin = async () => {
    if (!session || !user) return;
    const alreadyParticipant = session.session_participants?.some((p) => p.user_id === user.id);
    if (!alreadyParticipant) {
      setIsJoining(true);
      const { data: guests, error: guestsError } = await supabase
        .from('guest_participants')
        .select('id, name, gender, skill_level')
        .eq('session_id', session.id)
        .order('name', { ascending: true });
      setIsJoining(false);
      if (guestsError) {
        reportError('연결할 등록 명단 조회에 실패했습니다', guestsError, { sessionId: session.id });
      } else if (guests.length > 0) {
        // 계정 이름이 별명인 경우가 많아 이름이 같은지와 상관없이 명단 전체를 보여준다.
        setLinkGuests(guests);
        return;
      }
    }
    await joinAsUser(null);
  };

  // 로그인 후 이 초대 페이지로 돌아와 로그인 참가를 이어서 하게 한다.
  const handleLoginToJoin = () => {
    setLoginReturnTo(`/badminton/invite/${accessCode}`);
    router.push('/auth/login');
  };

  const handleViewWithoutJoining = () => {
    if (!session) return;
    router.push(`/badminton/${session.id}`);
  };

  // 인증 확인 전에는 user가 null이라 로그인 사용자에게 게스트 폼이 잠깐 보인다 — 그때 제출하면 게스트로 등록된다.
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
          <Link href="/">
            <Button>홈으로 돌아가기</Button>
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

  const totalParticipants = (session.session_participants?.length || 0) + (session.guest_participants?.length || 0);

  return (
    <div className="container mx-auto px-4 py-8 max-w-2xl">
      <div className="mb-6">
        <Link href="/">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4 mr-2" />
            홈으로 돌아가기
          </Button>
        </Link>
      </div>

      {/* 세션 정보 */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-2xl">{session.name}</CardTitle>
          <p className="text-sm text-gray-600">생성자: {session.creator?.name}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-gray-500" />
              <span>{session.venue_name}</span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-gray-500" />
              <span>{sessionDateTime}</span>
            </div>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-gray-500" />
              <span>
                {totalParticipants} / {session.max_participants}명
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 참가 폼 */}
      <Card>
        <CardHeader>
          <CardTitle>번개 모임 참가</CardTitle>
        </CardHeader>
        <CardContent>
          {linkGuests ? (
            <LinkGuestStep
              guests={linkGuests}
              myName={profile?.name}
              isJoining={isJoining}
              onConfirm={(guestId) => joinAsUser(guestId)}
              onNotInList={() => joinAsUser(null)}
              onBack={() => setLinkGuests(null)}
            />
          ) : user ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">로그인된 상태로 번개 모임에 참가합니다.</p>
              <Button onClick={handleAuthenticatedJoin} disabled={isJoining} className="w-full">
                {isJoining ? '참가 중...' : '참가자로 추가하고 입장'}
              </Button>
              <Button onClick={handleViewWithoutJoining} disabled={isJoining} variant="outline" className="w-full">
                인원 추가 없이 보기만 하기
              </Button>
            </div>
          ) : (
            <form onSubmit={handleGuestJoin} className="space-y-4">
              <Button type="button" variant="outline" onClick={handleLoginToJoin} className="w-full">
                로그인하고 참가하기
              </Button>
              <div className="flex items-center gap-3 text-xs text-gray-400">
                <div className="h-px flex-1 bg-gray-200" />
                또는 로그인 없이 게스트로 참가
                <div className="h-px flex-1 bg-gray-200" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="name">이름 *</Label>
                <Input
                  id="name"
                  placeholder="홍길동"
                  value={guestInfo.name}
                  onChange={(e) => setGuestInfo({ ...guestInfo, name: e.target.value })}
                  disabled={isJoining}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="gender">성별 *</Label>
                <select
                  id="gender"
                  value={guestInfo.gender}
                  onChange={(e) => setGuestInfo({ ...guestInfo, gender: e.target.value as 'male' | 'female' })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  disabled={isJoining}
                  required
                >
                  <option value="">선택해주세요</option>
                  <option value="male">남성</option>
                  <option value="female">여성</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="skill_level">실력 급수 *</Label>
                <select
                  id="skill_level"
                  value={guestInfo.skill_level}
                  onChange={(e) => setGuestInfo({ ...guestInfo, skill_level: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  disabled={isJoining}
                  required
                >
                  <option value="">선택해주세요</option>
                  <option value="0">E급 (초보)</option>
                  <option value="1">D급</option>
                  <option value="2">C급</option>
                  <option value="3">B급</option>
                  <option value="4">A급</option>
                  <option value="5">S급 (고급)</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="age_group">나이대 *</Label>
                <select
                  id="age_group"
                  value={guestInfo.age_group}
                  onChange={(e) =>
                    setGuestInfo({
                      ...guestInfo,
                      age_group: e.target.value as '10s' | '20s' | '30s' | '40s' | '50s' | '60s',
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  disabled={isJoining}
                  required
                >
                  <option value="">선택해주세요</option>
                  <option value="10s">10대</option>
                  <option value="20s">20대</option>
                  <option value="30s">30대</option>
                  <option value="40s">40대</option>
                  <option value="50s">50대</option>
                  <option value="60s">60대 이상</option>
                </select>
              </div>

              <Button type="submit" disabled={isJoining} className="w-full">
                {isJoining ? '참가 중...' : '게스트로 참가하기'}
              </Button>

              <p className="text-xs text-gray-500 text-center">
                로그인하지 않고 게스트로 참가합니다. 정확한 정보를 입력해주세요.
              </p>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
