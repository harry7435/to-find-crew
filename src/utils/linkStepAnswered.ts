// "운영진 등록 명단 중 본인 고르기" 단계에 이 세션에서 답했는지(요청을 보냈거나 "명단에 없어요"를 눌렀는지).
// 참가 직후 화면을 새로고침하면 서버는 이미 참가한 상태로 응답하므로, 서버의 already_joined만으로는
// "아직 답하지 않은 사람"을 가려낼 수 없다. UX용 기록일 뿐이라 기기가 바뀌면 한 번 더 물어도 괜찮다.
const KEY = 'link-step-answered';

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function hasAnsweredLinkStep(sessionId: string): boolean {
  return read().includes(sessionId);
}

export function markLinkStepAnswered(sessionId: string): void {
  try {
    const ids = read().filter((id) => id !== sessionId);
    // 오래된 세션 기록이 끝없이 쌓이지 않도록 최근 50개만 남긴다.
    localStorage.setItem(KEY, JSON.stringify([...ids, sessionId].slice(-50)));
  } catch {
    // 저장이 막힌 환경이면 다음 참가 때 다시 묻는다.
  }
}
