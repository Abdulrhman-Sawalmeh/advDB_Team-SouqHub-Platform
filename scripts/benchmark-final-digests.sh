#!/usr/bin/env bash
# Final representative read workload including transaction-maintained status summary.
# Resets performance_schema digests, so only run against a disposable local server.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DB_HOST:=127.0.0.1}" "${DB_PORT:=3306}" "${DB_NAME:?Set DB_NAME}" "${DB_USER:?Set DB_USER}" "${MYSQL_BIN:=mysql}" "${BENCHMARK_OUTPUT:?Set BENCHMARK_OUTPUT}"
[[ "$DB_HOST" == 127.0.0.1 || "$DB_HOST" == localhost ]]
[[ "$DB_NAME" =~ ^souqhub_benchmark_test(_[a-zA-Z0-9]+)*$ ]]
mkdir -p "$BENCHMARK_OUTPUT"
out="$(cd "$BENCHMARK_OUTPUT" && pwd)"
sql(){ "$MYSQL_BIN" --protocol=TCP -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" --batch --raw "$DB_NAME" "$@"; }
[[ "$(sql -Nse "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='order_status_counts'")" == 1 ]]
sql -e 'TRUNCATE TABLE performance_schema.events_statements_summary_by_digest'
for i in 1 2 3; do sql < backend/sql/advanced/ten-query-final-workload.sql >/dev/null; done
sql < backend/sql/advanced/slow-digests.sql > "$out/final-ten-digests.tsv"
sed -E 's/^SELECT /EXPLAIN ANALYZE SELECT /' backend/sql/advanced/ten-query-final-workload.sql | sql > "$out/final-ten-plans.txt"
echo "PASS final representative digests and ten EXPLAIN ANALYZE plans"
