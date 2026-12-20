#!/usr/bin/env bash
# Runs against a NEW isolated Compose project; never run on a production instance.
# Requires Docker Compose, curl, jq, openssl, and Node 22+ on the host.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e local/course-schema.sql ]] || { echo "Refusing to overwrite your local/course-schema.sql"; exit 1; }
for program in docker curl jq openssl node npm; do command -v "$program" >/dev/null; done
docker info >/dev/null
export DB_PASSWORD="$(openssl rand -hex 24)" MYSQL_ROOT_PASSWORD="$(openssl rand -hex 24)" JWT_SECRET="$(openssl rand -hex 32)"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  printf '::add-mask::%s\n' "$DB_PASSWORD" "$MYSQL_ROOT_PASSWORD" "$JWT_SECRET"
fi
project="souqhub-verify-$(openssl rand -hex 5)"
override="$(mktemp)"
mkdir -p local
cp backend/test/fixtures/course-schema.sql local/course-schema.sql
cat > "$override" <<'YAML'
services:
  mysql:
    ports: ["127.0.0.1:13306:3306"]
  redis:
    ports: ["127.0.0.1:16379:6379"]
YAML
compose(){ docker compose -p "$project" -f compose.search.yml -f compose.full.yml -f "$override" "$@"; }
cleanup() {
  if [[ ${1:-0} != 0 ]]; then compose ps --all || true; compose logs --no-color --tail=100 || true; fi
  compose down --volumes --remove-orphans || true
  rm -f "$override" local/course-schema.sql
}
trap 'cleanup $?' EXIT
# Compose healthchecks, versions, backend/frontend startup.
compose config --quiet
compose build
# Free only unused Docker build cache on the disposable GitHub-hosted runner.
# The locally built images remain available; never prune a developer's cache.
if [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]; then
  docker builder prune --force
  df -h /
fi
compose up -d --wait --wait-timeout 600
for url in http://127.0.0.1:4000/health/db http://127.0.0.1:4000/health/search http://127.0.0.1:3000/ http://127.0.0.1:5601/api/status; do
  curl --fail --silent --show-error --retry 40 --retry-connrefused --retry-delay 3 "$url" >/dev/null
done
# The container healthcheck can see an available subcomponent before Kibana's
# *overall* status becomes available. Wait for the exact status used in the assertion.
for ((i=0;i<90;i++)); do
  if curl -fsS http://127.0.0.1:5601/api/status | jq -e '.version.number == "9.3.3" and .status.overall.level == "available"' >/dev/null; then break; fi
  if ((i==89)); then echo "Kibana overall readiness timed out"; curl -fsS http://127.0.0.1:5601/api/status | jq '{version: .version.number, overall: .status.overall}' || true; exit 1; fi
  sleep 2
done
curl -fsS http://127.0.0.1:9200/ | jq -e '.version.number == "9.3.3"' >/dev/null
curl -fsS http://127.0.0.1:5601/api/status | jq -e '.version.number == "9.3.3" and .status.overall.level == "available"' >/dev/null
echo "PASS six-service Compose startup, Elasticsearch/Kibana versions, service health"
compose exec -T backend node --import tsx src/search/reindex.ts
curl -fsS http://127.0.0.1:3000/api/catalog/products | jq -e '.items | type == "array"' >/dev/null
curl -fsS http://127.0.0.1:3000/api/catalog/search?q=test | jq -e '.items | type == "array"' >/dev/null
curl -fsS http://127.0.0.1:4000/api/openapi.json | jq -e '.openapi' >/dev/null
curl -fsS http://127.0.0.1:4000/api/docs | grep -q 'SwaggerUIBundle'
echo "PASS frontend proxy, real Elasticsearch search, OpenAPI"
# The test databases are deliberately separate from Compose's normal shopdb.
mysql_root(){ compose exec -T -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql mysql -u root "$@"; }
for name in souqhub_stage4_test souqhub_stage3_test; do
  mysql_root -e "CREATE DATABASE \`$name\`; GRANT ALL PRIVILEGES ON \`$name\`.* TO 'souqhub'@'%';"
  mysql_root "$name" < backend/test/fixtures/course-schema.sql
  for migration in add_store_description_and_status create_users create_customer_addresses create_search_sync_queue create_checkout_order_details create_admin_panel add_final_review_fields create_order_status_counts; do
    mysql_root "$name" < "backend/sql/migrations/$migration.sql"
  done
done
export DB_HOST=127.0.0.1 DB_PORT=13306 DB_NAME=souqhub_stage4_test DB_USER=souqhub
export REDIS_URL=redis://127.0.0.1:16379/15 ELASTICSEARCH_URL=http://127.0.0.1:9200
export ELASTICSEARCH_PRODUCT_ALIAS=souqhub-test-products ELASTICSEARCH_LOG_STREAM=souqhub-test-logs
(
  cd backend
  npm ci
  npx prisma generate
  npx tsc --noEmit
  npm test
  node --import tsx --test test/journey.integration.ts
  node --import tsx --test test/finalReview.integration.ts
  node --import tsx --test test/orderStatusCounts.integration.ts
)
# Verify the normal stack's log stream and import the real dashboard into Kibana.
for ((i=0;i<30;i++)); do
  if curl -fsS http://127.0.0.1:9200/_data_stream/souqhub-logs >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS -X POST http://127.0.0.1:9200/souqhub-logs/_refresh >/dev/null
curl -fsS http://127.0.0.1:9200/souqhub-logs/_count | jq -e '.count>0' >/dev/null
curl -fsS -X POST 'http://127.0.0.1:5601/api/saved_objects/_import?overwrite=true' -H 'kbn-xsrf: souqhub-verify' -F file=@docs/kibana/souqhub-monitoring.ndjson | tee /tmp/souqhub-kibana-import.json | jq -e '.success == true and (.successCount >= 12)' >/dev/null
curl -fsS 'http://127.0.0.1:5601/api/saved_objects/dashboard/souqhub-monitoring' -H 'kbn-xsrf: souqhub-verify' | jq -e '.attributes.title == "SouqHub platform monitoring"' >/dev/null
echo "PASS Kibana dashboard import, saved object and real API log stream"
# Stage 3's existing integration expects an externally listening API on port 4000.
# Stop only this project's backend to free its port and target the disposable schema.
compose stop backend
(
  cd backend
  export DB_NAME=souqhub_stage3_test REDIS_URL=redis://127.0.0.1:16379/14
  export TEST_API_URL=http://127.0.0.1:4000 ELASTICSEARCH_LOG_STREAM=souqhub-stage3-test-logs ELASTICSEARCH_PRODUCT_ALIAS=souqhub-stage3-test-products
  node --import tsx src/search/reindex.ts
  node --import tsx src/server.ts > /tmp/souqhub-stage3-api.log 2>&1 & server=$!
  trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
  curl -fsS --retry 30 --retry-connrefused --retry-delay 1 http://127.0.0.1:4000/health/db
  node --import tsx --test test/checkout.integration.ts
)
echo "PASS complete Compose integration verification"
