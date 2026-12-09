'use client';

import { FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { describePasswordError, validateNewPassword } from '@/utils/password';

type Mode = 'login' | 'signup' | 'reset';
// 가입·비밀번호 찾기 공통 단계: 이메일 입력 → 메일로 받은 코드 입력 → (이름 +) 비밀번호 입력.
type Step = 'email' | 'code' | 'password';

const INPUT_CLASS =
  'appearance-none relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm';

// Supabase 대시보드의 OTP 길이 설정(기본 6, 최대 10)이 바뀌어도 코드 수정 없이 받도록 범위로 검사한다.
const CODE_PATTERN = /^\d{6,10}$/;

function errorCode(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [code, setCode] = useState('');
  // 입력 오류는 폼 아래에 인라인으로 보여준다(토스트는 사라져서 다시 확인하기 어렵다).
  const [formError, setFormError] = useState<string | null>(null);
  const { signInWithKakao, sendEmailCode, verifyEmailCode, signInWithPassword } = useAuth();

  const switchMode = (next: Mode) => {
    setMode(next);
    setStep('email');
    setFormError(null);
    setPassword('');
    setPasswordConfirm('');
    setCode('');
  };

  const handleKakaoLogin = async () => {
    try {
      setIsLoading(true);
      await signInWithKakao();
    } catch (error) {
      console.error('Login error:', error);
      toast.error('카카오 로그인에 실패했습니다', {
        description: '다시 시도하거나 이메일 로그인을 사용해주세요',
      });
    } finally {
      setIsLoading(false);
    }
  };

  // 코드 전송(1단계)과 다시 받기가 같은 호출을 쓴다. 가입은 계정을 만들고, 비밀번호 찾기는 만들지 않는다.
  const sendCode = async (): Promise<boolean> => {
    try {
      setIsLoading(true);
      setFormError(null);
      await sendEmailCode(email.trim(), { createUser: mode === 'signup' });
      return true;
    } catch (error) {
      const errCode = errorCode(error);
      if (errCode === 'over_email_send_rate_limit' || errCode === 'over_request_rate_limit') {
        setFormError('잠시 후 다시 시도해주세요');
      } else if (mode === 'reset' && (errCode === 'otp_disabled' || errCode === 'signup_disabled')) {
        // createUser: false로 없는 이메일에 요청하면 Supabase가 가입 비활성 에러로 거절한다.
        setFormError('가입되지 않은 이메일입니다');
      } else {
        setFormError('인증 코드 전송에 실패했습니다. 잠시 후 다시 시도해주세요');
      }
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendCode = async (e: FormEvent) => {
    e.preventDefault();
    if (await sendCode()) {
      setCode('');
      setStep('code');
    }
  };

  const handleResend = async () => {
    if (await sendCode()) toast.success('인증 코드를 다시 보냈습니다');
  };

  const handleVerifyCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!CODE_PATTERN.test(code.trim())) {
      setFormError('메일로 받은 숫자 코드를 입력해주세요');
      return;
    }

    try {
      setIsLoading(true);
      setFormError(null);
      const verifiedUser = await verifyEmailCode(email.trim(), code.trim());
      // 이미 가입을 마친 계정(카카오 계정이거나 비밀번호가 있는 이메일 계정)이면 코드로 이미 로그인된
      // 상태다. 가입 폼을 다시 보여 주면 이름·비밀번호를 덮어쓰게 되므로 그대로 들여보낸다.
      if (
        mode === 'signup' &&
        (verifiedUser?.app_metadata?.provider !== 'email' || verifiedUser?.user_metadata?.password_set === true)
      ) {
        toast.info('이미 가입된 계정입니다');
        router.replace('/auth/callback');
        return;
      }
      setStep('password');
    } catch (error) {
      const errCode = errorCode(error);
      setFormError(
        errCode === 'otp_expired' || errCode === 'validation_failed' || (error as { status?: number })?.status === 403
          ? '코드가 올바르지 않거나 만료되었습니다'
          : '코드 확인에 실패했습니다. 잠시 후 다시 시도해주세요',
      );
    } finally {
      setIsLoading(false);
    }
  };

  // 코드 확인으로 이미 로그인된 상태에서 비밀번호(가입이면 이름까지)를 정한다.
  const handleSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    // 이름 규칙은 EmailOnboardingModal과 같다.
    if (mode === 'signup' && name.trim().length < 2) {
      setFormError('이름은 2자 이상 입력해주세요');
      return;
    }
    const passwordProblem = validateNewPassword(password, passwordConfirm);
    if (passwordProblem) {
      setFormError(passwordProblem);
      return;
    }

    try {
      setIsLoading(true);
      setFormError(null);
      // 이 호출이 끝난 뒤에 콜백으로 보내야 한다. 콜백이 users 행을 만들 때 읽는 세션의
      // user_metadata.name이 updateUser 응답으로 갱신된 뒤라야 실제 이름이 들어간다.
      const { error } = await supabase.auth.updateUser({
        password,
        data:
          mode === 'signup' ? { name: name.trim(), name_confirmed: true, password_set: true } : { password_set: true },
      });
      if (error) {
        setFormError(describePasswordError(error));
        return;
      }
      if (mode === 'reset') toast.success('비밀번호가 변경되었습니다');
      router.replace('/auth/callback');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setFormError('이메일과 비밀번호를 입력해주세요');
      return;
    }

    try {
      setIsLoading(true);
      setFormError(null);
      await signInWithPassword(email.trim(), password);
      // 로그인 후 처리(users 행 생성, 게임 매니저 마이그레이션 대기 시 이동)는 콜백 페이지가
      // 이미 하고 있으므로 그쪽으로 보내 한 곳에서 처리한다.
      router.replace('/auth/callback');
    } catch (error) {
      // Supabase는 비밀번호가 틀린 경우와 비밀번호를 설정한 적 없는 경우를 구분해 주지 않는다.
      // 네트워크 오류나 요청 제한까지 "비밀번호가 틀렸다"고 안내하지는 않는다.
      setFormError(
        errorCode(error) === 'invalid_credentials'
          ? '이메일 또는 비밀번호가 올바르지 않습니다'
          : '로그인에 실패했습니다. 잠시 후 다시 시도해주세요',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const linkClass = 'text-xs text-gray-600 underline';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        {/* 뒤로가기 버튼. 비밀번호 단계에서는 코드 확인으로 이미 로그인됐지만 콜백을 거치지 않아
            users 행이 없다. 여기서 나가면 이름 저장 등이 실패하므로 이 단계에서는 숨긴다. */}
        {step !== 'password' && (
          <div className="mb-6">
            <Link href="/">
              <Button variant="ghost" size="sm">
                <ChevronLeft className="h-4 w-4" />
                홈으로 돌아가기
              </Button>
            </Link>
          </div>
        )}

        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-2xl">🏸 To Find Crew</CardTitle>
            <CardDescription>모임 및 번개에 참여하려면 로그인이 필요합니다</CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <>
              {/* 카카오 로그인 버튼. 코드·비밀번호 단계에서는 숨긴다 — verifyOtp로 이미 로그인된 상태에서
                  카카오로 넘어가면 세션이 바뀌어 비밀번호·users 행 없는 이메일 계정이 남는다. */}
              {step === 'email' && (
                <>
                  <Button
                    onClick={handleKakaoLogin}
                    disabled={isLoading}
                    className="w-full bg-yellow-400 hover:bg-yellow-500 text-black font-medium"
                  >
                    {isLoading ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-900 mr-2"></div>
                        로그인 중...
                      </>
                    ) : (
                      <>
                        <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24">
                          <path
                            fill="currentColor"
                            d="M12 3c5.799 0 10.5 3.664 10.5 8.185 0 4.52-4.701 8.184-10.5 8.184a13.5 13.5 0 0 1-1.727-.11L7.14 21.818c-.264.159-.59.031-.679-.267l-.679-2.27C3.743 17.847 1.5 15.176 1.5 11.185 1.5 6.665 6.201 3 12 3Z"
                          />
                        </svg>
                        카카오톡으로 시작하기
                      </>
                    )}
                  </Button>

                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t" />
                    </div>
                    <div className="relative flex justify-center text-xs uppercase">
                      <span className="bg-white px-2 text-muted-foreground">또는</span>
                    </div>
                  </div>
                </>
              )}

              {/* 이메일 폼: 로그인 / 회원가입 / 비밀번호 찾기 */}
              {mode === 'login' && (
                <form onSubmit={handlePasswordLogin} className="space-y-3">
                  <div>
                    <label htmlFor="email" className="sr-only">
                      이메일
                    </label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="이메일 주소"
                      disabled={isLoading}
                    />
                  </div>
                  <div>
                    <label htmlFor="password" className="sr-only">
                      비밀번호
                    </label>
                    <input
                      id="password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={INPUT_CLASS}
                      placeholder="비밀번호"
                      disabled={isLoading}
                    />
                  </div>
                  {formError && <p className="text-sm text-red-600">{formError}</p>}
                  <Button
                    type="submit"
                    disabled={isLoading || !email.trim() || !password}
                    variant="outline"
                    className="w-full border border-gray-300"
                  >
                    {isLoading ? '로그인 중...' : '이메일로 로그인'}
                  </Button>
                  <div className="flex justify-between">
                    <button type="button" onClick={() => switchMode('signup')} className={linkClass}>
                      회원가입
                    </button>
                    <button type="button" onClick={() => switchMode('reset')} className={linkClass}>
                      비밀번호를 잊으셨나요?
                    </button>
                  </div>
                </form>
              )}

              {mode !== 'login' && (
                <>
                  {step === 'email' && (
                    <form onSubmit={handleSendCode} className="space-y-3">
                      <p className="text-sm text-gray-600">
                        {mode === 'signup'
                          ? '이메일로 인증 코드를 보내드립니다.'
                          : '가입한 이메일로 인증 코드를 보내드립니다.'}
                      </p>
                      <div>
                        <label htmlFor="email" className="sr-only">
                          이메일
                        </label>
                        <input
                          id="email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className={INPUT_CLASS}
                          placeholder="이메일 주소"
                          disabled={isLoading}
                        />
                      </div>
                      {formError && <p className="text-sm text-red-600">{formError}</p>}
                      <Button
                        type="submit"
                        disabled={isLoading || !email.trim()}
                        variant="outline"
                        className="w-full border border-gray-300"
                      >
                        {isLoading ? '전송 중...' : '인증 코드 받기'}
                      </Button>
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        disabled={isLoading}
                        className={`block w-full text-center ${linkClass}`}
                      >
                        로그인으로 돌아가기
                      </button>
                    </form>
                  )}

                  {step === 'code' && (
                    <form onSubmit={handleVerifyCode} className="space-y-3">
                      <p className="text-sm text-gray-600">
                        <strong>{email}</strong>로 보낸 인증 코드를 입력해주세요.
                      </p>
                      <div>
                        <label htmlFor="code" className="sr-only">
                          인증 코드
                        </label>
                        <input
                          id="code"
                          name="code"
                          type="text"
                          autoComplete="one-time-code"
                          inputMode="numeric"
                          maxLength={10}
                          required
                          value={code}
                          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                          className={INPUT_CLASS}
                          placeholder="인증 코드"
                          disabled={isLoading}
                        />
                      </div>
                      {formError && <p className="text-sm text-red-600">{formError}</p>}
                      <Button
                        type="submit"
                        disabled={isLoading || !code.trim()}
                        variant="outline"
                        className="w-full border border-gray-300"
                      >
                        {isLoading ? '확인 중...' : '확인'}
                      </Button>
                      <div className="flex justify-between">
                        <button type="button" onClick={handleResend} disabled={isLoading} className={linkClass}>
                          코드 다시 받기
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStep('email');
                            setFormError(null);
                          }}
                          disabled={isLoading}
                          className={linkClass}
                        >
                          이메일 다시 입력
                        </button>
                      </div>
                    </form>
                  )}

                  {step === 'password' && (
                    <form onSubmit={handleSetPassword} className="space-y-3">
                      <p className="text-sm text-gray-600">
                        {mode === 'signup'
                          ? '이름과 비밀번호를 정하면 가입이 완료됩니다.'
                          : '새 비밀번호를 입력해주세요.'}
                      </p>
                      {mode === 'signup' && (
                        <div>
                          <label htmlFor="name" className="sr-only">
                            이름
                          </label>
                          <input
                            id="name"
                            name="name"
                            type="text"
                            autoComplete="name"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className={INPUT_CLASS}
                            placeholder="이름 또는 닉네임"
                            disabled={isLoading}
                          />
                        </div>
                      )}
                      <div>
                        <label htmlFor="new-password" className="sr-only">
                          비밀번호
                        </label>
                        <input
                          id="new-password"
                          name="new-password"
                          type="password"
                          autoComplete="new-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className={INPUT_CLASS}
                          placeholder="비밀번호 (6자 이상)"
                          disabled={isLoading}
                        />
                      </div>
                      <div>
                        <label htmlFor="new-password-confirm" className="sr-only">
                          비밀번호 확인
                        </label>
                        <input
                          id="new-password-confirm"
                          name="new-password-confirm"
                          type="password"
                          autoComplete="new-password"
                          required
                          value={passwordConfirm}
                          onChange={(e) => setPasswordConfirm(e.target.value)}
                          className={INPUT_CLASS}
                          placeholder="비밀번호 확인"
                          disabled={isLoading}
                        />
                      </div>
                      {formError && <p className="text-sm text-red-600">{formError}</p>}
                      <Button
                        type="submit"
                        disabled={isLoading || (mode === 'signup' && !name.trim()) || !password || !passwordConfirm}
                        variant="outline"
                        className="w-full border border-gray-300"
                      >
                        {isLoading ? '저장 중...' : mode === 'signup' ? '가입 완료' : '비밀번호 변경'}
                      </Button>
                    </form>
                  )}
                </>
              )}
            </>

            <p className="text-center text-sm text-gray-600 space-y-2">✨ 카카오로 빠르게 시작하세요</p>
          </CardContent>
        </Card>

        <div className="mt-4 text-center text-xs text-gray-500">
          로그인·가입하면{' '}
          <Link href="/terms" className="underline">
            서비스 이용약관
          </Link>
          과{' '}
          <Link href="/privacy" className="underline">
            개인정보처리방침
          </Link>
          에 동의하게 됩니다.
        </div>
      </div>
    </div>
  );
}
