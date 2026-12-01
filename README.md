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
| API documentation and testing | OpenAPI, Vitest, Supertest |
| Local development | Docker Compose |

## Team

| Member | Responsibility |
| --- | --- |
| Zaid Maraabeh | Cart, checkout, customer orders, merchant order handling, and sales reports |
| Mohammed Al-Omari | Accounts, sessions, store registration and approval APIs, products, and inventory |
| Abdulrahman Sawalmeh | Storefront, catalogue, and Elasticsearch product search |
| Abdalra'oof Jarrar | Administration dashboard, monitoring, and final integration |

## Project Status

Stage 1 provides accounts, sessions and merchant management. Stage 2 adds the public storefront, catalogue and Elasticsearch search. Stage 3 adds cart, cash-on-delivery checkout, customer and merchant orders, and store sales reports. Monitoring is a subsequent stage.




## Local Development (Windows PowerShell)

1. Start MySQL 8.4 and Redis. If you use Ubuntu on WSL, run `sudo service mysql start` and `sudo service redis-server start` in Ubuntu.
2. Load the course schema into your local `shopdb` database. On a fresh copy, apply these SQL files from `backend/sql/migrations/` in order. If you already applied one, continue with the next file.

   - `add_store_description_and_status.sql`
   - `create_users.sql`
   - `create_customer_addresses.sql`
   - `create_search_sync_queue.sql` (required for Stage 2; see search setup below)
   - `create_checkout_order_details.sql` (required for Stage 3)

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
