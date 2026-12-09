'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { User } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { supabase } from '@/lib/supabase';
import { isExpectedAuthError, reportError } from '@/lib/monitoring';

// users 테이블에 저장된 표시 정보. 소셜 계정 메타데이터(user.user_metadata)는 로그인 시점 값이라
// 프로필 페이지에서 바꾼 이름·사진을 반영하지 못하므로, 화면 표시는 이 값을 우선한다.
interface AuthProfile {
  name: string | null;
  profile_image: string | null;
}

// 이메일 가입자의 온보딩(이름·비밀번호 설정) 대기 상태. 완료 여부는 user_metadata에 있고
// 본인이 조작할 수 있는 값이므로 화면 표시 판단에만 쓴다 — 권한 판단에 쓰지 말 것.
interface EmailOnboarding {
  isPending: boolean;
  needsName: boolean;
  needsPassword: boolean;
  dismiss: () => void;
}

interface AuthContextType {
  user: User | null;
  profile: AuthProfile | null;
  /** 로그인은 확인됐지만 users 프로필을 아직 못 불러온 상태. 헤더 사진 자리에 스켈레톤을 띄우는 데 쓴다. */
  profileLoading: boolean;
  refreshProfile: () => Promise<void>;
  loading: boolean;
  signInWithKakao: () => Promise<void>;
  sendEmailCode: (email: string, options: { createUser: boolean }) => Promise<void>;
  verifyEmailCode: (email: string, token: string) => Promise<User | null>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  emailOnboarding: EmailOnboarding;
  signOut: () => Promise<void>;
}

// "나중에"로 닫은 온보딩 모달이 같은 탭에서 페이지를 옮길 때마다 다시 뜨지 않도록,
// 닫은 사용자의 id를 sessionStorage에 둔다. 브라우저를 새로 열면 다시 묻는다.
const ONBOARDING_DISMISSED_KEY = 'email_onboarding_dismissed';

function readDismissedUserId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(ONBOARDING_DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissedUserId(userId: string): void {
  try {
    window.sessionStorage.setItem(ONBOARDING_DISMISSED_KEY, userId);
  } catch {
    // sessionStorage를 쓸 수 없어도 메모리 상태로 이번 화면에서는 닫힌다.
  }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  // 마지막으로 프로필을 불러온 회원 id. 지금 회원과 다르면 아직 불러오는 중이다.
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const userId = user?.id;
  const [dismissedUserId, setDismissedUserId] = useState<string | null>(readDismissedUserId);

  const dismissEmailOnboarding = useCallback(() => {
    if (!userId) return;
    writeDismissedUserId(userId);
    setDismissedUserId(userId);
  }, [userId]);

  // provider를 먼저 본다 — 카카오 사용자는 메타데이터에 아래 키가 전혀 없어서,
  // provider 확인 없이 판정하면 온보딩 대상으로 잘못 잡힌다.
  const isEmailUser = user?.app_metadata?.provider === 'email';
  const needsName = isEmailUser && !user?.user_metadata?.name_confirmed;
  const needsPassword =
    isEmailUser && !user?.user_metadata?.password_set && !user?.user_metadata?.password_prompt_skipped;
  const emailOnboarding: EmailOnboarding = {
    isPending: !loading && (needsName || needsPassword) && dismissedUserId !== userId,
    needsName,
    needsPassword,
    dismiss: dismissEmailOnboarding,
  };

  // onAuthStateChange 콜백 안에서 supabase를 다시 호출하면 교착될 수 있어, 조회는 별도 effect로 뺀다.
  const refreshProfile = useCallback(async () => {
    if (!userId) {
      setProfile(null);
      setProfileUserId(null);
      return;
    }
    const { data } = await supabase.from('users').select('name, profile_image').eq('id', userId).maybeSingle();
    setProfile(data ?? null);
    setProfileUserId(userId);
  }, [userId]);
  const profileLoading = !!userId && profileUserId !== userId;

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  // 에러 리포트에는 회원 식별번호만 붙인다(이름·이메일 전송 금지, 개인정보처리방침 §1).
  useEffect(() => {
    Sentry.setUser(userId ? { id: userId } : null);
  }, [userId]);

  useEffect(() => {
    // 초기 세션 확인
    const getSession = async () => {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();
        if (error && !isExpectedAuthError(error)) reportError('세션 확인에 실패했습니다', error);
        setUser(session?.user ?? null);
      } catch (error) {
        console.error('Session error:', error);
        if (!isExpectedAuthError(error)) reportError('세션 확인에 실패했습니다', error);
      } finally {
        setLoading(false);
      }
    };

    getSession();

    // 인증 상태 변경 감지
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signInWithKakao = async () => {
    try {
      setLoading(true);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback`,
        },
      });
      if (error) throw error;
    } catch (error) {
      console.error('Sign in error:', error);
      if (!isExpectedAuthError(error)) reportError('카카오 로그인 시작에 실패했습니다', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  // 가입·비밀번호 찾기 모두 메일로 받은 인증 코드로 본인 확인을 한다(링크가 아니라 코드라서
  // Redirect URLs 허용 목록과 무관하고, 메일을 연 브라우저와 가입 중인 탭이 달라도 된다).
  // createUser: false면 가입되지 않은 이메일은 에러로 거절된다(비밀번호 찾기용).
  const sendEmailCode = async (email: string, { createUser }: { createUser: boolean }) => {
    try {
      setLoading(true);
      // 코드 입력이 기본 경로지만, 메일 템플릿에 링크가 남아 있어 그걸 눌러도 콜백을 거쳐
      // users 행이 만들어지도록 emailRedirectTo를 둔다(없으면 Site URL로 가서 콜백을 건너뛴다).
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: createUser,
          emailRedirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback`,
        },
      });
      if (error) throw error;
    } catch (error) {
      console.error('Email code send error:', error);
      if (!isExpectedAuthError(error)) reportError('이메일 인증 코드 전송에 실패했습니다', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const verifyEmailCode = async (email: string, token: string) => {
    try {
      setLoading(true);
      const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw error;
      return data.user;
    } catch (error) {
      console.error('Email code verify error:', error);
      if (!isExpectedAuthError(error)) reportError('이메일 인증 코드 확인에 실패했습니다', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const signInWithPassword = async (email: string, password: string) => {
    try {
      setLoading(true);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch (error) {
      console.error('Password sign in error:', error);
      if (!isExpectedAuthError(error)) reportError('비밀번호 로그인에 실패했습니다', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    try {
      setLoading(true);
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error('Sign out error:', error);
      if (!isExpectedAuthError(error)) reportError('로그아웃에 실패했습니다', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const value = {
    user,
    profile,
    profileLoading,
    refreshProfile,
    loading,
    signInWithKakao,
    sendEmailCode,
    verifyEmailCode,
    signInWithPassword,
    emailOnboarding,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
