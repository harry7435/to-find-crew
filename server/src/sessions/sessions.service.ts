import { HttpException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type SessionRole = 'creator' | 'organizer' | 'participant';

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 내가 만들었거나, 운영진 또는 참가자로 들어간 세션 목록.
   * Prisma는 RLS를 우회하므로 이 where 절이 유일한 접근 제어다. 반드시 userId 조건 안에서만 조회한다.
   * users는 id, name만 select한다(email/phone 등은 컬럼 권한으로 막아둔 정보다).
   */
  async findMine(userId: string) {
    const rows = await this.prisma.badminton_sessions.findMany({
      where: {
        OR: [
          { creator_id: userId },
          { session_organizers: { some: { user_id: userId } } },
          { session_participants: { some: { user_id: userId } } },
        ],
      },
      orderBy: { session_date: 'desc' },
      include: {
        creator: { select: { id: true, name: true } },
        session_participants: { select: { id: true } },
        guest_participants: { select: { id: true } },
        // 내가 운영진인지 판별하는 용도로만 쓰고 응답에서는 뺀다.
        session_organizers: { where: { user_id: userId }, select: { id: true } },
      },
    });

    return rows.map(({ access_code, session_organizers, ...session }) => {
      const role: SessionRole =
        session.creator_id === userId ? 'creator' : session_organizers.length > 0 ? 'organizer' : 'participant';
      return {
        ...session,
        // 접근 코드(참가 초대용 비밀)는 생성자/운영진에게만 내려준다.
        ...(role === 'participant' ? {} : { access_code }),
        participant_count: session.session_participants.length + session.guest_participants.length,
        role,
      };
    });
  }

  /**
   * 내 참가를 취소한다. 삭제는 반드시 userId 조건 안에서만 한다(RLS의 "본인 행만 삭제"를 대신한다).
   */
  async leave(userId: string, sessionId: string): Promise<void> {
    const session = await this.prisma.badminton_sessions.findUnique({
      where: { id: sessionId },
      select: { creator_id: true, status: true },
    });
    if (!session) throw new HttpException({ error: 'Session not found' }, 404);
    if (session.creator_id === userId) {
      throw new HttpException({ error: 'Creator cannot leave the session' }, 400);
    }
    if (session.status === 'completed') {
      throw new HttpException({ error: 'Cannot leave a completed session' }, 400);
    }

    const participant = await this.prisma.session_participants.findUnique({
      where: { session_id_user_id: { session_id: sessionId, user_id: userId } },
      select: { id: true },
    });
    if (!participant) {
      throw new HttpException({ error: 'You are not a participant of this session' }, 400);
    }

    // 게임 중이거나 대기열에 있는 참가자가 빠지면 그 게임에 "알 수 없음" 선수가 남는다.
    // 저장된 player_status는 동시 조작으로 어긋날 수 있어 실제 게임(board_games) 기준으로 판단한다.
    const activeGame = await this.prisma.board_games.findFirst({
      where: {
        session_id: sessionId,
        status: { in: ['queued', 'playing'] },
        player_ids: { has: participant.id },
      },
      select: { id: true },
    });
    if (activeGame) {
      throw new HttpException({ error: 'Cannot leave while playing or queued', code: 'IN_GAME' }, 400);
    }

    // 참가 행만 지워지고 운영진 자격이 남으면 "유령 운영진"이 되므로 둘을 한 트랜잭션으로 지운다.
    const mine = { session_id: sessionId, user_id: userId };
    await this.prisma.$transaction([
      this.prisma.session_organizers.deleteMany({ where: mine }),
      this.prisma.session_participants.deleteMany({ where: mine }),
    ]);
  }
}
