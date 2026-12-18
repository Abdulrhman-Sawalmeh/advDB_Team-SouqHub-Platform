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

## Remaining release checks

1. Run the full Compose stack with Elasticsearch and Kibana **9.3.3**;
   rerun the journey and import/verify the Kibana dashboard.
2. Measure the actual full course dataset and collect query plans/timings.
3. Review and merge PR #6 into `final_features`, then PR #5 into `develop`
   only after the owners accept the release checks. No merge was performed.
