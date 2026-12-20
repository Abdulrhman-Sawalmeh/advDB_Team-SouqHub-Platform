#!/usr/bin/env bash
# Disposable local course-scale copy only. Resets Performance Schema digests,
# temporarily changes candidate-index visibility, and creates two sample write tables.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DB_HOST:=127.0.0.1}" "${DB_PORT:=3306}" "${DB_USER:?Set DB_USER}" "${DB_NAME:?Set DB_NAME}" "${MYSQL_BIN:=mysql}" "${BENCHMARK_OUTPUT:?Set output directory}"
[[ "$DB_HOST" == 127.0.0.1 || "$DB_HOST" == localhost ]]
[[ "$DB_NAME" =~ ^souqhub_benchmark_test(_[a-zA-Z0-9]+)*$ ]]
mkdir -p "$BENCHMARK_OUTPUT"
out="$(cd "$BENCHMARK_OUTPUT" && pwd)"
sql(){ "$MYSQL_BIN" --protocol=TCP -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" --batch --raw "$DB_NAME" "$@"; }
[[ "$(sql -Nse 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ("bench_write_before","bench_write_after")')" == 0 ]]
# Existing candidate indexes must already be installed on this disposable copy.
[[ "$(sql -Nse "SELECT COUNT(DISTINCT INDEX_NAME) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='orders' AND INDEX_NAME IN ('ix_orders_tenant_store_date','ix_orders_created_at','ix_orders_status')")" == 3 ]]
cleanup(){
  sql -e 'ALTER TABLE orders ALTER INDEX ix_orders_tenant_store_date VISIBLE, ALTER INDEX ix_orders_created_at VISIBLE, ALTER INDEX ix_orders_status VISIBLE; DROP TABLE IF EXISTS bench_write_before, bench_write_after;' >/dev/null 2>&1 || true
}
trap cleanup EXIT
# Controlled workload: these are the ten measured representative SELECTs,
# not a claim about the ten slowest queries across all historical production traffic.
for state in before after; do
  if [[ "$state" == before ]]; then mode=INVISIBLE; else mode=VISIBLE; fi
  sql -e "ALTER TABLE orders ALTER INDEX ix_orders_tenant_store_date $mode, ALTER INDEX ix_orders_created_at $mode, ALTER INDEX ix_orders_status $mode;"
  sql -e 'TRUNCATE TABLE performance_schema.events_statements_summary_by_digest;'
  for run in 1 2 3; do sql < backend/sql/advanced/ten-query-workload.sql > /dev/null; done
  sql < backend/sql/advanced/slow-digests.sql > "$out/digests-$state.tsv"
  # Actual execution plan (rows and operator time) for every workload statement.
  sed -E 's/^SELECT /EXPLAIN ANALYZE SELECT /' backend/sql/advanced/ten-query-workload.sql | sql > "$out/plans-$state.txt"
done
sql -e "SELECT index_name, stat_value AS pages, stat_value*@@innodb_page_size AS bytes FROM mysql.innodb_index_stats WHERE database_name=DATABASE() AND table_name='orders' AND stat_name='size' ORDER BY index_name;" > "$out/index-storage.tsv"
# Separate clone tables have the same row format and base indexes, but no FKs.
# Invisibility is not used to measure write cost (invisible indexes still receive writes).
sql -e 'CREATE TABLE bench_write_before LIKE orders; CREATE TABLE bench_write_after LIKE orders; ALTER TABLE bench_write_before DROP INDEX ix_orders_tenant_store_date, DROP INDEX ix_orders_created_at, DROP INDEX ix_orders_status;'
printf 'condition\trun\trows\tclient_elapsed_ms\n' > "$out/write-cost.tsv"
for run in 1 2 3; do
  if ((run%2==1)); then states=(before after); else states=(after before); fi
  for state in "${states[@]}"; do
    sql -e "TRUNCATE TABLE bench_write_$state;"
    start="$(date +%s%N)"
    sql -e "INSERT INTO bench_write_$state SELECT * FROM orders ORDER BY id LIMIT 200000;"
    elapsed="$(( ($(date +%s%N)-start)/1000000 ))"
    printf '%s\t%s\t200000\t%s\n' "$state" "$run" "$elapsed" >> "$out/write-cost.tsv"
  done
done
echo "PASS ten digests, ten plans for each condition, full index storage, three 200k-row write comparisons"
