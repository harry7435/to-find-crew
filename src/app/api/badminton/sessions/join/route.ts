import { createServerClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';
import { reportError } from '@/lib/monitoring';

interface JoinSessionRequest {
  access_code: string;
  /** 참가하면서 "운영진이 등록한 이 명단이 나"라고 연결 요청을 남길 게스트 id(선택). 합치기는 운영진 승인. */
  link_guest_participant_id?: string;
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();

    // 사용자 인증 확인
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body: JoinSessionRequest = await request.json();

    // 입력 검증
    if (!body.access_code) {
      return NextResponse.json({ error: 'Access code is required' }, { status: 400 });
    }

    // 세션 조회
    const { data: session, error: sessionError } = await supabase
      .from('badminton_sessions')
      .select(
        `
        *,
        session_participants(id, user_id)
      `,
      )
      .eq('access_code', body.access_code.toUpperCase())
      .single();

    if (sessionError || !session) {
      return NextResponse.json({ error: 'Invalid access code' }, { status: 404 });
    }

    // 세션 상태 확인
    if (session.status === 'completed') {
      return NextResponse.json({ error: 'Session has ended' }, { status: 400 });
    }

    // 이미 참가했는지 확인
    const isAlreadyParticipant = session.session_participants.some(
      (participant: { user_id: string }) => participant.user_id === user.id,
    );

    if (isAlreadyParticipant) {
      // 이미 가입한 경우 해당 세션 정보 반환
      return NextResponse.json({
        success: true,
        already_joined: true,
        session: {
          id: session.id,
          name: session.name,
          venue_name: session.venue_name,
          session_date: session.session_date,
        },
      });
    }

    // 최대 참가자 수 확인
    if (session.session_participants.length >= session.max_participants) {
      return NextResponse.json({ error: 'Session is full' }, { status: 400 });
    }

    // 세션 참가
    const { data: joined, error: joinError } = await supabase
      .from('session_participants')
      .insert([
        {
          session_id: session.id,
          user_id: user.id,
        },
      ])
      .select('id')
      .single();

    if (joinError || !joined) {
      console.error('Join session error:', joinError);
      reportError('[api] POST /api/badminton/sessions/join: Failed to join session', joinError, {
        route: '/api/badminton/sessions/join',
      });
      return NextResponse.json({ error: 'Failed to join session' }, { status: 500 });
    }

    // 연결 요청은 참가 행이 있어야 남길 수 있어 참가 직후에 넣는다. 실패해도 참가는 끝났으므로 성공으로 돌려주고 표시만 한다.
    // 권한(내 참가 행 + 같은 세션의 게스트)은 participant_link_requests의 INSERT 정책이 확인한다.
    let linkRequestFailed = false;
    if (body.link_guest_participant_id) {
      const { error: linkError } = await supabase.from('participant_link_requests').insert({
        session_id: session.id,
        session_participant_id: joined.id,
        guest_participant_id: body.link_guest_participant_id,
      });
      if (linkError) {
        linkRequestFailed = true;
        // 42501(정책 거부: 다른 세션의 게스트), 23503(게스트가 그 사이 삭제됨)은 사용자 쪽 상황이라 보고하지 않는다.
        if (linkError.code !== '42501' && linkError.code !== '23503') {
          console.error('Link request insert error:', linkError);
          reportError('[api] POST /api/badminton/sessions/join: Failed to create link request', linkError, {
            route: '/api/badminton/sessions/join',
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      ...(linkRequestFailed ? { link_request_failed: true } : {}),
      session: {
        id: session.id,
        name: session.name,
        venue_name: session.venue_name,
        session_date: session.session_date,
      },
    });
  } catch (error) {
    console.error('Join session error:', error);
    reportError('[api] POST /api/badminton/sessions/join: Internal server error', error, {
      route: '/api/badminton/sessions/join',
    });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
