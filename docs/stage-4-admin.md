# Stage 4: administration, monitoring and end-to-end test

Stage 4 adds the platform administrator's tools (UC-16 to UC-19), structured application logs in Elasticsearch, a Kibana dashboard, and an end-to-end test of the whole purchase journey.

## What was added

### UC-16 Approve, reject and suspend merchants

Administrators list stores by status and search them by name. The allowed changes are:

| Action | From | To |
| --- | --- | --- |
| approve | PENDING | APPROVED |
| reject | PENDING | REJECTED |
| suspend | APPROVED | SUSPENDED |
| reinstate | SUSPENDED | APPROVED |

A change from any other status returns `409 INVALID_TRANSITION`. A suspended store disappears from the public catalogue and search, through the existing search sync queue.

### UC-17 Manage categories

- **Table:** a new `categories` table holds the allowed names. `products.category` stays a text column and the products table is unchanged. When a merchant creates or edits a product, the category must be an active category name, otherwise the API returns 400.
- **Create, rename, activate, deactivate, delete:**
  - Renaming a category also renames it on its products, in the same transaction.
  - Deactivating or deleting a category that products still use is blocked with `409`.
- **Lists:** `GET /api/categories` returns the active names. The merchant product form uses it as a dropdown.

### UC-18 Manage users

- **List:** administrators list users by role and status, and search by name or email.
- **Suspend and reinstate:**
  - A suspended user is signed out immediately and cannot sign in again (`403 ACCOUNT_SUSPENDED`).
  - Every authenticated request checks the status, so a session that is already open stops working too.
  - Suspending a merchant's account does not change their store. Use the stores page for that.
- **Blocked changes:** administrators cannot change their own status (`SELF_CHANGE`) or another administrator's status (`ADMIN_TARGET`).

Every store, user and category change is written to `admin_audit_log` in the same transaction, and also sent to the logs as an `admin.action` event.

### UC-19 Monitor the platform

`GET /api/admin/overview` returns:
- counts of users, stores, orders and products;
- daily orders and sales for the last 30 days;
- the search sync queue depth;
- the 20 latest admin actions;
- the health of MySQL, Redis, Elasticsearch and log shipping.

The `/admin` overview page shows this data and links to Kibana for request-level monitoring.

### Admin API

All routes below need a signed-in `ADMIN`. Other users get 401 or 403.

| Method and path | Purpose |
| --- | --- |
| `GET /api/admin/overview` | Platform overview (UC-19) |
| `GET /api/admin/stores?status=&q=&page=` | List stores |
| `PATCH /api/admin/stores/:storeId/:action` | `approve`, `reject`, `suspend` or `reinstate` |
| `GET /api/admin/users?role=&status=&q=&page=` | List users |
| `PATCH /api/admin/users/:userId/status` | Body `{ "status": "ACTIVE" \| "SUSPENDED" }` |
| `GET /api/admin/categories` | All categories with their product counts |
| `POST /api/admin/categories` | Body `{ "name": "..." }` |
| `PATCH /api/admin/categories/:categoryId` | Body `{ "name"?: "...", "isActive"?: true \| false }` |
| `DELETE /api/admin/categories/:categoryId` | Delete an unused category |

### Admin pages

- **Sign-in:** administrators sign in on `/merchant/login` and are sent to `/admin`.
- **Pages:**
  - `/admin`: overview;
  - `/admin/stores`;
  - `/admin/users`;
  - `/admin/categories`.
- **Confirmation:** destructive actions ask for confirmation first.

### Logging

The API writes structured JSON logs directly to an Elasticsearch data stream (`ELASTICSEARCH_LOG_STREAM`, default `souqhub-logs`). It reuses the existing Elasticsearch client and doesn't use Filebeat.

- **Batching:** logs are queued in memory and sent in bulk every 2 seconds, or every 500 events. Requests never wait for Elasticsearch.
- **When Elasticsearch is down:** the queue holds up to 5,000 events and then drops the oldest. It retries with backoff, and a final flush runs when the API stops.
- **Request events:** every request logs an `http.request` event with method, route template (for example `/api/orders/:orderId`), status and duration. The response carries an `X-Request-Id` header that matches the `requestId` field.
- **Business events:**
  - `auth.login_succeeded` and `auth.login_failed`;
  - `store.registered`;
  - `order.placed` and `order.status_changed`;
  - `admin.action`;
  - `http.unhandled_error`.
- **Turning it off:** set `ELASTICSEARCH_LOGS=false`.

### Kibana

`compose.search.yml` now also starts Kibana 9.3.3 on `http://localhost:5601`. The dashboard in `docs/kibana/souqhub-monitoring.ndjson` ("SouqHub platform monitoring") contains:
- request count;
- server errors (5xx);
- p95 latency;
- orders placed;
- requests over time by status;
- response time over time;
- busiest routes;
- order activity;
- sign-ins and admin actions;
- a table of recent admin actions.

## Setup

These steps add to the local setup in the [README](../README.md). Run the commands from the repository root unless a step says otherwise.

### 1. Apply the migrations

Apply the files in `backend/sql/migrations/` in this order. If you already applied some, continue with the next one. `create_admin_panel.sql` is new in Stage 4.

1. `add_store_description_and_status.sql`
2. `create_users.sql`
3. `create_customer_addresses.sql`
4. `create_search_sync_queue.sql`
5. `create_checkout_order_details.sql`
6. `create_admin_panel.sql`
7. `add_final_review_fields.sql`
8. `create_order_status_counts.sql` (maintenance window; see [final release](final-release.md))

`create_admin_panel.sql` makes these changes:
- adds `users.status` (`ACTIVE` by default);
- creates `categories` with the same character set and collation as `products.category`;
- fills `categories` with the category names that products already use;
- creates `admin_audit_log`.

It doesn't change or delete existing data. Then run `npx.cmd prisma generate` in `backend`.

### 2. Create the first administrator

Register a normal account on `/customer/register`, then promote it in MySQL:

```sql
UPDATE users SET role = 'ADMIN' WHERE email = 'you@example.com' AND role = 'CUSTOMER';
```

The new administrator signs in on `/merchant/login` and is sent to `/admin`. From there they can approve pending stores and manage users and categories.

### 3. Start Elasticsearch and Kibana

```powershell
docker compose -f compose.search.yml up -d
```

Wait until both containers are healthy (`docker compose -f compose.search.yml ps`). Kibana needs about a minute and up to 2 GiB of memory.

If the products index is new or out of date, rebuild it from `backend`:

```powershell
node --env-file-if-exists=.env --import tsx src/search/reindex.ts
```

Make sure `backend/.env` has the settings from `backend/.env.example`, including `ELASTICSEARCH_LOG_STREAM` and `ELASTICSEARCH_LOGS`. Then start or restart the API. Log shipping starts with the API, and Elasticsearch creates the data stream on the first event.

### 4. Import the Kibana dashboard

```powershell
curl.exe -X POST "http://localhost:5601/api/saved_objects/_import?overwrite=true" -H "kbn-xsrf: true" --form file=@docs/kibana/souqhub-monitoring.ndjson
```

The response should report `"success":true` with 12 objects. Open Kibana, go to **Dashboards**, then **SouqHub platform monitoring**. The panels fill in as the API handles requests.

## Tests

Both test suites use Node's built-in test runner (`node:test`) and `fetch`, with no extra test libraries. Run them from `backend`. Node 22.12 or newer is required.

### Unit tests

```powershell
npm.cmd test
```

These run every `test/**/*.test.ts` file, including the earlier stages' tests. The Stage 4 ones are `adminRules.test.ts` and `logQueue.test.ts`. They cover the store and user status rules, category name checks, category row conversion, and the log queue's batching, retry and drop behaviour. They don't need a database.

### End-to-end journey test

`test/journey.integration.ts` starts the API in-process against real MySQL, Redis and Elasticsearch. It walks through the whole journey:

1. A merchant registers a store and an administrator approves it.
2. The merchant adds products in an active category.
3. The products appear in the catalogue and in search.
4. A customer registers, adds an address, fills a cart and checks out.
5. The merchant processes the order and the sales report shows it.
6. The administrator checks suspension, category rename, delete and in-use rules, the self-change rule, and the overview.
7. The logs for these requests arrive in Elasticsearch.

The test writes data, so it needs **disposable resources**. It refuses to run unless all of these are true:
- `DB_HOST` is local;
- `DB_NAME` looks like `souqhub_stage4_test`;
- `REDIS_URL` names a numbered Redis database;
- the product alias and the log stream names contain `test`.

1. Create an empty MySQL database `souqhub_stage4_test`. Load the course schema into it and apply the seven migrations above. Products aren't needed, because the test creates its own.
2. Create the test configuration:

   ```powershell
   Copy-Item backend/.env.test.example backend/.env.test
   ```

   Fill in `DB_USER`, `DB_PASSWORD` and a `JWT_SECRET`. The defaults use Redis database 15, the alias `souqhub-test-products` and the data stream `souqhub-test-logs`, so your development data isn't touched.
3. With MySQL, Redis and Elasticsearch running, run from `backend`:

   ```powershell
   npm.cmd run test:journey
   ```

   The test rebuilds the test alias first, then runs the journey.
