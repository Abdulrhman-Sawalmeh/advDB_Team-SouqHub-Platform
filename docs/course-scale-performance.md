# Course-scale evidence (T01, T02 and HTTP)
Measured December 20, 2026 against a disposable **synthetic** copy with 200 stores,
6,000,000 orders, 44,000,000 events and 6,000,000 order items (80% of orders
concentrated in ten stores). See [initial row counts](scale50-benchmark-evidence.txt).
The provided original dataset and actual team deployment still need to be measured.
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
returned 404 to the merchant. The first admin response missed the target; document
this honestly and further optimize/test exact all-history counts before claiming
all dashboard requests meet the instructor's threshold. Browser Network timings
on the team's supplied data are still needed for the video.

The HTTP harness is `scripts/benchmark-fullscale-http.mjs`; it expects a running
locally routed frontend, disposable benchmark database and synthetic merchant/admin
credentials. Never run it against production: it registers a shopper, modifies
synthetic stock and places three genuine orders.
