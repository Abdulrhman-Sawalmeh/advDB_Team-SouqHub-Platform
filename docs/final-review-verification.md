# Final review verification — 2026-12-18

Tested PR #6's backend/frontend source at `f689f26c50f1bf61581fba7ddda4b13d1ba324ae`
and added the independent integration regression test. No production database,
secrets, existing user account, or protected branch was modified.

## Executed checks

| Check | Result |
| --- | --- |
| Backend TypeScript | Pass |
| Backend automated unit/HTTP tests | 25/25 pass |
| All seven SQL migrations on the course base schema in a new MySQL 8.4.9 database | Pass |
| Stage 3 checkout integration, MySQL 8.4.9 + Redis 7.4.7 | Pass (~3.1 seconds): stock race, cross-tenant and cross-customer access, duplicate checkout, cancellation/restock, sales |
| Independent final review integration, real MySQL 8.4.9 + Redis 7.4.7 | Pass (~5.9 seconds): merchant metadata, validation, automatic sign-in, same-account concurrent cart edit/checkout, purchased-cart reconciliation, password and account-status session invalidation, period/top-product sales, real cache hit/invalidation |
| Stage 4 entire journey, real MySQL 8.4.9 + Redis 7.4.7 + Elasticsearch 8.17.0 | Pass (~17.1 seconds): search indexing/sync incl. store suspension/reinstatement, purchase, admin category/store/account controls, audit and searchable Elasticsearch request/admin logs |
| Frontend ESLint and Next production build | Pass (25/25 generated pages) |
| Live Next frontend HTTP smoke test, backend, MySQL and Redis | Pass: 7 representative routes returned HTTP 200; same-origin API proxy reads the database catalogue, registration returns a session cookie and authenticated profile/cart succeed. This is HTTP-level, not browser visual/interaction testing. |
| Docker Compose v2.36.2 merged configuration validation | Pass: `docker compose -f compose.search.yml -f compose.full.yml config --quiet` |

The backend tests use an isolated loopback-only setup, no externally accessible
services or production DB. All migrations were executed with the course
structure-only SQL. The full Stage 4 journey was not mocked; actual
Elasticsearch 8.17.0 was used because the required 9.3.3 stopped during startup
on this execution environment: `/proc/self/coredump_filter` is unavailable.
Elasticsearch 8.19.0 also failed to start because the runtime does not allow
the JDK attachment UNIX socket. This is a compatibility test, **not** a
confirmation of the required 9.3.3 runtime. The project remains pinned to
9.3.3. Kibana 9.3.3 dashboard rendering/import and `docker compose up` could
not be verified without a compatible Elasticsearch 9.3.3 instance and Docker
daemon; searchable log delivery itself was verified.

## Report query performance

A separate synthetic MySQL 8.4.9 benchmark contained 200 stores, 1,000,000
orders and 1,000,000 order items (one item per order), distributed across stores
and 730 days. All timestamps and records were generated, not real customer
data. The InnoDB buffer pool was 512 MiB. We compared the report query shapes
before and after the three candidate indexes from
`backend/sql/optional/report_indexes.sql`:

- `(tenant_id, store_id, created_at)`
- `(created_at)`
- `(status)`

The following are medians of three consecutive `EXPLAIN ANALYZE` runs in each
condition, using the root operator's last-row time in milliseconds. This is
database execution time, not end-to-end HTTP latency.

| Query | Before (ms) | After (ms) |
| --- | ---: | ---: |
| Merchant daily sales, one store, 30 days | 17.3 | 0.922 |
| Merchant top products, one store, 30 days | 33.2 | 3.59 |
| Platform daily sales, all stores, 30 days | 368 | 93.3 |
| Platform orders by status, all records | 647 | 305 |

These results show improvements for the synthetic distribution but are not
a guarantee for the complete course dataset. The full 50-million-record
dataset was not available in this environment. Do not apply large index builds
to a shared database without reviewing existing indexes, disk space and
maintenance windows. Repeat the benchmarks for the actual dataset and
distribution before claiming course-scale performance.

## Course-scale synthetic benchmark (follow-up, 2026-12-18)

All counts below were verified with real SQL `COUNT(*)` on a fresh MySQL
8.4.9 instance after all seven migrations. The seed loaded **50,000,000
orders and events combined**, plus 6,000,000 order items:

| Table or group | Verified rows |
| --- | ---: |
| Stores | 200 |
| Orders | 6,000,000 |
| Events | 44,000,000 |
| Order items | 6,000,000 |
| Orders in 10 largest stores | 4,800,000 (80%) |

The dataset is artificial; it is not the original course dataset. One item
per order, one currency, 10 products per store, and 730 days of generated
timestamps. These choices simplify the workload and limit generalization.
MySQL used a 1 GiB InnoDB buffer pool, a 512 MiB redo log, local virtual-disk
workspace, no binary logging and `innodb_flush_log_at_trx_commit=2` for the
disposable test. The exposed environment reported 9 CPUs and approximately
9.75 GiB RAM. No cache flush was forced; runs have mixed cache effects.

The following results are root-operator last-row times from real
`EXPLAIN ANALYZE` plans, median of three consecutive runs per condition.
The 30-day dates are 2026-06-01 through 2026-06-30. The platform daily
query uses a fixed equivalent 30-day window. No HTTP latency or event
analytics latency was measured.

| Query | Original, no optional indexes (ms) | Original with indexes (ms) | Final query with indexes (ms) |
| --- | ---: | ---: | ---: |
| Large merchant daily sales | 939 | 54.8 | 54.8 |
| Large merchant top products | 2909 | 4398 | 99.3 |
| Small merchant daily sales | 21.5 | 1.22 | 1.22 |
| Small merchant top products | 41.9 | 17.1 | 2.41 |
| Platform daily sales | 1881 | 502 | 502 |
| Platform orders by status | 3557 | 2162 | 2162 |

The index-only large merchant top-products query regressed: the optimizer
selected a product-first nested loop and examined 480,000 historical order
items to find 7,680 qualifying paid/delivered items. We changed the actual
API query to `STRAIGHT_JOIN`, starting from the scoped order/date range,
then joining the items and products with the same tenant and store checks.
For both tested merchants, executing both versions returned identical rows
(including product IDs, titles, quantities, and ordering). The optimized
query also worked without optional indexes: medians 956 ms (large merchant)
and 16.8 ms (small merchant). The large-merchant final median of 99.3 ms is
approximately 29x faster than the original unindexed query in this workload.
The other four queries were not changed; indexed measurements are reused
for them. Status aggregation still reads all 6M orders through the status
index and is the heaviest of the final measured queries.

Reproducibility: `backend/sql/benchmark/seed-scale.sh`,
`backend/sql/benchmark/report-plans.sql`, and
`backend/sql/optional/report_indexes.sql`. For the original top-products
comparison, replace only `STRAIGHT_JOIN` with `JOIN` in the top-product
queries. See [raw benchmark evidence](scale50-benchmark-evidence.txt).
The optional indexes were built only on the isolated benchmark instance,
not the team's database.

Post-tuning: strict TypeScript and 25/25 automated tests passed again.
The independent MySQL/Redis integration regression also passed (~6.2 s),
including exact report totals and top-product correctness. The complete
Stage 4 journey was rerun after the tuning and passed (~17.5 s) on the same
real Elasticsearch 8.17.0 compatibility environment.

## Exact Compose runtime verification

A repeatable CI test was added at `.github/workflows/final-review-integration.yml`
and `scripts/verify-compose.sh`. The [initial run](https://github.com/Abdulrhman-Sawalmeh/advDB_Team-SouqHub-Platform/actions/runs/50337895281)
was started for commit `b3e844402a6d48fd57ffede54d5984bfb037b10a`. The
run built the frontend and backend images and started the six containers.
MySQL, Redis and **Elasticsearch 9.3.3** were marked healthy. Kibana
9.3.3 began saved-object migrations but did not become healthy; Elasticsearch
reported the 90% high disk watermark exceeded (only 4.6 GB, or 6.4% free).
The run failed rather than claiming a successful full integration.
The workflow now frees only unused preinstalled SDKs and unused Docker
build cache on disposable GitHub-hosted runners to avoid the disk bottleneck;
this does not modify developer or self-hosted machines. The exact full
journey and dashboard import are still pending a successful rerun.
The run is independent of the local compatibility fallback.

## Remaining release checks

1. Obtain a successful exact-version six-service Compose CI run, or run
   `scripts/verify-compose.sh` on a compatible Docker host.
2. The synthetic workload now meets the stated scale/distribution. If the
   instructor supplies the original course dataset, repeat the report
   benchmarks against that dataset. Review index deployment with the team.
3. Review and merge PR #6 into `final_features`, then PR #5 into `develop`
   only after the owners accept the release checks. No merge was performed.
