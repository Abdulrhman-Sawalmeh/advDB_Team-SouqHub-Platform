# Final release and demonstration guide — Group 13

## Install and verify a safe local copy

1. Use the full course base structure and the eight migrations in README. Do not
   put database passwords, data dumps or backup files in Git. Before applying the
   new summary migration to an existing database, stop **all** order writers
   (backend, importer, other jobs), take a backup, apply the migration once, then
   run `backend/sql/advanced/reconcile-order-status-counts.sql` (zero rows expected).
   If an install is interrupted, keep writers stopped and repair/rebuild under
   supervision; DDL autocommits. Do not run TRUNCATE or directly edit the summary.
2. For full scale install the optional report indexes on a test copy, checking
   SHOW INDEX first; don't duplicate equivalent indexes. Follow
   [final review](final-review.md). New empty Docker volumes auto-apply the eight
   migrations. Existing volumes require manual migration; never delete a live volume.
3. To build the course mock dataset on an isolated loopback **empty** test DB named
   `souqhub_benchmark_test_scale50`, apply the base schema and seven original
   migrations, run `backend/sql/benchmark/seed-scale.sh` using the protected
   local DB connection environment, then apply report indexes and
   `create_order_status_counts.sql`. This generates 200 stores, 6M orders,
   44M events and 6M items, with 80% orders on ten stores. Allow several GB
   of disk and time. Do not seed any existing/team database.
4. Start Redis, Elasticsearch, API and production frontend as in README. Reindex
   products. Create synthetic customer, merchant for store 1, and admin for the
   test DB (protected credentials, only test accounts). The benchmark harnesses
   require `DB_NAME`, `SCALE_MERCHANT_EMAIL`, `SCALE_ADMIN_EMAIL`,
   `SCALE_PASSWORD` and `TEST_API_URL=http://127.0.0.1:3000`.
   Run `node scripts/benchmark-fullscale-http.mjs`; optional real browser:
   install Python Playwright/Chromium, then `python scripts/benchmark-browser.py`.
   They create test orders; never run on a live shop. The browser records real Network
   responses; capture your own browser screen for the video.

## Activate daily backups on the team's host (Linux/WSL, UTC)

Enable MySQL binary logging and confirm `SHOW BINARY LOG STATUS`. Create a
dedicated least-privilege backup account (required schema read, trigger/routine/event
visibility, and backup-coordinate privileges; consult DBA based on actual server)
and protected backup credentials. Restrict the backup directory and keep an
encrypted off-host copy. Never commit a password or archive. In a protected
shell where DB_HOST, DB_PORT, DB_USER, DB_NAME, MYSQL_PWD (or private MySQL
option file), and BACKUP_DIR are configured, from repository root:

```bash
# Real next daily run, default 02:00:00 UTC, foreground. Keep supervised.
BACKUP_AT_UTC=02:00:00 bash scripts/schedule-backups.sh --loop
```

For durable scheduling across reboots use a supervised Linux systemd timer
with `OnCalendar=*-*-* 02:00:00 UTC`, `Persistent=true`, which invokes
`bash /opt/souqhub/scripts/backup-mysql.sh` as a restricted backup service
account. Set WorkingDirectory, User, and private EnvironmentFile appropriate to
your host; install/enable the timer and confirm `systemctl list-timers` and its
journal. Alternatively a daily cron job in UTC is documented in
[advanced database](advanced-database.md). The loop schedules the next occurrence;
a persistent OS timer is preferable if the host may be offline.

For an isolated proof with a functioning binlog-enabled test database, run:

```bash
BACKUP_AT_UTC="$(date -u -d '+10 seconds' +%T)" bash scripts/schedule-backups.sh --once-next
```

The advanced lab performs this automatically, validates SHA-256 and restores the
scheduled archive to a different server, replaying the exact binlog coordinate
before the mistaken stock update. It is safe only against its disposable instances.
Daily full backup alone: worst-case RPO 24h. Target RPO <=5m only with verified
continuous or frequent off-site binlog archive. Lab RTO 1s; full-size recovery must
be timed on team storage; do not claim that a 50M restore takes one second.

## Video recording plan (maximum 15 minutes)
Everyone appears/presents their own module; use real browser Network panel and live
SQL/terminal commands, not slides or pre-written success claims.

| Time | Speaker / content |
| --- | --- |
| 0:00-1:00 | Mohammed: show row counts and merchant authentication, product/stock management. |
| 1:00-2:20 | Abdulrahman: browse store, product detail, real Elasticsearch search/filters; Network timings. |
| 2:20-4:00 | Zaid: cart, checkout, order history; merchant sales report and failed cross-tenant request. |
| 4:00-5:00 | Abdalra'oof: administrator dashboard, counts, health alerts and Network response. |
| 5:00-7:00 | Show ten slow Performance Schema digests, actual EXPLAIN ANALYZE, before/after rows/time and measured index costs. |
| 7:00-8:30 | Show checkout transaction, last-item race/deadlock 1213, ordered-lock and retry. |
| 8:30-10:00 | Show partition pruning, two physical shard UUIDs and tenant/fan-out result. |
| 10:00-12:00 | Show scheduled backup, hash, source stock mistake and real PITR; explain RPO/RTO. |
| 12:00-13:30 | Show replica GTIDs, lag sample, fenced planned failover and API read. |
| 13:30-15:00 | Kibana real logs and health alerts, source/ERD, limitations. |

Run the isolated advanced verification in advance so it can be reproduced; do not
pause the 15-minute recording for installation. Show actual commands and output;
do not claim automatic HA, real-time analytics CDC or full transactional sharding.
Keep your team's Moodle receipt and link to the recorded video in its submission.

### Final full-size backup evidence

After the last shopper/browser purchases the mock data had 200 stores,
6,000,007 orders, 44,000,007 events and 6,000,007 items. The exact summary count
was 6,000,007. On this binlog-enabled isolated server, the shipped scheduler fired
at 17:45:52 UTC and completed at 17:47:21 UTC (89 seconds).
The compressed archive was 419,547,938 bytes (~400.1 MiB); gzip validation and
SHA-256 verification passed. Including waiting for the trigger and the external
checksum check, elapsed time was 97 seconds. See [raw evidence](final-release-evidence.txt).
The archive is deliberately not committed to Git. Full-size RTO was not measured:
the small independent PITR/failover drill is a separate verified restore, not a
claim that this full archive has been restored. Schedule activation on the team's
device, host backup outside the repo and off-host archive are deployment steps.
