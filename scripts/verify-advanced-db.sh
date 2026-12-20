#!/usr/bin/env bash
# Fully isolated teaching lab. Do not run against an existing database.
# Docker is the default. Native mode starts five NEW loopback-only MySQL instances
# from a locally installed MySQL 8.4 distribution (useful in sandboxed development).
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
lab="$(mktemp -d "${ADVANCED_LAB_TMPDIR:-${TMPDIR:-/tmp}}/souqhub-db-lab.XXXXXXXX")"
password="$(openssl rand -hex 24)"
replication_password="$(openssl rand -hex 16)"
project="souqhub-db-lab-$(openssl rand -hex 4)"
export LAB_ROOT_PASSWORD="$password"
native="${ADVANCED_LAB_NATIVE:-0}"
db=souqhub_advanced_test
pids=()
declare -A ports=([primary]=13410 [replica]=13411 [shard0]=13412 [shard1]=13413 [restore]=13414)
declare -A native_pid=()
compose(){ docker compose -p "$project" -f compose.advanced-lab.yml "$@"; }
cleanup() {
  rc=$?
  if [[ "$native" == 1 ]]; then
    for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
    wait || true
  else
    if [[ $rc != 0 ]]; then compose ps --all || true; compose logs --tail=30 || true; fi
    compose down --volumes --remove-orphans || true
  fi
  # Only the temporary directory created above is removed.
  rm -rf -- "$lab"
}
trap cleanup EXIT
if [[ "$native" == 1 ]]; then
  : "${ADVANCED_MYSQL_HOME:?Set MySQL 8.4 binary directory}" "${ADVANCED_REDIS_BIN:?Set path to redis-server}"
  mysqlbin="$ADVANCED_MYSQL_HOME/bin"
  for name in primary replica shard0 shard1 restore; do
    mkdir -p "$lab/$name"
    "$mysqlbin/mysqld" --no-defaults --initialize-insecure --basedir="$ADVANCED_MYSQL_HOME" --datadir="$lab/$name" --log-error="$lab/$name/init.log"
    extra=()
    if [[ "$name" == primary || "$name" == replica ]]; then
      extra=(--log-bin=lab-bin --gtid-mode=ON --enforce-gtid-consistency=ON --log-replica-updates=ON)
    else extra=(--skip-log-bin); fi
    "$mysqlbin/mysqld" --no-defaults --basedir="$ADVANCED_MYSQL_HOME" --datadir="$lab/$name" --socket= \
      --pid-file="$lab/$name/server.pid" --port="${ports[$name]}" --bind-address=127.0.0.1 --mysqlx=OFF \
      --server-id="$((ports[$name]-13309))" --innodb-buffer-pool-size=128M --innodb-redo-log-capacity=128M \
      --log-error="$lab/$name/server.log" "${extra[@]}" >"$lab/$name/stdout.log" 2>&1 &
    native_pid[$name]=$!; pids+=("$!")
  done
  "$ADVANCED_REDIS_BIN" --bind 127.0.0.1 --port 16410 --save "" --appendonly no >"$lab/redis.log" 2>&1 &
  pids+=("$!")
  # Initialization is loopback-only, with an empty root password until readiness.
  root_password=""
  source_host=127.0.0.1; source_port=13410
else
  docker info >/dev/null
  compose up -d --wait --wait-timeout 360
  root_password="$password"
  source_host=primary; source_port=3306
fi
sql(){
  local service=$1; shift
  if [[ "$native" == 1 ]]; then
    MYSQL_PWD="$root_password" "$mysqlbin/mysql" --protocol=TCP -h127.0.0.1 -P"${ports[$service]}" -uroot "$@"
  else compose exec -T -e MYSQL_PWD="$root_password" "$service" mysql --protocol=TCP -h127.0.0.1 -uroot "$@"; fi
}
dump(){
  if [[ "$native" == 1 ]]; then
    MYSQL_PWD="$root_password" "$mysqlbin/mysqldump" --protocol=TCP -h127.0.0.1 -P13410 -uroot "$@"
  else compose exec -T -e MYSQL_PWD="$root_password" primary mysqldump --protocol=TCP -h127.0.0.1 -uroot "$@"; fi
}
binlog(){
  if [[ "$native" == 1 ]]; then
    MYSQL_PWD="$root_password" "$mysqlbin/mysqlbinlog" --read-from-remote-server -h127.0.0.1 -P13410 -uroot "$@"
  elif [[ -n "${MYSQLBINLOG_BIN:-}" ]]; then
    MYSQL_PWD="$root_password" "$MYSQLBINLOG_BIN" --read-from-remote-server -h127.0.0.1 -P13410 -uroot "$@"
  elif compose exec -T primary sh -c 'command -v mysqlbinlog >/dev/null'; then
    compose exec -T -e MYSQL_PWD="$root_password" primary mysqlbinlog --read-from-remote-server -h127.0.0.1 -uroot "$@"
  elif command -v mysqlbinlog >/dev/null; then
    MYSQL_PWD="$root_password" mysqlbinlog --read-from-remote-server -h127.0.0.1 -P13410 -uroot "$@"
  else
    echo "The minimal Docker image lacks mysqlbinlog. Install the MySQL client and set MYSQLBINLOG_BIN to its executable." >&2
    return 127
  fi
}
for name in primary replica shard0 shard1 restore; do
  for ((i=0;i<45;i++)); do if sql "$name" -Nse 'SELECT 1' >/dev/null 2>&1; then break; fi; sleep 1; done
  # This safety check is before the reset and destructive drills. A fresh test server
  # must have no non-system schemas and the expected server-id.
  [[ "$(sql "$name" -Nse "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name NOT IN ('mysql','information_schema','performance_schema','sys')")" == 0 ]]
  [[ "$(sql "$name" -Nse 'SELECT @@server_id')" == "$((ports[$name]-13309))" ]]
done
if [[ "$native" == 1 ]]; then
  for name in primary replica shard0 shard1 restore; do
    sql "$name" -e "ALTER USER 'root'@'localhost' IDENTIFIED BY '$password';"
  done
  root_password="$password"
fi
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then printf '::add-mask::%s\n' "$password" "$replication_password"; fi
# Reset GTIDs only on these confirmed NEW throwaway lab instances; never on team data.
sql primary -e "RESET BINARY LOGS AND GTIDS; SET SESSION sql_log_bin=0; CREATE USER 'lab_repl'@'%' IDENTIFIED BY '$replication_password'; GRANT REPLICATION SLAVE ON *.* TO 'lab_repl'@'%';"
sql replica -e "RESET BINARY LOGS AND GTIDS; CHANGE REPLICATION SOURCE TO SOURCE_HOST='$source_host',SOURCE_PORT=$source_port,SOURCE_USER='lab_repl',SOURCE_PASSWORD='$replication_password',SOURCE_AUTO_POSITION=1,GET_SOURCE_PUBLIC_KEY=1; SET GLOBAL read_only=ON; SET GLOBAL super_read_only=ON; START REPLICA;"
wait_replica(){
  local gtid
  gtid="$(sql primary -Nse 'SELECT @@GLOBAL.gtid_executed')"
  [[ -n "$gtid" ]]
  [[ "$(sql replica -Nse "SELECT WAIT_FOR_EXECUTED_GTID_SET('$gtid',60)")" == 0 ]]
}
sql primary -e "CREATE DATABASE $db;"
sql primary "$db" < backend/test/fixtures/course-schema.sql
for migration in add_store_description_and_status create_users create_customer_addresses create_search_sync_queue create_checkout_order_details create_admin_panel add_final_review_fields create_order_status_counts; do
  sql primary "$db" < "backend/sql/migrations/$migration.sql"
done
sql primary "$db" < backend/sql/advanced/lab-seed.sql
wait_replica
sql primary -e "SELECT VERSION() AS mysql_version, @@server_uuid AS primary_uuid, @@global.gtid_executed AS primary_gtids; SELECT COUNT(*) AS source_events FROM $db.events;"
sql replica -e "SELECT @@server_uuid AS replica_uuid, @@global.gtid_executed AS replica_gtids, @@global.super_read_only AS read_only; SELECT COUNT(*) AS replica_events FROM $db.events;"
replica_status="$(sql replica -e 'SHOW REPLICA STATUS\G')"
printf '%s\n' "$replica_status" | grep -E 'Replica_IO_Running:|Replica_SQL_Running:|Seconds_Behind_Source:|Retrieved_Gtid_Set:|Executed_Gtid_Set:|Auto_Position:|Source_UUID:'
grep -q 'Replica_IO_Running: Yes' <<< "$replica_status"
grep -q 'Replica_SQL_Running: Yes' <<< "$replica_status"
grep -q 'Auto_Position: 1' <<< "$replica_status"
[[ "$(sql replica "$db" -Nse 'SELECT COUNT(*) FROM events')" == 100000 ]]
if sql replica "$db" -e 'UPDATE products SET stock_qty=999 WHERE id=1' >"$lab/readonly.log" 2>&1; then echo "ERROR: replica accepted writes"; exit 1; fi
grep -E 'ERROR 1290|read.only' "$lab/readonly.log"
echo "PASS GTID replication of course schema and 100,000 real event rows; replica rejects writes"

# Prepare two separate, partitioned event fact servers. Their CHECK constraints
# reject incorrectly routed writes, independently of application routing.
for slot in 0 1; do
  sql "shard$slot" -e 'CREATE DATABASE souqhub_events;'
  sql "shard$slot" souqhub_events < backend/sql/advanced/event-shard.sql
  sql "shard$slot" souqhub_events -e "ALTER TABLE event_facts ADD CONSTRAINT ck_shard_slot CHECK (MOD(tenant_id,2)=$slot);"
done
# Only temporary test accounts, replicated with the rest of primary data.
sql primary -e "CREATE USER 'lab_app'@'%' IDENTIFIED BY '$password'; GRANT ALL ON $db.* TO 'lab_app'@'%';"
for slot in 0 1; do
  sql "shard$slot" -e "CREATE USER 'lab_shard'@'%' IDENTIFIED BY '$password'; GRANT SELECT, INSERT, UPDATE(source_id) ON souqhub_events.event_facts TO 'lab_shard'@'%';"
done
export DB_HOST=127.0.0.1 DB_PORT=13410 DB_NAME="$db" DB_USER=lab_app DB_PASSWORD="$password"
export JWT_SECRET="$(openssl rand -hex 32)" REDIS_URL=redis://127.0.0.1:16410/15 ELASTICSEARCH_LOGS=false
export EVENT_SHARD_0_URL="mysql://lab_shard:$password@127.0.0.1:13412/souqhub_events"
export EVENT_SHARD_1_URL="mysql://lab_shard:$password@127.0.0.1:13413/souqhub_events"
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then printf '::add-mask::%s\n' "$JWT_SECRET"; fi
(cd backend; node --import tsx --test test/eventShards.integration.ts test/deadlock.integration.ts)
for slot in 0 1; do
  sql "shard$slot" souqhub_events -e "SELECT @@server_uuid AS uuid, MOD(tenant_id,2) AS shard_slot, COUNT(*) AS facts FROM event_facts GROUP BY shard_slot; SELECT PARTITION_NAME,TABLE_ROWS FROM information_schema.partitions WHERE table_schema='souqhub_events' AND table_name='event_facts' ORDER BY PARTITION_ORDINAL_POSITION;"
done
# Verify actual EXPLAIN partitions, not just the partition definition.
narrow="$(sql shard1 souqhub_events -Nse "EXPLAIN SELECT COUNT(*) FROM event_facts WHERE tenant_id=1 AND store_id=1 AND occurred_at>='2026-01-01' AND occurred_at<'2026-02-01'")"
cross="$(sql shard1 souqhub_events -Nse "EXPLAIN SELECT COUNT(*) FROM event_facts WHERE tenant_id=1 AND store_id=1 AND occurred_at>='2025-12-01' AND occurred_at<'2026-02-01'")"
printf 'Narrow query plan:\n%s\nCross-partition query plan:\n%s\n' "$narrow" "$cross"
[[ "$(cut -f4 <<< "$narrow")" == p2026 ]]
[[ "$(cut -f4 <<< "$cross")" == p2025,p2026 ]]
if sql shard0 souqhub_events -e "INSERT INTO event_facts VALUES (99999999,1,1,'search','2026-01-01')" >"$lab/routing.log" 2>&1; then echo "ERROR: wrong shard accepted a tenant"; exit 1; fi
grep -E 'Check constraint|ERROR 3819' "$lab/routing.log"
echo "PASS partition pruning (p2026 only versus p2025,p2026) and DB-enforced routing"

# PITR demonstration using a real full dump and actual source binary-log positions.
# There are no concurrent writes during this backup/coordinate drill.
backup_start="$(date +%s)"
# Same scheduler and backup script shipped for the team, fired at the next real UTC
# clock time (5 seconds ahead) instead of waiting until the normal daily 02:00.
backup_dir="$lab/scheduled-backups"
if [[ "$native" == 1 ]]; then
  backup_dump="$mysqlbin/mysqldump"
else
  backup_dump="$(command -v mysqldump)"
fi
BACKUP_AT_UTC="$(date -u -d '+5 seconds' +%T)" \
  DB_HOST=127.0.0.1 DB_PORT=13410 DB_USER=root DB_NAME="$db" MYSQL_PWD="$root_password" \
  MYSQLDUMP_BIN="$backup_dump" BACKUP_DIR="$backup_dir" \
  bash scripts/schedule-backups.sh --once-next
archives=("$backup_dir"/*.sql.gz)
[[ "${#archives[@]}" == 1 && -s "${archives[0]}" ]]
sha256sum -c "${archives[0]}.sha256"
gzip -dc "${archives[0]}" > "$lab/backup.sql"
grep -m1 'CHANGE REPLICATION SOURCE TO SOURCE_LOG_FILE' "$lab/backup.sql"
coordinate="$(grep -m1 'CHANGE REPLICATION SOURCE TO SOURCE_LOG_FILE' "$lab/backup.sql")"
file="$(sed -E "s/.*SOURCE_LOG_FILE='([^']+)'.*/\1/" <<< "$coordinate")"
position="$(sed -E 's/.*SOURCE_LOG_POS=([0-9]+).*/\1/' <<< "$coordinate")"
[[ "$file" == lab-bin.* && "$position" =~ ^[0-9]+$ ]]
echo "PASS scheduled real backup, compressed archive and SHA-256 verified"
sql primary "$db" -e 'UPDATE products SET stock_qty=105 WHERE id=1;'
read -r target_file target _ < <(sql primary -Nse 'SHOW BINARY LOG STATUS')
[[ "$file" == "$target_file" && "$target" -gt "$position" ]]
# Intentional mistake on the disposable source: only the synthetic product.
sql primary "$db" -e 'UPDATE products SET stock_qty=0 WHERE id=1;'
[[ "$(sql primary "$db" -Nse 'SELECT stock_qty FROM products WHERE id=1')" == 0 ]]
restore_start="$(date +%s)"
sql restore < "$lab/backup.sql"
[[ "$(sql restore "$db" -Nse 'SELECT stock_qty FROM products WHERE id=1')" == 100 ]]
if ! binlog --skip-gtids --start-position="$position" --stop-position="$target" "$file" > "$lab/replay.sql"; then
  # Docker exec may report missing binaries on stdout (redirected above).
  head -c 2000 "$lab/replay.sql" >&2
  exit 1
fi
sql restore < "$lab/replay.sql"
[[ "$(sql restore "$db" -Nse 'SELECT stock_qty FROM products WHERE id=1')" == 105 ]]
[[ "$(sql restore "$db" -Nse 'SELECT COUNT(*) FROM events')" == 100000 ]]
echo "PASS PITR: backup stock 100, legitimate change 105, mistaken source stock 0, restored stock 105"
echo "Backup coordinate $file:$position; recovery stop $file:$target; dump bytes $(wc -c < "$lab/backup.sql"); recovery elapsed $(( $(date +%s)-restore_start )) seconds"
# Restore the lab's primary with the safe value verified on the independent server.
sql primary "$db" -e 'UPDATE products SET stock_qty=105 WHERE id=1;'
wait_replica
[[ "$(sql replica "$db" -Nse 'SELECT stock_qty FROM products WHERE id=1')" == 105 ]]
# Planned manual failover: fence the primary FIRST; no split-brain or automatic
# failover claims. RPO=0 only for this caught-up, planned lab scenario.
failover_start="$(date +%s)"
if [[ "$native" == 1 ]]; then
  kill "${native_pid[primary]}"; wait "${native_pid[primary]}" || true
else compose stop primary; fi
if sql primary -e 'SELECT 1' > /dev/null 2>&1; then echo "Primary still accepting connections"; exit 1; fi
sql replica -e 'STOP REPLICA; SET GLOBAL super_read_only=OFF; SET GLOBAL read_only=OFF;'
sql replica "$db" -e 'UPDATE products SET stock_qty=106 WHERE id=1;'
[[ "$(sql replica "$db" -Nse 'SELECT stock_qty FROM products WHERE id=1')" == 106 ]]
echo "PASS fenced primary, promoted replica accepts writes; elapsed $(( $(date +%s)-failover_start )) seconds"
# Prove the existing marketplace can read the promoted primary, not just the SQL client.
(
  cd backend
  DB_PORT=13411 node --import tsx --input-type=module <<'JS'
import assert from "node:assert/strict";
const { createApp } = (await import("./src/app.ts")).default;
const { db } = (await import("./src/db/pool.ts")).default;
const { prisma } = (await import("./src/db/prisma.ts")).default;
const app = createApp().listen(0,"127.0.0.1");
await new Promise(resolve=>app.once("listening",resolve));
try {
  const base="http://127.0.0.1:"+app.address().port;
  const health=await fetch(base+"/health/db");
  assert.equal(health.status,200);
  const response=await fetch(base+"/api/catalog/products/1");
  assert.equal(response.status,200);
  assert.equal((await response.json()).product.stockQty,106);
  console.log("PASS marketplace API reads promoted replica; stock=106");
} finally {
  await new Promise(resolve=>app.close(resolve));
  await db.end(); await prisma.$disconnect();
}
JS
)
echo "PASS complete advanced database lab"
