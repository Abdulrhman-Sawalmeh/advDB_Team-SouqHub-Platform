# Final review fixes and verification

## Existing installation

Back up the disposable development/test database first. Apply
`backend/sql/migrations/add_final_review_fields.sql` once, after
`create_admin_panel.sql` (do not apply it twice). Then in backend run
`npm ci`, `npx prisma generate`, `npx tsc --noEmit` and `npm test`.
Also apply `create_order_status_counts.sql` with all order writers stopped and verify the reconciliation SQL before restarting, as documented in [final-release.md](final-release.md).
Existing sessions deliberately require a new login: tokens now contain the
database session version. The same version is incremented on account status
transitions and password changes. Customer cart operations lock the same user
row as checkout and remove already purchased revisions before editing.

## Full local Docker stack (optional)

1. Put the **unmodified course base schema** (structure only) at
   `local/course-schema.sql`. This directory is ignored by Git. Do not add
   an existing application dump or credentials to the repository.
2. Set `DB_PASSWORD`, `MYSQL_ROOT_PASSWORD` and a 64-character hex
   `JWT_SECRET` in the root ignored `.env`. Use unique local secrets.
3. From the repository root:
   ```sh
   docker compose -f compose.search.yml -f compose.full.yml config
   docker compose -f compose.search.yml -f compose.full.yml up -d --build
   docker compose -f compose.search.yml -f compose.full.yml exec backend node --import tsx src/search/reindex.ts
   ```
4. Open http://localhost:3000, API docs at http://localhost:4000/api/docs,
   and Kibana at http://localhost:5601. Follow the existing admin setup and
   dashboard import instructions in [Stage 4](stage-4-admin.md).

The SQL init mounts apply only to a **new** MySQL volume. Existing databases
need the additive migration manually. Do not delete existing volumes to
migrate. This unsecured local stack is not a production deployment.

## Functional notes

- Products support optional descriptions and one HTTPS image URL. Store
  settings support optional logo URL, contact email and contact phone.
  Images load in the browser, never from the backend; broken URLs show
  the existing fallback. No file upload or multi-image gallery is provided.
- Registration signs in the customer and merges their guest cart; if Redis
  is unavailable, the account is still created and can sign in later.
- Password change requires the current password and a new password, then
  invalidates all sessions. A fresh login is required.
- Sales reports include daily results, totals grouped by currency, and the
  ten best-selling products by quantity for paid/delivered orders.
- Redis caches Elasticsearch candidate IDs for at most 15 seconds on the
  first three search pages; MySQL still verifies visibility, price and stock.
  Search sync rotates the cache revision; after an independent reindex or
  Redis failure the short TTL bounds stale candidates. Search falls back to
  Elasticsearch when Redis is unavailable.
- Swagger UI is served locally and the OpenAPI document lists API routes
  and request schemas; most response schemas are intentionally generic.

## Test and performance checklist

Use only a disposable database and separate Redis database and Elasticsearch
aliases. Apply **all eight** migrations before running the existing
`npm run test:journey` and checkout integration test (see Stage 3 docs).
The journey tests now also exercise automatic login, stale purchased cart
cleanup, session revocation across suspension/reactivation, password change,
and period/top-product report results.

For the course-scale dataset, inspect `SHOW INDEX FROM orders;` first.
On a disposable copy, apply candidate indexes in
`backend/sql/optional/report_indexes.sql` only if equivalent indexes are
absent. Compare query plans and timings **before and after** with
`EXPLAIN ANALYZE` on the sales report date-range query, top-product join,
admin daily aggregation and status counts. Record dataset size, test
hardware, warm/cold cache and timing. Index construction may take considerable
time and disk on a 50M-row database. The synthetic course-scale measurements are recorded in
[the verification report](final-review-verification.md); results on the
original course dataset still need to be measured if supplied. The later [final synthetic scale test](course-scale-performance.md) passed every sampled API and browser Network limit after adding the exact summary table.

### Independent integration regression

With the same disposable MySQL/Redis test configuration described above
(and all eight migrations applied), the final review also has an independent
integration test that does not require Elasticsearch. From `backend`:

```sh
node --env-file=.env.test --import tsx --test test/finalReview.integration.ts
```

It starts its own API server, tests store/product metadata, tenant isolation,
automatic login, a concurrent cart edit/checkout, recovery of a purchased cart
revision, order totals, session revocation, password change and real Redis
candidate-cache invalidation. The complete Stage 4 journey is still necessary
for Elasticsearch synchronization and log shipping. See
[recorded verification results](final-review-verification.md).

### Exact six-service verification (Docker required)

On a clean checkout with Docker/Compose, Node 22+, curl, jq, and openssl
installed, run from the repository root:

```sh
bash scripts/verify-compose.sh
```

The script creates an isolated temporary Compose project and test-only
databases, imports the structure-only fixture, uses random temporary
credentials, runs the checkout and final-review integration and the entire
Stage 4 journey, verifies Elasticsearch/Kibana **9.3.3**, and imports the
monitoring dashboard. Its ports must be free. It refuses to overwrite an
existing `local/course-schema.sql` and cleans up only its own Compose project.
The verification workflow in GitHub Actions runs the same script on the final
review branch. It must complete successfully before its results are claimed.

### Course-scale synthetic benchmark

The course asks for approximately 50 million **orders and events combined**,
with skewed store sizes. A repeatable synthetic seed is available in
`backend/sql/benchmark/seed-scale.sh`. It creates 200 stores, 6 million orders,
6 million order items, and 44 million events (50 million orders plus events),
with 80% of rows belonging to 10 large stores. These are artificial rows, not
the original course dataset. Use an empty, disposable local database named
`souqhub_benchmark_test` (or suffixed `souqhub_benchmark_test_...`) initialized
with the structure-only fixture and all eight migrations. Allow substantial
disk space and time, and use a local benchmark user. Example inside a shell
where the test account password is provided through a protected option file or
`MYSQL_PWD`:

```sh
export DB_HOST=127.0.0.1 DB_PORT=3306 DB_NAME=souqhub_benchmark_test DB_USER=benchmark
bash backend/sql/benchmark/seed-scale.sh
```

Smaller dry runs can override `ORDER_ROWS`, `EVENT_ROWS` and `BATCH_SIZE`.
This seed refuses a nonempty database or a non-loopback host. Run
`backend/sql/benchmark/report-plans.sql` three times against the disposable
database before and after the optional report indexes, which should never be
applied to the shared database automatically. Record the root operator
last-row times, configuration and row counts.
