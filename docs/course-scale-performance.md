# Course-scale evidence (T01, T02 and HTTP)
Measured December 20, 2026 against a disposable **synthetic** copy with 200 stores,
6,000,000 orders, 44,000,000 events and 6,000,000 order items (80% of orders
concentrated in ten stores). See [initial row counts](scale50-benchmark-evidence.txt).
No full course database dump was available; the original handout explicitly specifies mock data with these counts/skew. If a separate dataset is supplied, repeat these checks on a disposable copy.
The controlled ten-query workload ran each query three times on native MySQL 8.4.9.
Ranking below is by mean duration after indexing. The three candidate indexes
were made invisible for the baseline and visible for the comparison; the query
shape (including the tuned join order) was the same in both cases.

| Rank | Query | Mean ms before | Mean ms after | Rows examined (3 runs) before → after | Root cause / plan |
|---:|---|---:|---:|---:|---|
| 1 | Platform order statuses | 2843.143 | 1167.019 | 18000015 → 18000000 | Exact all-history count still scans 6M entries; covering status index avoids temp aggregation |
| 2 | Platform daily totals | 1288.873 | 421.442 | 18000090 → 720090 | Full scan becomes date-index range |
| 3 | Large merchant top products | 546.617 | 56.702 | 1486092 → 103692 | Tenant/store historical scan becomes scoped date range; ordered join to order items/products |
| 4 | Large merchant daily sales | 532.627 | 37.372 | 1440090 → 57690 | Tenant/store historical scan becomes scoped date range |
| 5 | Visible categories | 2.466 | 1.867 | 8403 → 6603 | Distinct active products and store join |
| 6 | Merchant order list | 1.749 | 1.443 | 63 → 891 | Changed index choice scans more entries; still fast |
| 7 | Store product page | 0.628 | 0.210 | 60 → 60 | Indexed store lookup and join |
| 8 | Stores page | 0.119 | 0.087 | 75 → 75 | Bounded primary scan |
| 9 | Product detail | 0.100 | 0.085 | 3 → 3 | Primary key lookups |
| 10 | Store detail | 0.051 | 0.052 | 3 → 3 | Primary key lookup |

Full ranked Performance Schema digests and 20 actual EXPLAIN ANALYZE plans are in
[raw evidence](course-scale-ten-query-evidence.txt). This is a controlled workload,
not a claim that these are the ten slowest statements in historical production traffic.
To reproduce, load the scale fixture and optional report indexes on a disposable
copy following the benchmark instructions, then run
`DB_HOST=127.0.0.1 DB_NAME=souqhub_benchmark_test_scale50 DB_USER=root BENCHMARK_OUTPUT=/tmp/souqhub-ten bash scripts/benchmark-ten-queries.sh`.
Supply credentials through standard protected MySQL client configuration.

**Index costs:** allocated InnoDB pages from mysql.innodb_index_stats are
128,630,784 bytes (created_at), 101,318,656 (status) and 184,352,768 (tenant/store/date),
total 414,302,208 bytes (~395.1 MiB). In separate cloned order tables, three
200,000-row INSERT SELECT runs without vs with the three indexes showed
median client elapsed time 1,212 vs 1,720 ms, ~41.9% extra. Both clones
omit FKs; this estimates index maintenance cost, not production checkout latency.

## Actual HTTP latency on the synthetic dataset
Production Next.js build, real backend, MySQL 8.4.9, Redis 7.4.7, native ES 8.17.0
(local fallback; exact ES/Kibana 9.3.3 separately exercised in real Compose CI).
Three requests per endpoint, not paint time, concurrency/load percentiles or
a guarantee of performance on other machines.

| HTTP endpoint | Trials (ms) | Median | Target | All 3 pass? |
|---|---|---:|---:|---|
| Store detail | 7.7, 8.9, 5.2 | 7.7 | 1000 | Yes |
| Store products | 17.9, 8.4, 7.8 | 8.4 | 1000 | Yes |
| Search | 132.1, 7.5, 6.8 | 7.5 | 2000 | Yes |
| Large merchant sales | 448.6, 114.1, 117.1 | 117.1 | 2000 | Yes |
| Admin dashboard | 2933.1, 812.5, 836.0 | 836.0 | 2000 | **No — first request** |
| Checkout | 51.4, 12.7, 12.1 | 12.7 | 1000 | Yes |

Buyer order history contained three new orders; a different store's sales endpoint
returned 404 to the merchant. The first admin response missed the target in this historical baseline. The final retest below resolves the observed bottleneck; it must be repeated on the team deployment for the video.

The HTTP harness is `scripts/benchmark-fullscale-http.mjs`; it expects a running
locally routed frontend, disposable benchmark database and synthetic merchant/admin
credentials. Never run it against production: it registers a shopper, modifies
synthetic stock and places three genuine orders.

## Final retest — exact transactional summary and browser, Dec 20
The new `order_status_counts` table is backfilled under stopped writers, then maintained
by triggers inside each order INSERT, UPDATE and DELETE transaction. The API aggregates
the small summary rather than scanning all orders. Real reconciliation returned **zero
mismatches** both before and after checkout; at baseline there were 1,000 summary
groups and 6,000,003 orders (three prior synthetic checkout rows remain).
EXPLAIN ANALYZE of the final status query took 0.967 ms and scanned 1,000 summary rows.
The daily report still uses the date-range index. Summary triggers add write maintenance;
checkout times include this cost. Per-store grouping avoids a single global counter,
but hot buckets can contend; ordered locking and bounded retry remain important.

| HTTP endpoint | 3 trials (ms) | Median | Requirement | Pass |
| --- | --- | ---: | ---: | --- |
| Store detail | 7.6, 3.7, 3.6 | 3.7 | 1000 | 3/3 |
| Store products | 13.7, 6.6, 4.9 | 6.6 | 1000 | 3/3 |
| Product search | 144.4, 8.2, 7.6 | 8.2 | 2000 | 3/3 |
| Merchant sales | 279.9, 112.5, 111.5 | 112.5 | 2000 | 3/3 |
| Admin overview | 749.5, 519.9, 514.7 | 519.9 | 2000 | 3/3 |
| Checkout | 74.9, 17.4, 22.5 | 22.5 | 1000 | 3/3 |

First tested admin response improved from 2,933.1 to 749.5 ms (74.45% reduction).
The numbers are separate local runs, not a controlled hardware-cold-cache comparison.
A real headless Chromium browser drove the Arabic UI, including account registration,
cart, checkout, address and history, merchant sales and admin overview. Network resource
durations (ms): store detail 9.6; store products 29.9; search 59.6; checkout 22.8;
large merchant report 123.0; admin overview 540.4. All six passed; cross-tenant sales
returned 404. These are successful API resource durations from the browser, not total
rendering time, concurrent-load or p99 guarantees. See [raw final evidence](final-release-evidence.txt).

### Current ten-query rank after the summary optimization
Controlled workload; each statement ran three times, mean duration sorted descending.
Raw digests and all ten EXPLAIN ANALYZE outputs are appended to [final release evidence](final-release-evidence.txt).

| Rank | Query | Mean ms | Rows examined (3 runs) |
| ---: | --- | ---: | ---: |
| 1 | Platform daily | 425.042 | 720090 |
| 2 | Merchant top products | 73.517 | 103692 |
| 3 | Merchant daily | 36.693 | 57690 |
| 4 | Categories | 2.142 | 6603 |
| 5 | Merchant order list | 1.327 | 615 |
| 6 | Platform status summary | 0.931 | 3015 |
| 7 | Store products | 0.508 | 60 |
| 8 | Product detail | 0.108 | 3 |
| 9 | Stores page | 0.099 | 75 |
| 10 | Store detail | 0.049 | 3 |

Run `BENCHMARK_OUTPUT=/tmp/final-digests bash scripts/benchmark-final-digests.sh`
on the same dedicated synthetic benchmark DB with protected local DB connection
environment. This resets server-wide digest summaries and is not for production.
