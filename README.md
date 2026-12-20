# SouqHub

SouqHub is a full-stack, multi-tenant e-commerce marketplace. Independent merchants share one platform, and each merchant can access and manage only their own store data.

This project is under development for the Advanced Database Systems course at An-Najah National University.

## Planned Features

- **Shoppers** can browse stores, search products, and build a cart. Registered customers can place, track, and cancel pending orders.
- **Merchants** can register a store, manage products and inventory, process orders, and view their store's sales.
- **Platform administrators** can approve or suspend merchants, manage users and categories, and monitor the platform.

Each cart and order is limited to one store. The initial release supports cash on delivery.

## Technology Stack

| Component | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Node.js, Express, TypeScript, Zod |
| Database | Shared course MySQL instance, Prisma ORM, raw SQL |
| Carts, sessions, and caching | Redis |
| Product search | Elasticsearch |
| Monitoring | Kibana |
| API documentation and testing | OpenAPI, Node.js built-in test runner (`node:test`) with `fetch` |
| Local development | Docker Compose |

## Team

| Member | Responsibility |
| --- | --- |
| Zaid Maraabeh | Cart, checkout, customer orders, merchant order handling, and sales reports |
| Mohammed Al-Omari | Accounts, sessions, store registration and approval APIs, products, and inventory |
| Abdulrahman Sawalmeh | Storefront, catalogue, and Elasticsearch product search |
| Abdalra'oof Jarrar | Administration dashboard, monitoring, and final integration |

## Project Status

Stage 1 provides accounts, sessions and merchant management. Stage 2 adds the public storefront, catalogue and Elasticsearch search. Stage 3 adds cart, cash-on-delivery checkout, customer and merchant orders, and store sales reports. Stage 4 adds the administration panel (merchants, users, categories and a platform overview), application logs in Elasticsearch with a Kibana dashboard, and an end-to-end test of the purchase journey.




## Local Development (Windows PowerShell)

Prerequisite: Node.js 22.12 or newer (`node --version`).

1. Start MySQL 8.4 and Redis. If you use Ubuntu on WSL, run `sudo service mysql start` and `sudo service redis-server start` in Ubuntu.
2. Load the course schema into your local `shopdb` database. On a fresh copy, apply these SQL files from `backend/sql/migrations/` in order. If you already applied one, continue with the next file.

   - `add_store_description_and_status.sql`
   - `create_users.sql`
   - `create_customer_addresses.sql`
   - `create_search_sync_queue.sql` (required for Stage 2; see search setup below)
   - `create_checkout_order_details.sql` (required for Stage 3)
   - `create_admin_panel.sql` (required for Stage 4)
   - `add_final_review_fields.sql` (required for final review fixes; invalidates old sessions)
   - `create_order_status_counts.sql` (pause order writers, backfill and install triggers before restarting; see final release guide)

3. From the repository root, install the locked dependencies and create your local configuration.

   ```powershell
   npm.cmd ci --prefix backend
   npm.cmd ci --prefix frontend
   Copy-Item backend/.env.example backend/.env
   ```

   If `backend/.env` already exists, open it and add the missing settings. Fill in your local MySQL credentials and set `JWT_SECRET` to the value printed by:

   ```powershell
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

4. Generate Prisma Client and start the API.

   ```powershell
   Set-Location backend
   npx.cmd prisma generate
   npm.cmd run dev
   ```

5. In a second terminal, from the repository root, start Next.js.

   ```powershell
   npm.cmd run dev --prefix frontend
   ```

   The frontend runs at `http://localhost:3000`. The API runs at `http://127.0.0.1:4000`. Check `http://127.0.0.1:4000/health/db` to verify the database connection.

## Product search (Stage 2)

Before starting the backend for Stage 2, start Elasticsearch from the repository root (`docker compose -f compose.search.yml up -d`), apply the search queue migration once and wait for Elasticsearch to be healthy. From `backend`, with the local `.env` configured, run `node --env-file-if-exists=.env --import tsx src/search/reindex.ts`. Then start the API and frontend. Ordinary catalogue browsing remains available if Elasticsearch is temporarily unavailable.

See [Elasticsearch local setup, indexing and search](docs/elasticsearch.md), [public catalogue API](docs/public-catalog-api.md), [storefront](docs/storefront.md) and [Stage 2 handoff to Stage 3](docs/stage-2-handoff.md).

## Stage 3 shopping and orders

See [cart operations](docs/stage-3-cart.md) and [checkout, orders and merchant reports](docs/stage-3-orders.md) for setup and verification.

## Stage 4 administration and monitoring

See [Stage 4: administration, monitoring and end-to-end test](docs/stage-4-admin.md) for full details. In short:

1. Apply `create_admin_panel.sql` after the other migrations (see step 2 above), then run `npx.cmd prisma generate` in `backend`.
2. Register an account and promote it to administrator in MySQL:

   ```sql
   UPDATE users SET role = 'ADMIN' WHERE email = 'you@example.com' AND role = 'CUSTOMER';
   ```

   Administrators sign in on `/merchant/login` and are sent to `/admin`.
3. Add the new logging settings from `backend/.env.example` (`ELASTICSEARCH_LOG_STREAM`, `ELASTICSEARCH_LOGS`) to `backend/.env`.
4. Start Elasticsearch and Kibana with `docker compose -f compose.search.yml up -d`, run the search reindex (see Stage 2 above), then start the API.
5. Import the Kibana dashboard and open it at `http://localhost:5601` under **Dashboards**, then **SouqHub platform monitoring**:

   ```powershell
   curl.exe -X POST "http://localhost:5601/api/saved_objects/_import?overwrite=true" -H "kbn-xsrf: true" --form file=@docs/kibana/souqhub-monitoring.ndjson
   ```

6. Run the tests from `backend`. They use `node:test`, so no extra test packages are needed:
   - `npm.cmd test` runs the unit tests;
   - `npm.cmd run test:journey` runs the end-to-end journey against a disposable test database. Copy `backend/.env.test.example` to `backend/.env.test` first; the doc explains the setup.

### Changes to files from earlier stages

Stage 4 had to change some files written by other team members. Each change and its reason:

**Backend**

| File | Change | Why |
| --- | --- | --- |
| `backend/src/routes/auth.ts`, `cart.ts`, `customerAddresses.ts`, `customerProfile.ts`, `merchantStores.ts`, `orders.ts`, `storeRegistration.ts` | Use the new shared auth middleware (`backend/src/auth/middleware.ts`) instead of each route reading the session itself | A suspended user must be rejected on every request (`403 ACCOUNT_SUSPENDED`), not only at sign-in. Login and the order and store routes also write log events. |
| `backend/src/routes/merchantProducts.ts` | Shared auth, and the product category is checked against active categories | UC-17: products may only use categories the administrator allows |
| `backend/src/routes/adminStores.ts` | Removed; replaced by `backend/src/routes/admin.ts` | The store approval API became part of the full admin API (UC-16 to UC-19) |
| `backend/src/server.ts` | App setup moved to `backend/src/app.ts`; logs are flushed on shutdown | The journey test starts the same app in-process |
| `backend/src/search/client.ts` | Product alias can be set with `ELASTICSEARCH_PRODUCT_ALIAS` | The journey test uses its own index and never touches development data |
| `backend/prisma/schema.prisma`, `backend/package.json`, `backend/.env.example`, `compose.search.yml`, `.gitignore` | New tables and columns, `test` and `test:journey` scripts, Node 22.12 or newer, logging settings, Kibana service, `.env.test.example` | Stage 4 setup |

**Frontend**

| File | Change | Why |
| --- | --- | --- |
| `frontend/src/app/merchant/login/page.tsx` | Administrators are sent to `/admin`; a suspended account sees its own message | Administrators share the sign-in page; UC-18 suspension |
| `frontend/src/app/merchant/products/page.tsx` | Category is a dropdown loaded from `/api/categories`; the sign-in link uses `SessionLinks` | UC-17: only active categories are accepted |
| `frontend/src/components/storefront/Catalogue.tsx` (site header) | Sign-in, register and open-store links replaced by `SessionLinks` (`frontend/src/components/SessionLinks.tsx`) | Signed-in users saw "تسجيل الدخول". They now see their name, a link to their area (store pages or `/admin`) and a sign-out button. |
| `frontend/src/app/merchant/orders/page.tsx`, `merchant/settings/page.tsx` | Hardcoded sign-in link replaced by `SessionLinks` | Same reason |
| `frontend/src/app/customer/orders/page.tsx`, `customer/addresses/page.tsx`, `customer/profile/page.tsx`, `customer/register/page.tsx`, `checkout/page.tsx` | Hardcoded sign-in link replaced by `SessionLinks` | Same reason |
| `frontend/next.config.ts` | Rewrites for `/api/admin/*` and `/api/categories` | Sends the new API routes to the backend |

## Final review fixes

See [Final review setup and checks](docs/final-review.md). Apply the new additive migration before running the new code. The OpenAPI specification and local Swagger UI are at `http://localhost:4000/api/openapi.json` and `http://localhost:4000/api/docs`.

## Final submission and advanced database evidence

- [Final requirements and evidence checklist](docs/final-submission-checklist.md)
- [Full schema installation and ERD](docs/schema-erd.md)
- [Advanced database lab: partitioning, sharding, GTID replication, failover, concurrency and PITR](docs/advanced-database.md)
- [Real advanced lab outputs](docs/advanced-lab-evidence.txt)
- [Full-scale synthetic benchmark and regression checks](docs/final-review-verification.md)

The advanced lab is optional and isolated from the normal marketplace configuration.

- [Final release and video demonstration guide](docs/final-release.md)
- [Final measured API and browser Network performance](docs/course-scale-performance.md)
- [Team contributions](docs/contributions.md)
