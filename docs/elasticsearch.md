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

For this initial stage pause catalogue writes while rebuilding. The command scans only public products by keyset in batches of 500, creates a new generation with explicit mapping, checks bulk failures and document count, then atomically switches the souqhub-products alias. Previous generations are retained; inspect them before any manual cleanup. Run one rebuild at a time. This phase does not yet include automatic synchronization.

```powershell
curl.exe "http://127.0.0.1:9200/souqhub-products/_count"
curl.exe "http://localhost:4000/health/search"
curl.exe "http://localhost:4000/api/catalog/search?q=Charger"
curl.exe "http://localhost:4000/api/catalog/search?category=Electronics&minPrice=20&maxPrice=900&currency=USD&sort=price_asc"
```

The search route accepts q, category, storeId, currency, minPrice, maxPrice, sort (relevance, price_asc, price_desc, title_asc), page, pageSize. It uses Elasticsearch full-text matching with fuzziness, exact filters, and deterministic sorting. Prices are integer cents in the index and strings in public responses; currency filters avoid comparing unlike currencies (otherwise numeric sorting is nominal, not FX-adjusted). The result window is bounded to 10,000 documents including one lookahead. Search hit IDs are rehydrated from MySQL to prevent stale hidden products or suspended stores from being returned. Before automatic sync is added, outdated text matches, missing new products, sparse pages or stale sort order may occur; rebuild after changes. Search returns 503 when unavailable; ordinary catalogue routes continue working.

## Tests

From backend:

```powershell
node --import tsx --test test/publicCatalog.test.ts test/search.test.ts
```

Unit tests do not require Elasticsearch; actual startup, indexing and search must be tested locally. Next steps: synchronize product/store changes and integrate search controls into the storefront.

References: https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-with-docker and https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk
