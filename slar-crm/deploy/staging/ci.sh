#!/usr/bin/env bash
# Run only against the fresh containers created by this invocation.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
node_image=rscrm-verification:ci
postgres_image=postgres:16.16-bookworm
redis_image=redis:7.2.17-alpine

# Registry access is limited to building the locked tree and pulling dependencies.
docker build --target verification -f deploy/staging/Dockerfile -t "$node_image" .
docker build --target backend -f deploy/staging/Dockerfile -t rscrm-backend:ci .
docker build --target frontend -f deploy/staging/Dockerfile -t rscrm-frontend:ci .
docker pull "$postgres_image"
docker pull "$redis_image"

pg=''
redis=''
cleanup() {
  if [[ -n "$redis" ]]; then docker rm -fv "$redis" >/dev/null || true; fi
  if [[ -n "$pg" ]]; then docker rm -fv "$pg" >/dev/null || true; fi
}
trap cleanup EXIT

# All three processes share only the fresh PostgreSQL container's loopback namespace.
# The existing Jest setup and BullMQ tests require loopback database addresses.
pg=$(docker run -d --network none \
  -e POSTGRES_DB=rscrm_ci_test -e POSTGRES_USER=ci_test -e POSTGRES_PASSWORD=ci-db-only \
  "$postgres_image")
redis=$(docker run -d --network "container:$pg" "$redis_image" \
  redis-server --bind 127.0.0.1 --requirepass ci-redis-only --maxmemory-policy noeviction)

for attempt in {1..60}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U ci_test -d rscrm_ci_test >/dev/null 2>&1 &&
     docker exec -e REDISCLI_AUTH=ci-redis-only "$redis" redis-cli -h 127.0.0.1 ping | grep -qx PONG; then
    break
  fi
  if [[ "$attempt" -eq 60 ]]; then
    echo 'Isolated PostgreSQL or Redis did not start' >&2
    exit 1
  fi
  sleep 2
done

db_url=postgresql://ci_test:ci-db-only@127.0.0.1:5432/rscrm_ci_test
docker run --rm --network "container:$pg" \
  -e NODE_ENV=test -e DATABASE_URL="$db_url" -e TEST_DATABASE_URL="$db_url" \
  -e TEST_REDIS_URL=redis://:ci-redis-only@127.0.0.1:6379 -e TEST_MARKETING_QUEUE_PREFIX=rscrm-ci \
  -e AWS_EC2_METADATA_DISABLED=true -e MARKETING_DRY_RUN=true -e MARKETING_META_LIVE_ENABLED=false \
  -e MARKETING_META_MANUAL_PUBLISH_ENABLED=false \
  -e MARKETING_SCHEDULER_ENABLED=false -e MARKETING_EMAIL_ENABLED=false -e MARKETING_AI_ENABLED=false \
  "$node_image" node deploy/staging/verification/check.cjs
