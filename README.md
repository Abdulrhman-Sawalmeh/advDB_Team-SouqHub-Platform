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
