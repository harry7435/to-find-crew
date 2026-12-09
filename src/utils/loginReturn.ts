// 로그인 후 돌아갈 경로. OAuth/가입 인증 메일의 redirectTo는 Supabase 허용 목록에 고정된 /auth/callback이라
// 쿼리로 넘길 수 없어 localStorage에 둔다(메일 링크·OAuth 복귀가 새 탭에서 열릴 수 있어 sessionStorage로는 안 된다).
// 읽고 지우는 곳은 auth/callback 한 곳뿐이다.
const KEY = 'login-return-to';
// 로그인하러 갔다가 그만둔 경우, 한참 뒤 헤더에서 로그인했을 때 엉뚱하게 끌려가지 않도록 만료시킨다.
const MAX_AGE_MS = 30 * 60 * 1000;
// 열린 리다이렉트를 막으려고 허용 경로를 제한한다.
const ALLOWED_PREFIXES = ['/badminton/invite/'];

export function setLoginReturnTo(path: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // 저장이 막힌 환경이면 로그인 후 홈으로 간다.
  }
}

/** 저장된 복귀 경로를 꺼내고 지운다. 없거나 만료·허용 밖이면 null. */
export function consumeLoginReturnTo(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== 'string' || typeof at !== 'number') return null;
    if (Date.now() - at > MAX_AGE_MS) return null;
    if (!ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))) return null;
    return path;
  } catch {
    return null;
  }
}
