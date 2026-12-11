import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// 연결은 첫 쿼리 때 맺는다. 부팅 시 $connect를 하면 DB 장애가 /health까지 막기 때문이다.
// 풀 크기는 DATABASE_URL의 connection_limit으로 조절한다.
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
