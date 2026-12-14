#!/bin/bash
# EC2에서 Nest 컨테이너를 (재)시작한다. 서버에는 /usr/local/bin/run-server로 설치돼 있다.
# - 평소에는 GitHub Actions(server-deploy)가 매 배포마다 이 파일로 run-server를 덮어쓰고 SSM으로 실행한다.
# - 수동 실행(Session Manager 세션): sudo run-server <이미지 태그>    예) sudo run-server a66a160
#
# - env는 Parameter Store(/to-find-crew/server/*)에서 읽어 root만 읽을 수 있는 파일로 둔다.
#   이미지에도, 이 스크립트에도 비밀값을 넣지 않는다. 인스턴스 역할(to-find-crew-server-ec2)이 읽기 권한을 가진다.
# - 포트는 127.0.0.1에만 연다. 외부 요청은 같은 서버의 Caddy(80/443)가 받아 넘긴다.
# - 롤백은 이전 태그로 다시 실행하면 된다. ECR 수명 주기 정책이 최근 10개를 남긴다.
set -euo pipefail

TAG="${1:?사용법: sudo run-server <이미지 태그>}"
REGION=ap-southeast-1
REGISTRY=287858243424.dkr.ecr.${REGION}.amazonaws.com
IMAGE="${REGISTRY}/to-find-crew-server:${TAG}"
NAME=to-find-crew-server
ENV_DIR=/etc/to-find-crew
ENV_FILE=${ENV_DIR}/server.env

install -d -m 700 "$ENV_DIR"
# 이름의 마지막 경로 조각을 변수 이름으로 쓴다: /to-find-crew/server/DATABASE_URL -> DATABASE_URL
aws ssm get-parameters-by-path --region "$REGION" --path /to-find-crew/server --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text \
  | awk -F'\t' '{ n = $1; sub(/.*\//, "", n); print n "=" $2 }' > "${ENV_FILE}.tmp"
chmod 600 "${ENV_FILE}.tmp"
mv "${ENV_FILE}.tmp" "$ENV_FILE"
grep -q '^DATABASE_URL=' "$ENV_FILE" || { echo "DATABASE_URL을 Parameter Store에서 읽지 못했다" >&2; exit 1; }

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY"
docker pull "$IMAGE"

docker rm -f "$NAME" 2>/dev/null || true
docker run -d --name "$NAME" --restart unless-stopped \
  --env-file "$ENV_FILE" \
  -p 127.0.0.1:4000:4000 \
  --log-opt max-size=10m --log-opt max-file=3 \
  "$IMAGE"

# 이미지 HEALTHCHECK(start-period 15s)가 healthy가 될 때까지 최대 60초 기다린다.
for _ in $(seq 1 30); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$NAME")
  [ "$status" = healthy ] && break
  [ "$status" = unhealthy ] && break
  sleep 2
done
echo "health: $status"
curl -fsS -i http://127.0.0.1:4000/health | head -5 || true
docker image prune -f >/dev/null
[ "$status" = healthy ] || { docker logs --tail 50 "$NAME"; exit 1; }
