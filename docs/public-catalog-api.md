# Stage 2: Public catalogue API

MySQL is authoritative. All public reads are unauthenticated, read-only and exclude non-approved stores and inactive products. Product queries also match the product tenant ID with its store tenant ID. The catalogue exposes only selected public fields; no customer, order or account data. Out-of-stock active products remain visible with stockQty = 0. Checkout will revalidate stock and price in Stage 3.

Base URL: http://127.0.0.1:4000/api/catalog

| Method and path | Query parameters | Response |
| --- | --- | --- |
| GET /stores | page, pageSize | paginated public stores |
| GET /stores/:storeId | none | { store } |
| GET /products | page, pageSize, storeId, category | paginated public products |
| GET /products/:productId | none | { product } |
| GET /categories | page, pageSize | paginated category strings from visible products |

List response: { items, page, pageSize, hasMore }. Defaults: page=1, pageSize=24; max page=10000 and pageSize=100. Lists are ordered by ID (categories by name). An absent/non-public store or product detail returns 404; invalid IDs or list parameters return 400. A product list filtered to a non-public store is empty. No HTTP caching is enabled for this initial stage.

Example product:
```json
{
  "id": "9007199254740993",
  "title": "Example product",
  "category": "Books",
  "price": "12.50",
  "stockQty": 5,
  "storeId": 201,
  "store": { "id": 201, "name": "Example store", "slug": "example-store", "currency": "USD" }
}
```

Product IDs and prices are strings; store IDs are numbers as in the existing merchant API. Do not convert product IDs to JavaScript numbers. Currency is the store currency. No changes to product columns are introduced: product images and descriptions are absent from the course schema currently in the repository and are not fabricated.

## Verification

With the locked backend dependencies installed, run from backend:

```powershell
node --import tsx --test test/publicCatalog.test.ts
```

The HTTP contract tests inject a fake repository. They check request validation and serialization but do not prove the MySQL visibility predicates. For a real integration check, apply the existing Stage 1 migrations on a local development database, run Redis and MySQL, generate Prisma Client, and start the API using the root README.

1. Confirm GET /health/db returns 200.
2. Register and approve a test store using the existing Stage 1 APIs and create an active product. Verify list, category, detail and store-filter responses.
3. Create another pending store and verify its detail is 404 and it is absent from lists.
4. Disable the test product through the merchant API; check list/category and detail (404). Re-enable it and change stock/price; verify the new values.
5. Suspend the approved store via the existing admin API; verify its public store and product details are 404 and the lists exclude its data.
6. Check pagination with pageSize=1 and a second page, invalid IDs and query parameters. Use at least two approved stores to verify filters do not mix data.

These integration checks require a running local MySQL/Redis instance and test accounts. See [Elasticsearch search](elasticsearch.md), [storefront](storefront.md) and [cart handoff](stage-2-handoff.md). No catalogue cache is currently used.
