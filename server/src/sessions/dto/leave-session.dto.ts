import { IsUUID } from 'class-validator';

export class LeaveSessionDto {
  @IsUUID(undefined, { message: 'Session ID is required' })
  session_id!: string;
}
