import { Injectable } from '@nestjs/common';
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
}
