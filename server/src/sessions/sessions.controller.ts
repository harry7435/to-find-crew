import { Body, Controller, Get, HttpCode, HttpException, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthedUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { reportError } from '../monitoring';
import { LeaveSessionDto } from './dto/leave-session.dto';
import { SessionsService } from './sessions.service';

@Controller('api/badminton/sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get('my-sessions')
  @UseGuards(SupabaseAuthGuard)
  async mySessions(@CurrentUser() user: AuthedUser) {
    try {
      return { sessions: await this.sessions.findMine(user.userId) };
    } catch (error) {
      console.error('My sessions fetch error:', error);
      reportError('[api] GET /api/badminton/sessions/my-sessions: Failed to fetch sessions', error, {
        route: '/api/badminton/sessions/my-sessions',
      });
      // Prisma 에러 메시지에는 쿼리 정보가 섞일 수 있어 그대로 내보내지 않는다.
      throw new HttpException({ error: 'Failed to fetch sessions' }, 500);
    }
  }

  @Post('leave')
  @HttpCode(200) // Nest의 POST 기본값은 201이라 기존 라우트와 맞춘다.
  @UseGuards(SupabaseAuthGuard)
  async leave(@CurrentUser() user: AuthedUser, @Body() body: LeaveSessionDto) {
    try {
      await this.sessions.leave(user.userId, body.session_id);
      return { success: true, message: 'Successfully left the session' };
    } catch (error) {
      // 서비스가 의도해서 던진 4xx는 그대로 내보내고, 예상 밖의 실패만 보고한다.
      if (error instanceof HttpException) throw error;
      console.error('Leave session error:', error);
      reportError('[api] POST /api/badminton/sessions/leave: Failed to leave session', error, {
        route: '/api/badminton/sessions/leave',
        sessionId: body.session_id,
      });
      throw new HttpException({ error: 'Failed to leave session' }, 500);
    }
  }
}
