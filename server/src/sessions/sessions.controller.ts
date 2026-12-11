import { Controller, Get, HttpException, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthedUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { reportError } from '../monitoring';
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
}
