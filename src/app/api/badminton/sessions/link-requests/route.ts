import { createServerClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';
import { reportError } from '@/lib/monitoring';

interface CreateLinkRequestBody {
  session_id: string;
  guest_participant_id: string;
}

// 참가자가 "이 등록 명단이 나"라고 요청한다. 권한은 participant_link_requests의 INSERT 정책이 확인한다.
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body: CreateLinkRequestBody = await request.json();
    if (!body.session_id || !body.guest_participant_id) {
      return NextResponse.json({ error: 'Session ID and guest ID are required' }, { status: 400 });
    }

    const { data: session } = await supabase
      .from('badminton_sessions')
      .select('id, status')
      .eq('id', body.session_id)
      .maybeSingle();
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }
    if (session.status === 'completed') {
      return NextResponse.json({ error: 'Session has ended' }, { status: 400 });
    }

    const { data: participant, error: participantError } = await supabase
      .from('session_participants')
      .select('id')
      .eq('session_id', body.session_id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (participantError) {
      console.error('Link request participant lookup error:', participantError);
      reportError('[api] POST link-requests: 참가자 조회 실패', participantError, { route: 'link-requests' });
      return NextResponse.json({ error: 'Failed to create link request' }, { status: 500 });
    }
    if (!participant) {
      return NextResponse.json({ error: 'You are not a participant of this session' }, { status: 403 });
    }

    // UPDATE 정책이 없어서 다시 요청하면 이전 대기 요청을 지우고 새로 넣는다.
    const { error: deleteError } = await supabase
      .from('participant_link_requests')
      .delete()
      .eq('session_participant_id', participant.id);
    if (deleteError) {
      console.error('Link request delete error:', deleteError);
      reportError('[api] POST link-requests: 기존 요청 삭제 실패', deleteError, { route: 'link-requests' });
      return NextResponse.json({ error: 'Failed to create link request' }, { status: 500 });
    }

    const { error: insertError } = await supabase.from('participant_link_requests').insert({
      session_id: body.session_id,
      session_participant_id: participant.id,
      guest_participant_id: body.guest_participant_id,
    });
    if (insertError) {
      // 42501: 다른 세션의 게스트이거나 내 참가자 행이 아니라 INSERT 정책에 막힌 경우, 23503: 게스트가 그 사이 지워진 경우
      if (insertError.code === '42501' || insertError.code === '23503') {
        return NextResponse.json({ error: 'Guest not found in this session' }, { status: 404 });
      }
      console.error('Link request insert error:', insertError);
      reportError('[api] POST link-requests: 요청 생성 실패', insertError, { route: 'link-requests' });
      return NextResponse.json({ error: 'Failed to create link request' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Link request create error:', error);
    reportError('[api] POST link-requests: 예기치 못한 오류', error, { route: 'link-requests' });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
