'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { isExpectedAuthError, reportError } from '@/lib/monitoring';
import { MIGRATION_PENDING_FLAG } from '@/utils/gameManagerMigration';
import { consumeLoginReturnTo } from '@/utils/loginReturn';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleAuthCallback = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) {
          throw error;
        }

        if (data.session) {
          // 첫 로그인일 때만 사용자 행을 만든다. 이미 있는 행은 건드리지 않는다 —
          // 매 로그인마다 덮어쓰면 프로필 페이지에서 바꾼 이름·사진이 소셜 계정 값으로 되돌아간다.
          const { user } = data.session;
          // 이름을 못 받은 경우의 임시값. 이메일 가입자는 곧 온보딩 모달에서 직접 입력하지만,
          // 모달을 닫은 사람에게도 카카오 전용 문구가 아니라 provider에 맞는 값이 보이게 한다.
          const isKakao = user.app_metadata?.provider === 'kakao';
          const emailLocalPart = user.email?.split('@')[0];

          const { error: upsertError } = await supabase.from('users').upsert(
            {
              id: user.id,
              email: user.email || `kakao_${user.id}@temp.com`, // 카카오는 이메일 없을 수 있음
              name:
                user.user_metadata?.nickname ||
                user.user_metadata?.full_name ||
                user.user_metadata?.name ||
                (isKakao ? '카카오 사용자' : emailLocalPart) ||
                '사용자',
              profile_image: user.user_metadata?.picture || user.user_metadata?.avatar_url,
              provider: user.app_metadata?.provider || 'email',
            },
            { onConflict: 'id', ignoreDuplicates: true },
          );

          if (upsertError) {
            console.error('User upsert error:', upsertError);
            reportError('로그인 후 사용자 행 생성에 실패했습니다', upsertError, { userId: user.id });
          }

          // 성공적으로 로그인됨 - game-manager 마이그레이션 대기 중이면 그쪽으로(플래그는 읽기만 한다),
          // 초대 페이지에서 로그인하러 왔으면 그 초대 페이지로, 아니면 홈으로.
          // 복귀 경로는 마이그레이션 분기에서도 꺼내 지워, 나중 로그인에 남지 않게 한다.
          const hasPendingMigration = localStorage.getItem(MIGRATION_PENDING_FLAG) === 'true';
          const returnTo = consumeLoginReturnTo();
          if (hasPendingMigration) {
            router.push('/game-manager');
          } else {
            router.push(returnTo ?? '/');
          }
        } else {
          // 세션이 없음 - 로그인 페이지로 리디렉트
          router.push('/auth/login');
        }
      } catch (error) {
        console.error('Auth callback error:', error);
        if (!isExpectedAuthError(error)) reportError('로그인 콜백 처리에 실패했습니다', error);
        setError(error instanceof Error ? error.message : '로그인 처리 중 오류가 발생했습니다');
      }
    };

    handleAuthCallback();
  }, [router]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-red-600 mb-2">로그인 오류</h1>
          <p className="text-gray-600 mb-4">{error}</p>
          <button
            onClick={() => router.push('/auth/login')}
            className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900 mx-auto mb-4"></div>
        <p className="text-gray-600">로그인 처리 중...</p>
      </div>
    </div>
  );
}
