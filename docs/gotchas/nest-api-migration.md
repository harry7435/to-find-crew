# Next API → Nest(`server/`) 점진 이관 규칙

Next API routes를 하나씩 `server/`(NestJS + Prisma)로 옮기는 중이다. Supabase는 당분간 DB와 Auth로 그대로 쓴다.
라우트 하나를 옮길 때마다 아래를 모두 지킨다. 1단계(`my-sessions`)에서 실제로 밟은 함정들이다.

## 폴더 이름: 레포 루트에 `api/`를 만들지 않는다

- Vercel은 레포 루트의 `api/` 폴더를 **Vercel Serverless Functions**로 보고, 그 안의 `.ts`를 Next 빌드와 따로
  컴파일한다. Nest 서버를 `api/`에 두었을 때 Prisma Client가 생성되지 않은 상태로 타입 검사가 돌아 Preview 배포가
  실패했다(PR #20). 그래서 Nest 서버는 `server/`에 둔다. 루트에 다른 백엔드 폴더를 만들 때도 `api`라는 이름은 피한다.

## 라우팅: rewrite는 `beforeFiles`에 둔다

- `next.config.ts`의 `rewrites()`는 `NEST_API_URL`이 있을 때만 Nest로 넘긴다. 이 env가 롤백 스위치다(비우면 기존
  Next 라우트가 응답한다). 그래서 롤백 기간 동안 기존 `route.ts`를 지우지 않는다.
- `rewrites()`는 **빌드 시점**에 평가된다. Vercel에서 `NEST_API_URL`을 넣거나 지운 뒤에는 **재배포해야** 적용된다.
  env만 바꾸고 기다리면 롤백이 안 된 상태로 남는다.
- `vercel.json`의 `installCommand`(`--filter to-find-crew`)는 Vercel이 루트 Next 앱만 설치하게 한다. 지우면
  `pnpm-workspace.yaml` 때문에 `server/`의 의존성(Prisma, Nest)까지 Vercel 빌드에 설치된다.
- `rewrites()`가 **배열**을 반환하면 `afterFiles`로 처리되어, 같은 경로의 `route.ts`가 먼저 응답하고 rewrite는 조용히
  무시된다. 에러도 없다. 반드시 `{ beforeFiles: [...] }`에 넣는다.
- **서버 PR을 먼저 머지·배포하고, rewrite와 `apiFetch` 전환은 다음 PR로 머지한다.** 한 PR로 합치면 Vercel과 EC2 배포가
  동시에 시작돼, Vercel이 먼저 끝나는 동안 새 경로가 Nest에서 404가 난다.
- 확인은 응답 헤더 `X-Served-By: nest`로 한다(Nest가 모든 응답에 붙인다). Network 탭의 URL은 rewrite여도 그대로라
  출처를 알 수 없다.

## 인증: 클라이언트는 `apiFetch`로 부른다

- Nest 가드는 토큰을 **검증만** 하고 갱신하지 않는다. 갱신하면 refresh token이 회전되는데, Nest는 새 쿠키를 rewrite
  너머 브라우저에 돌려줄 수 없어서 로그아웃을 일으킬 수 있다.
- 기존 Next 라우트는 서버에서 만료 토큰을 갱신해 줬기 때문에, 쿠키만 믿으면 탭을 오래 열어둔 사용자에게 401이 난다.
- 그래서 옮긴 라우트를 부르는 클라이언트 코드는 `fetch` 대신 `src/lib/api-fetch.ts`의 `apiFetch`를 쓴다.
  `getSession()`으로 갱신된 토큰을 `Authorization: Bearer`로 보낸다. 기존 Next 라우트는 이 헤더를 무시하므로
  롤백해도 동작한다.
- `getClaims()`는 만료 토큰에 error를 돌려주지 않고 throw하기도 한다. 가드는 이걸 잡아서 401로 바꾼다(안 잡으면 500).

## 권한: Prisma는 RLS를 우회한다

- Prisma는 `postgres` 권한으로 붙으므로 RLS도, `users`의 컬럼 단위 GRANT도 적용되지 않는다. 접근 제어는
  **서비스 코드의 where 절이 전부**다. 옮기기 전에 해당 테이블의 RLS 정책(`pg_policies`)을 읽고 같은 조건을 코드로 옮긴다.
- `users`에서는 `email`/`phone`/`provider`를 select하지 않는다(`users-table-column-grants.md`).
- 세션 행을 돌려주는 라우트는 `access_code`를 운영진(생성자/운영진)에게만 남긴다(`session-access-code.md`).
- 500 응답 본문에 원본 에러 메시지를 넣지 않는다. Prisma 메시지에는 쿼리 정보가 섞일 수 있다.
- 가드는 토큰 문제(만료, 형식, 서명)만 401로 바꾸고, Supabase Auth 장애는 Sentry에 남긴 뒤 503으로 돌려준다.
  `getClaims`는 HS256 키나 JWKS에 없는 kid면 Auth를 네트워크로 부르기 때문에, 전부 401로 바꾸면 장애가 "로그아웃됨"으로 가려진다.
- PostgREST와 달리 Prisma `findMany`에는 기본 1000행 상한이 없다. 목록이 커질 수 있는 라우트는 `take`로 직접 제한한다.

## 응답 모양

- 기존 라우트와 JSON 모양을 맞춘다. 차이 하나는 알고 간다: 날짜가 PostgREST의 `+00:00`(마이크로초) 대신
  `.000Z`로 직렬화된다. 같은 시각으로 파싱되지만 문자열 비교하는 코드가 있으면 깨진다.
- Nest의 POST 기본 상태 코드는 201이다. 기존 라우트가 200이면 `@HttpCode(200)`을 붙인다.
- 에러 본문은 `{ error: string }`을 유지한다. DTO 검증 실패도 `main.ts`의 `exceptionFactory`가 이 모양으로 바꾼다.
- Express 기본 ETag/`X-Powered-By`는 끄고 `Cache-Control: no-store`를 붙인다(`server/src/main.ts`).

## Prisma와 env

- 스키마의 주인은 계속 `supabase-schema.sql`이다. `prisma migrate`는 쓰지 않는다. DB 스키마를 바꾼 뒤에는
  `pnpm --filter server prisma:pull`로 introspect해서 `server/prisma/schema.prisma`를 갱신한다.
- `server/.env`의 pooler 사용자 이름은 `postgres`가 아니라 `postgres.<project-ref>`다. 틀리면 비밀번호가 맞아도
  `P1000`(인증 실패)이 난다. 값은 Supabase Connect → ORMs → Prisma에서 복사한다.
- 예시 파일이 `server/env.example`인 이유: 루트 `.gitignore`의 `.env*`가 `.env.example`도 무시한다.
- DB가 Nano(최대 커넥션 약 60)라 `connection_limit=5`로 둔다. Nest 인스턴스를 늘리면 곱해서 계산한다.

## 운영 배포 (AWS EC2)

`api.to-find-crew.kr`은 AWS `to-find-crew` 계정(ap-southeast-1)의 EC2 한 대(t4g.micro, arm64)에서 돈다.
Caddy(80/443, Let's Encrypt) → Nest 컨테이너(`127.0.0.1:4000`) 구조이고, 설정은 `server/deploy/`에 있다.
SSH 포트는 열지 않았다. 서버 접속은 콘솔 EC2 → 인스턴스 → 연결 → **Session Manager**로 한다.

### 새 버전 배포 (자동)

`main`에 `server/**`, `pnpm-lock.yaml`, `.github/workflows/server-deploy.yml` 변경이 들어오면 GitHub Actions
`server-deploy`가 배포한다. PR 단계에서는 `server-ci`가 lint·typecheck·build와 이미지 빌드(push 없음)를 확인한다.

1. arm64 러너(`ubuntu-24.04-arm`, public 레포라 무료)에서 이미지를 빌드해 ECR에 커밋 short SHA(7자리) 태그로 push한다.
   ECR이 Immutable이라 같은 태그가 이미 있으면(재실행) 빌드를 건너뛴다.
2. SSM Run Command로 서버에 레포의 `server/deploy/run.sh`를 `/usr/local/bin/run-server`로 설치하고 `run-server <TAG>`를
   실행한다. 서버 스크립트는 매 배포마다 레포 것으로 덮어쓰므로 서버에서 직접 고치지 않는다.
3. 서버 출력(`health: healthy`)과 SSM 상태가 `Success`인지 보고, 마지막으로 `https://api.to-find-crew.kr/health`를 확인한다.
4. 라우트를 새로 옮긴 배포라면 운영 Network 탭에서 그 라우트 응답에 `x-served-by: nest`가 있는지 사람이 본다.

AWS 인증은 GitHub OIDC로 IAM 역할 `to-find-crew-github-deploy`를 맡는다(저장된 액세스 키 없음). 신뢰 정책은 이 레포의
`main` 브랜치만 허용하고, 권한(인라인 `deploy-server`)은 ECR `to-find-crew-server` push와 이 인스턴스 한 대에
`AWS-RunShellScript`를 보내고 결과를 읽는 것뿐이다. 다른 브랜치에서는 배포 워크플로가 역할을 맡지 못한다.

### 수동 배포·롤백

- Actions → `server-deploy` → Run workflow. `tag`를 비우면 선택한 커밋을 빌드해 배포하고, `tag`에 이전 태그를 넣으면
  빌드 없이 그 이미지로 되돌린다. ECR 수명 주기 정책이 최근 10개 태그를 남긴다.
- Actions를 못 쓸 때: Session Manager 세션에서 `sudo run-server <TAG>`.
- Nest 자체를 끊을 때: Vercel Production에서 `NEST_API_URL`을 지우고 재배포하거나, Deployments에서 직전 배포를 Instant
  Rollback한다. 기존 Next 라우트가 다시 응답한다.
- 로컬에서 이미지를 직접 올려야 하면 `--provenance=false --platform linux/arm64`로 빌드한다. 빠뜨리면 태그 없는
  attestation 항목이 같이 올라가 ECR 목록과 수명 주기 개수 계산이 어긋난다. zsh에서는 `$REPO:a66a160`의 `:a`가 경로
  수정자로 해석되므로 `${REPO}:${TAG}`로 쓴다.

### env 바꾸기

- 서버 env는 Parameter Store `/to-find-crew/server/*`에 있다(`DATABASE_URL`만 SecureString). 값을 바꾼 뒤
  현재 태그로 다시 배포해야(Run workflow에 현재 `tag`, 또는 `sudo run-server <현재 TAG>`) 컨테이너에 반영된다. EC2 역할은 이 경로만 읽을 수 있다.
- Vercel env(`NEST_API_URL` 등)는 **저장한 뒤에** Redeploy한다. 저장 전에 누른 재배포에는 반영되지 않는다(실제로 한 번
  rewrite가 안 켜진 Preview를 보고 헤맸다).

### 로그

- Nest: `sudo docker logs --tail 200 -f to-find-crew-server`. Nest는 시작 로그와 에러만 남기고 요청별 로그는 없다.
  5xx·예외는 Sentry(`SENTRY_DSN`)로도 간다.
- 요청별 기록(경로, 상태, 지연 시간)은 Caddy 접근 로그로 본다: `sudo docker logs --tail 200 -f caddy`.
- 두 컨테이너 모두 Docker 로그가 10MB × 3개로 돌아가며, 서버 밖으로 보내지 않는다(CloudWatch Logs 미사용).

### Preview에서 로그인해 검증하려면

`AuthContext`의 OAuth `redirectTo`가 `NEXT_PUBLIC_APP_URL` 기준이라, 그대로 두면 Preview에서 로그인해도 운영 주소로
돌아간다. 운영 화면은 정상으로 보여서 Preview를 검증했다고 착각하기 쉽다. Preview에서 로그인하려면 Vercel에
브랜치 전용(Preview + 해당 브랜치) `NEXT_PUBLIC_APP_URL`을 그 브랜치 주소로 넣고, Supabase Redirect URLs에
`https://*-harry7435s-projects.vercel.app/**`가 있어야 한다. 로그인 없이도 rewrite 여부는 Preview에서
`fetch('/api/...')`의 `x-served-by` 헤더(401이어도 붙는다)로 확인할 수 있다.

### 알려진 문제

- 로컬 CLI가 `aws login`으로 받는 `AccountFullAccessRole`(`account-access.amazonaws.com` 서비스가 발급하는 역할)로는
  `aws ssm send-command`가 서버에 닿기 전에 `StatusDetails: AccessDenied`로 실패한다. IAM 시뮬레이션은 허용이고, 조직
  RCP(데이터 경계 기본 정책)에는 SSM이 대상에 없다. 일반 IAM 역할(`to-find-crew-github-deploy`)로 보내면 같은 명령이
  성공하므로 이 신원 쪽 문제로 보고 더 파지 않았다. 대화형 Session Manager는 정상이다.
