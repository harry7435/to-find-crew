import { createServerClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';
import { reportError } from '@/lib/monitoring';

// 운영진의 거절 또는 요청자 본인의 취소. 권한은 DELETE 정책이 확인한다.
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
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

    // 정책에 막히면 에러 없이 0행이 지워지므로 지워진 행을 돌려받아 확인한다.
    const { data, error } = await supabase.from('participant_link_requests').delete().eq('id', requestId).select('id');
    if (error) {
      console.error('Link request delete error:', error);
      reportError('[api] DELETE link-requests: 삭제 실패', error, { route: 'link-requests/[requestId]' });
      return NextResponse.json({ error: 'Failed to delete link request' }, { status: 500 });
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Link request delete error:', error);
    reportError('[api] DELETE link-requests: 예기치 못한 오류', error, { route: 'link-requests/[requestId]' });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
