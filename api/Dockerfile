# 빌드 컨텍스트는 api/ 이다: docker build -t api ./api
# 컨테이너에서는 루트 워크스페이스와 무관하게 api/ 만 단독 설치한다(락파일 없이 package.json 기준).
FROM node:26-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.3 --activate \
  && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package.json ./
RUN pnpm install --ignore-workspace
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
# prisma generate는 DB 연결 없이 동작하지만 schema의 env()가 비어 있으면 실패할 수 있어 더미 값을 둔다.
RUN DATABASE_URL=postgresql://x:x@localhost:5432/x DIRECT_URL=postgresql://x:x@localhost:5432/x pnpm run build
# 주의: `pnpm prune --prod`는 생성된 Prisma Client가 든 가상 스토어 경로를 바꿔 깨뜨릴 수 있어 쓰지 않았다(이미지가 조금 커짐).

FROM base AS runtime
ENV NODE_ENV=production PORT=4000
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
