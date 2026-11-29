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
| Zaid Maraabeh | Cart, checkout, and customer orders |
| Mohammed Al-Omari | Merchant dashboard, inventory, and sales |
| Abdulrahman Sawalmeh | Storefront, product search, and monitoring |
| Abdalra'oof Jarrar | Authentication, authorization, and platform administration |

## Project Status

The project is in the initial setup phase. Local setup instructions will be added once the application structure and development environment are ready.




## Local Development (Windows PowerShell)

1. Start MySQL 8.4 and Redis. If you use Ubuntu on WSL, run `sudo service mysql start` and `sudo service redis-server start` in Ubuntu.
2. Load the course schema into your local `shopdb` database. On a fresh copy, apply these SQL files from `backend/sql/migrations/` in order. If you already applied one, continue with the next file.

   - `add_store_description_and_status.sql`
   - `create_users.sql`
   - `create_customer_addresses.sql`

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

See [Elasticsearch local setup, indexing and search](docs/elasticsearch.md).
