// 모임 화면(/badminton/[id])을 이 기기에서 마지막으로 연 시각. '내 모임'을 최근 본 순으로 정렬하는 데만 쓴다.
// 계정이 아니라 기기 기준이라 다른 기기와는 맞춰지지 않는다(정렬 편의라 허용).
const STORAGE_KEY = 'session_last_viewed';
const MAX_ENTRIES = 200;

type ViewMap = Record<string, number>;

function readViews(): ViewMap {
  if (typeof window === 'undefined') return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const views: ViewMap = {};
    for (const [id, at] of Object.entries(parsed)) {
      if (typeof at === 'number') views[id] = at;
    }
    return views;
  } catch {
    return {};
  }
}

export function recordSessionView(sessionId: string): void {
  if (typeof window === 'undefined') return;
  const entries = Object.entries({ ...readViews(), [sessionId]: Date.now() })
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_ENTRIES);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // 저장 공간이 없으면 정렬만 덜 정확해진다
  }
}

/** 최근 본 모임이 먼저, 본 적 없는 모임은 그 뒤에 모임 날짜 최신순으로 둔다. */
export function sortByRecentView<T extends { id: string; session_date: string }>(sessions: T[]): T[] {
  const views = readViews();
  return [...sessions].sort((a, b) => {
    const diff = (views[b.id] ?? 0) - (views[a.id] ?? 0);
    if (diff !== 0) return diff;
    return new Date(b.session_date).getTime() - new Date(a.session_date).getTime();
  });
}
