# Stage 2 handoff — storefront and search to Stage 3

## Start and verify

After Stage 2 has been reviewed and merged, pull develop and follow the root README. Use a local development database; do not apply migrations or test mutations against the shared course database without team approval. Apply existing Stage 1 migrations in order, then create_search_sync_queue.sql once. Start MySQL, Redis and Elasticsearch 9.3.3, configure backend/.env locally, generate Prisma Client, and rebuild the product alias once before starting the API. See [Elasticsearch setup](elasticsearch.md) for exact commands and recovery instructions. Start the frontend from the root.

- Public storefront: http://localhost:3000/products
- Public API: GET /api/catalog/products, /products/:productId, /stores, /categories and /search (under /api/catalog).
- Search health: http://localhost:4000/health/search
- Sample product response and pagination: [public catalogue API](public-catalog-api.md).

## Proposed cart integration contract — confirm with Zaid

POST /api/cart/items
Content-Type: application/json

```json
{
  "storeId": 201,
  "productId": "12020",
  "quantity": 1
}
```

The sample IDs are local fixtures, not guaranteed on other machines. Use the current product response: storeId is a positive unsigned 32-bit integer, productId is a canonical positive unsigned BIGINT decimal string, and quantity is a positive integer within the available stock. Preserve product IDs as strings in state, JSON, URL paths, Redis and search. Never convert them to JS Number. Send only these fields; never trust a client-supplied price, tenant, availability or total. Price in the public response is a decimal string, and store.currency is the currency.

The Stage 3 API must validate that the product belongs to the selected store and its tenant, is active and the store approved. One cart belongs to one store. Do not silently replace a different-store cart; obtain confirmation. Guest and signed-in carts, session handling, response/error schema, quantity upper bounds, cross-store confirmation flow and actual route implementation belong to Stage 3 and should be agreed before integration. This endpoint is a proposal, not an implemented or mutually approved API. The product detail page has a placeholder for future cart controls; no fake cart actions are provided.

## Checkout and search consistency

MySQL is authoritative for price, inventory, store status and product visibility. Revalidate all at checkout, and make stock decrement, order and line-item writes atomic. Cancellation must restore stock only once. Existing product UPDATE triggers enqueue changes within the same transaction; rollback does not commit a marker. Checkout/cancellation do not need direct Elasticsearch calls. No catalogue cache is used. Search is eventually consistent and the worker retries after an outage; API rehydrates visible products from MySQL. Do not rely on search to authorize purchase or reserve stock.

## Verification evidence (local development, 2026-11-29)

- Backend tests: 10 passed, 0 failed (catalogue, search model and sync behavior).
- Frontend ESLint and production build/TypeScript passed; static generation 16/16.
- Local Elasticsearch alias rebuilt with 3 public products. Search for Charger, typo Chager, category, price and sorting tested; user confirmed the six storefront search checks passed.
- Direct SQL price and stock changes, hide/show and suspend/approve reflected automatically in the index. Elasticsearch outage retained a pending marker; restart replayed the price change (4500 cents) and drained the queue.
- Authenticated merchant UI edit of Samsung Galaxy S25 synchronized price 74999 cents and stock 12; new Wireless Mouse (12022) was searchable, hide removed it from search, show restored it. The earlier failed edit did not recur; root cause was not established.
- Two approved stores (201/tenant 181 and 202/tenant 182): search by store returned four and one products respectively, all with the correct store ID. Merchant 2 requesting store 201's management list received Store not found. This verifies the tested read path, not every authorization path.
- Transaction rollback: updating product 12020 stock to 1 created a marker inside the transaction; ROLLBACK restored stock 40 and removed the marker.
- The final storefront visual changes require a fresh local lint/build and navigation/filter check before merge. The cart contract still requires Zaid's confirmation.

## Handoff checklist

- Reviewer verifies the Stage 2 diff and local acceptance evidence.
- Confirm the proposed cart contract with Zaid and coordinate product stock writes.
- Merge reviewed Stage 2 into develop only after approval.
- Zaid starts Stage 3 from updated develop and follows the existing MySQL/Redis and search setup.
