# Advanced database objectives and bonus

## Run the real, isolated lab

From the repository root on a machine with Docker Compose, Node 22+, Git and openssl:

```sh
cd backend
npm ci
npx prisma generate
cd ..
bash scripts/verify-advanced-db.sh
```

The script creates a unique throwaway Compose project with **five independent MySQL 8.4
servers** (primary, replica, shard 0, shard 1, PITR restore) and Redis. It refuses a
pre-existing schema, validates server IDs, uses random credentials and only performs
reset, intentional mistake and promotion operations on its newly created lab instances.
The script frees its own containers/temporary data at exit. Ports 13410–13414 and 16410
must be free. If the minimal MySQL image does not include mysqlbinlog, install a compatible MySQL client locally and set `MYSQLBINLOG_BIN` to the binary. Never point its destructive drill at the team's shared database.
Run the same GitHub Actions [advanced workflow](../.github/workflows/advanced-database.yml).
Native-mode local verification uses the same script and MySQL 8.4.9 executables;
see [measured evidence](advanced-lab-evidence.txt).

## T06 — Partitioning and tenant sharding (+5 optional)

Orders, stock, accounts and checkout stay transactional on the shared OLTP MySQL.
The app now creates an `order_placed` event **inside the successful checkout
transaction**, using the cart revision as the opaque correlation ID. A replayed checkout
returns the existing order before recording a second event. No synchronous cross-shard
write can make checkout depend on an analytics server.

The optional analytics **read model** projects append-only source `events` across
two independent MySQL instances (not different schemas of one server):

| Routing | Destination |
|---|---|
| `MOD(tenant_id,2)=0` | Shard 0 |
| `MOD(tenant_id,2)=1` | Shard 1 |

Stable tenant routing allows the merchant report to query one server only.
The admin report does parallel fan-out and merges exact integer counts. It never
presents partial totals as complete if a required shard is unavailable. Store ownership
is verified using the authenticated principal in the primary DB, then both tenant
and store are applied to the shard query. Each lab server also has a DB CHECK constraint
for its own tenant parity. Parity is simple, not a solution to arbitrary skew or hot
tenants; production rebalancing is future work.

Each shard's event facts table is range-partitioned on `occurred_at` (date pruning
for recent analytics), with a composite primary key including the partition key
(as required by MySQL) and scoped and time-range indexes. Events are immutable, and
no customer/session/PII fields are copied. The original course table is unchanged.

For an existing environment, install `backend/sql/advanced/event-shard.sql` on
two **new, distinct** servers and add a parity CHECK on each as in the lab. Create
a source SELECT-only account on `events` and shard projection-writer accounts,
configure `DB_*` and `EVENT_SHARD_0_URL`/`EVENT_SHARD_1_URL` using protected
environment settings. Run this command with the backend working directory:

```sh
node --env-file=.env --import tsx src/analytics/backfill.ts
```

The importer copies a consistent read-only source snapshot in bounded batches
and is idempotent. Rerun the **full** snapshot to include newly committed records,
including late commits; it does not synchronize source updates/deletes and is
not real-time CDC. Use separate SELECT-only shard credentials for the API.
Configure both shard URLs in the backend, then use the authenticated Swagger API
(or browser network requests):

- Merchant: `GET /api/merchant/stores/1/event-analytics?start=2025-12-01&end=2026-02-01`
- Admin: `GET /api/admin/event-analytics?start=2025-12-01&end=2026-02-01`

The response labels the source as a snapshot and contains `queriedShards`.
The lab uses 100,000 synthetic events, evenly divided 50,000/50,000 for the
four lab tenants. It verifies 404 across tenants and 403 for merchant admin access.
EXPLAIN proves that a January-only query touches p2026; a December–January range
touches p2025,p2026. See `backend/sql/advanced/shard-plans.sql`.
The separate 50M scale workload remains a single primary database. We have not
copied all 44M events to the shards or moved the transactional orders to shards.

## T08 — Replication and HA (+5 optional)

The primary uses GTID and row-based binary logging. The asynchronous replica
uses `SOURCE_AUTO_POSITION=1`, the same schema and a dedicated replication
account; `super_read_only` prevents accidental writes. The lab shows actual
`SHOW REPLICA STATUS`, matching GTID sets, lag of 0 seconds at the sampled
checkpoint, matching 100,000 event counts, and a rejected write.

For planned failover, wait for the source GTID set on the replica, stop/fence
the primary, stop replication and promote the replica (disable read-only),
then point the application at the promoted server. The lab verifies a new stock
write and the existing marketplace API's product response from the promoted
server. This is **manual, single-primary asynchronous HA**, not automated
or guaranteed zero-loss crash failover. Do not restart the old primary as a
writer; rebuild/rejoin it under a new primary with a controlled recovery plan.
Production requires encrypted replication, monitoring, credential management,
durable backups and network isolation.

## T04–T05 — Transactions and concurrency

Checkout: lock the customer account, check the unique cart revision, lock its
store and product rows in ascending product ID order. Create customer/order,
items and checkout details, decrement stock, and record one event as one
transaction; clear Redis only after commit and reconcile a stale purchased
revision. Cancel/restock and admin changes also use transactions.
The real concurrency test uses independent MySQL connections to reproduce
InnoDB deadlock error 1213 by locking two product rows in opposite orders,
then runs both workers with ascending lock order and a bounded, explicit
deadlock retry. The marketplace retries Prisma P2034/write conflicts and MySQL
ER_LOCK_DEADLOCK only; ambiguous network/commit errors are not silently retried.

## T07 — Backup, recovery and operational schedule

The lab makes a consistent full logical dump, records its binary-log
coordinate, commits a legitimate stock change (100 → 105), then mistakes
105 → 0. A **different MySQL instance** is restored from the full backup
(stock 100), then the real source binary log is replayed to the exact position
before the mistake (stock 105). The source remains independent, and event row
counts are confirmed. This is a real point-in-time recovery drill, not
a hand-edited SQL correction. Real coordinates, byte counts and recovery time
are in the evidence.

On the team's deployed host, run `scripts/backup-mysql.sh` daily using a dedicated
backup account, protected MySQL options or environment and restricted off-host
encrypted storage. It uses a consistent snapshot, captures source log coordinates,
compresses and checksums the file, and never replaces an existing backup.
The shipped `scripts/schedule-backups.sh` also runs a real daily UTC schedule (02:00:00 by default). The updated lab fired it at an actual UTC clock time, verified the gzip checksum and restored that very archive with binlog replay. See [scheduled evidence](final-release-evidence.txt).
Example scheduling specification (install under a dedicated OS account after
creating a protected wrapper that sets DB_HOST, DB_PORT, DB_NAME, DB_USER and
BACKUP_DIR, and supplies the credential securely):

```cron
0 2 * * * /opt/souqhub/bin/run-backup >> /var/log/souqhub-backup.log 2>&1
```

Archive binlogs continuously to a **separate** durable host or at least every
5 minutes. Monitor completion and archive age, test recovery regularly,
and set binlog retention longer than the backup window. A daily full backup
without binlogs has a potential RPO of 24 hours; continuous binlog archiving
targets an RPO of at most five minutes only if the archive is current.
RTO is measured in the small lab; full 50M-record recovery time is unmeasured.
The isolated lab scheduler is tested. The team host's persistent scheduler/off-host archive cannot be installed from this repository alone; see [final release](final-release.md) for activation.

## T09 — Operations

The administrator dashboard surfaces service unavailability, old search-sync
backlog, log-shipping failure/disabled state and dropped/rejected logs as
critical/warning alerts. These are visible operational alerts at refresh time,
not external SMS/email paging. The existing Kibana dashboard and real API
Elasticsearch log stream were imported and checked in
[the successful exact-version CI run](https://github.com/Abdulrhman-Sawalmeh/advDB_Team-SouqHub-Platform/actions/runs/50340111465).
