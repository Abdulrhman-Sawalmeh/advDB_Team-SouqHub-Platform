# Stage 2 — Elasticsearch foundation

Version 9.3.3 matches the sequential team guide's proposed version; Kibana should use the same version in Stage 4. The separate compose file does not replace existing MySQL or Redis containers. Security is disabled ONLY for loopback-bound local development. Do not use this configuration on a shared/public server. Keep MySQL authoritative.

## Start from repository root (PowerShell)

```powershell
docker compose -f compose.search.yml up -d
docker compose -f compose.search.yml ps
curl.exe http://127.0.0.1:9200
```

The backend defaults to http://127.0.0.1:9200, so existing .env files do not need changes for this setup. For a secured environment configure ELASTICSEARCH_URL (HTTPS) and ELASTICSEARCH_API_KEY in backend/.env, never in frontend or Git.

## Index / resync

From backend, with the existing local .env and MySQL running:

```powershell
node --env-file-if-exists=.env --import tsx src/search/reindex.ts
```

Apply the sync migration below before accepting catalogue writes; pausing writes during a manual rebuild is recommended for predictable results. The command scans only public products by keyset in batches of 500, creates a new generation with explicit mapping, checks bulk failures and document count, then atomically switches the souqhub-products alias. Previous generations are retained; inspect them before any manual cleanup. Run one rebuild at a time. The rebuild and automatic sync worker share a MySQL advisory lock; committed updates during rebuilding remain queued for replay.

```powershell
curl.exe "http://127.0.0.1:9200/souqhub-products/_count"
curl.exe "http://localhost:4000/health/search"
curl.exe "http://localhost:4000/api/catalog/search?q=Charger"
curl.exe "http://localhost:4000/api/catalog/search?category=Electronics&minPrice=20&maxPrice=900&currency=USD&sort=price_asc"
```

The search route accepts q, category, storeId, currency, minPrice, maxPrice, sort (relevance, price_asc, price_desc, title_asc), page, pageSize. It uses Elasticsearch full-text matching with fuzziness, exact filters, and deterministic sorting. Prices are integer cents in the index and strings in public responses; currency filters avoid comparing unlike currencies (otherwise numeric sorting is nominal, not FX-adjusted). The result window is bounded to 10,000 documents including one lookahead. Search hit IDs are rehydrated from MySQL to prevent stale hidden products or suspended stores from being returned. During synchronization delay or outage, outdated text matches, missing new products, sparse pages or stale sort order may occur; the worker retries queued changes. Search returns 503 when unavailable; ordinary catalogue routes continue working.

## Tests

From backend:

```powershell
node --import tsx --test test/publicCatalog.test.ts test/search.test.ts test/searchSync.test.ts
```

Unit tests do not require Elasticsearch; actual startup, indexing and search must be tested locally. The storefront search controls are described below.

References: https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-with-docker and https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk

## Automatic synchronization (required migration)

Apply backend/sql/migrations/create_search_sync_queue.sql once, after the Stage 1 migrations and before accepting writes. The script creates one InnoDB queue table and four triggers; no existing rows are changed. Apply as an administrator with TRIGGER privilege; the backend account needs SELECT/DELETE on the queue (existing shopdb-wide DML grants suffice). With binlogging enabled, trigger creation may also require the appropriate server administrator privilege. Do not rerun blindly if a statement fails; inspect SHOW TRIGGERS and the table first.

Local Docker commands, from the repository root (stop the backend before applying the migration):

```powershell
docker cp ./backend/sql/migrations/create_search_sync_queue.sql souqhub-mysql:/tmp/search-sync.sql
docker exec -it souqhub-mysql mysql -u root -p shopdb -e "source /tmp/search-sync.sql"
docker exec -it souqhub-mysql mysql -u root -p -e "SHOW TRIGGERS FROM shopdb;"
```

Rebuild once after applying this migration, then start the backend. The worker polls committed changes and updates/deletes documents through the existing alias. Each marker is coalesced by kind and ID, and acknowledgement checks the observed revision so concurrent changes are retained. Elasticsearch failures keep the queue intact and retry with backoff up to 30 seconds. A single worker/rebuild lock serializes index writes across backend processes. The worker reads the latest MySQL state and refreshes Elasticsearch before acknowledging. No cache is used. Checkout and cancellation stock changes from Stage 3 are captured by product UPDATE triggers without additional application hooks. Direct SQL changes are captured too (ordinary INSERT/UPDATE/DELETE; not TRUNCATE or DDL). This is eventual consistency, not a distributed transaction. The public API still rechecks MySQL visibility.

Verification: change a product price/title/stock, create a product, hide and show it, and suspend/approve a test store. After the worker drains, verify search results and raw index documents. Stop Elasticsearch, edit a test product, inspect the queued marker, start Elasticsearch, and verify the change is replayed. Test a rollback leaves no new marker. Query queue count via MySQL: SELECT COUNT(*) FROM search_sync_queue; it should return zero after successful processing. Run one rebuild at a time and retain prior index generations until reviewed.

Run unit tests from backend:
```powershell
node --import tsx --test test/publicCatalog.test.ts test/search.test.ts test/searchSync.test.ts
```

## Storefront search

Open http://localhost:3000/products. Ordinary browsing (including category/store links) uses MySQL. Submitting the search form uses /api/catalog/search through the existing Next.js rewrite. Search parameters are stored in the page URL, survive refresh/back navigation, and are preserved by pagination; submitting new filters starts at page 1. Search failures show retry and a link to ordinary browsing. Category and store filters use named dropdowns when the full list fits within 100 entries; otherwise suggestions and manual entry remain available, with links to the full lists. Price and currency are grouped in expandable advanced filters. Currency is optional; choose one for meaningful price comparisons. No additional frontend dependencies or environment variables are required.

Local acceptance checks: search Charger and Chager; filter Electronics and USD with price 20–100; sort price ascending/descending and title; select a store; open product details; clear filters; refresh a filtered URL and test Back; check empty results and an invalid price range. Stop Elasticsearch and verify search shows retry while ordinary browsing still works, then start it again. Verify frontend lint and production build before merging.
