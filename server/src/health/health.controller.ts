import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  // DB를 건드리지 않는다. 컨테이너 헬스체크가 풀 커넥션을 쓰지 않게 하려는 의도다.
  @Get()
  check() {
    return { status: 'ok' };
  }
}
