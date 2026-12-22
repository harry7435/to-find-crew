import './instrument';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // 이관 중에는 같은 경로를 Next와 Nest가 모두 가지고 있어서, 응답이 어디서 왔는지 Network 탭에서 구분할 수 있게 표시한다.
  app.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader('X-Served-By', 'nest');
    // 사용자별 인증 응답이라 어떤 캐시에도 남기지 않는다(기존 Next 라우트와 같은 동작).
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // Express 기본값: 응답마다 ETag를 붙여 304를 돌려주고, X-Powered-By로 서버 스택을 드러낸다. 둘 다 끈다.
  const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void };
  express.set('etag', false);
  express.set('x-powered-by', false);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      // Nest 기본 모양({ statusCode, message: [], error }) 대신 기존 Next 라우트의 { error: string }을 유지한다.
      exceptionFactory: (errors) => {
        const message = Object.values(errors[0]?.constraints ?? {})[0] ?? 'Invalid request';
        return new HttpException({ error: message }, 400);
      },
    }),
  );
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 4000, '0.0.0.0');
}

void bootstrap();
