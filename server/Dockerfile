# 빌드 컨텍스트는 레포 루트다(루트 pnpm-lock.yaml을 쓰기 때문):
#   docker build -f server/Dockerfile -t to-find-crew-api .
#   (다른 아키텍처용으로 빌드할 때) docker buildx build --platform linux/amd64 -f server/Dockerfile -t to-find-crew-api .
# 실행: docker run -p 4000:4000 -e DATABASE_URL=... -e SUPABASE_URL=... -e SUPABASE_ANON_KEY=... to-find-crew-api
# DIRECT_URL은 prisma db pull 같은 CLI 전용이라 런타임에는 필요 없다. PORT는 플랫폼이 주입하면 그 값을 쓴다(Render 등).
# 시크릿은 이미지에 넣지 않고 실행 시 env로만 받는다.
# Render는 Docker HEALTHCHECK를 쓰지 않으므로 대시보드의 Health Check Path를 /health로 지정한다.
FROM node:26-slim AS base
# Prisma 엔진이 libssl(openssl 3)을 동적 링크하므로 slim 이미지에 openssl을 넣는다.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS build
# Node 26 이미지에는 corepack이 없어 npm으로 pnpm 버전을 고정해 설치한다(runtime 단계에는 넣지 않는다).
RUN npm install -g pnpm@9.15.3
WORKDIR /repo

# 락파일로 server 패키지(와 그 의존성)만 설치한다. 루트 package.json/워크스페이스 정의는 일부러 복사하지 않고
# server만 담은 워크스페이스를 새로 만든다. 루트(Next 앱)를 워크스페이스에 두면 `--filter`를 줘도 pnpm이
# Next 의존성까지 설치/deploy해서 이미지가 1.7GB로 불었다. 락파일의 불필요한 importer는 --frozen-lockfile이 허용한다.
COPY pnpm-lock.yaml ./
COPY server/package.json ./server/package.json
RUN printf 'packages:\n  - server\n' > pnpm-workspace.yaml \
  && pnpm install --frozen-lockfile
COPY server/tsconfig.json server/tsconfig.build.json ./server/
COPY server/prisma ./server/prisma
COPY server/src ./server/src
# prisma generate는 DB 연결 없이 동작하지만 schema의 env()가 비어 있으면 실패할 수 있어 더미 값을 둔다.
ENV DATABASE_URL=postgresql://x:x@localhost:5432/x DIRECT_URL=postgresql://x:x@localhost:5432/x
RUN pnpm --filter server run build
# 운영 의존성만 담은 배포 디렉터리를 만든다.
RUN pnpm --filter server deploy --prod /out
# deploy 결과에는 prisma CLI(devDependency)와 생성된 Client가 없다. build 단계의 CLI로 /out의 schema를 대상으로
# generate하면 /out의 @prisma/client 옆에 Client와 현재 플랫폼(arm64/amd64 + openssl 3)용 엔진이 만들어진다.
# schema 경로를 /repo 쪽으로 주면 /repo에만 생성되니 반드시 /out 것을 가리킨다. binaryTargets는 기본(native)이면 충분하다.
RUN cd /out && /repo/server/node_modules/.bin/prisma generate --schema=/out/prisma/schema.prisma

FROM base AS runtime
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/package.json ./package.json
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
