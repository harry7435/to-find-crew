import { useSyncExternalStore } from 'react';

// Tailwind의 md(48rem) 미만과 같은 기준이다. CSS만으로 갈리지 않는 동작(행을 눌렀을 때 하는 일 등)에만 쓴다.
const MOBILE_QUERY = '(width < 48rem)';

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** 화면이 md 미만(모바일)인지. 서버·첫 하이드레이션은 false(데스크톱)로 시작해 클라이언트에서 바로 맞춰진다. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}
