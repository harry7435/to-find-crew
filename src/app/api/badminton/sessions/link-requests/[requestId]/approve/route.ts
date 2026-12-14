import { createServerClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';
import { reportError } from '@/lib/monitoring';

// approve_participant_link_request()가 RAISE하는 메시지 → 상태 코드. 함수가 운영진 확인과 합치기를 한 트랜잭션으로 한다.
const FUNCTION_ERRORS: Record<string, { status: number; error: string }> = {
  not_organizer: { status: 403, error: 'Only organizers can approve' },
  request_not_found: { status: 409, error: 'Request already handled' },
  guest_not_found: { status: 409, error: 'Guest no longer exists' },
  participant_not_found: { status: 409, error: 'Participant no longer exists' },
  both_in_same_game: { status: 409, error: 'Both appear in the same game' },
  both_in_active_games: { status: 409, error: 'Both are in queued or playing games' },
};

export async function POST(_request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    const supabase = await createServerClient();
    const { requestId } = await params;

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { error } = await supabase.rpc('approve_participant_link_request', { p_request_id: requestId });
    if (error) {
      const mapped = Object.entries(FUNCTION_ERRORS).find(([key]) => error.message.includes(key))?.[1];
      if (mapped) return NextResponse.json({ error: mapped.error }, { status: mapped.status });
      console.error('Link request approve error:', error);
      reportError('[api] POST link-requests approve: 합치기 실패', error, {
        route: 'link-requests/[requestId]/approve',
      });
      return NextResponse.json({ error: 'Failed to approve link request' }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Link request approve error:', error);
    reportError('[api] POST link-requests approve: 예기치 못한 오류', error, {
      route: 'link-requests/[requestId]/approve',
    });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
