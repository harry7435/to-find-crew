import { Module } from '@nestjs/common';
import { SupabaseAuthModule } from '../auth/supabase-auth.module';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';

@Module({
  imports: [SupabaseAuthModule],
  controllers: [SessionsController],
  providers: [SessionsService],
})
export class SessionsModule {}
