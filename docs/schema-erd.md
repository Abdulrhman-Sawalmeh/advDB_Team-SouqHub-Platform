# SouqHub database schema and ERD

The complete reproducible DDL is the [course structure-only fixture](../backend/test/fixtures/course-schema.sql)
followed, in this order, by the eight versioned files in [migrations](../backend/sql/migrations):
`add_store_description_and_status.sql`, `create_users.sql`, `create_customer_addresses.sql`,
`create_search_sync_queue.sql`, `create_checkout_order_details.sql`, `create_admin_panel.sql`,
`add_final_review_fields.sql`, `create_order_status_counts.sql`. The authoritative ORM mapping is [schema.prisma](../backend/prisma/schema.prisma).
Optional indexes are separately documented in [report_indexes.sql](../backend/sql/optional/report_indexes.sql).
The diagram emphasizes actual foreign keys and the tenant/store scoping columns; it is not a substitute for DDL.

```mermaid
erDiagram
  TENANTS ||--o{ STORES : contains
  TENANTS o|--o{ USERS : merchant_membership
  STORES ||--o{ CUSTOMERS : owns
  STORES ||--o{ PRODUCTS : owns
  STORES ||--o{ ORDERS : owns
  STORES ||..o{ ORDER_STATUS_COUNTS : derived_counts
  CUSTOMERS ||--o{ ORDERS : places
  ORDERS ||--o{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : purchased
  ORDERS ||--o{ PAYMENTS : payment
  USERS ||--o{ CUSTOMER_ADDRESSES : has
  USERS ||--o{ CHECKOUT_ORDER_DETAILS : places
  ORDERS ||--o| CHECKOUT_ORDER_DETAILS : metadata
  USERS ||--o{ ADMIN_AUDIT_LOG : acts
  TENANTS {
    int id PK
    string name
    string plan
  }
  STORES {
    int id PK
    int tenant_id FK
    string slug UK
    string status
  }
  USERS {
    int id PK
    int tenant_id FK
    string email UK
    string role
    string status
    int session_version
  }
  CUSTOMERS {
    bigint id PK
    int store_id FK
    int tenant_id
    string email
  }
  PRODUCTS {
    bigint id PK
    int store_id FK
    int tenant_id
    string sku
    decimal price
    int stock_qty
  }
  ORDERS {
    bigint id PK
    int store_id FK
    int tenant_id
    bigint customer_id FK
    string status
    decimal total
    datetime created_at
  }
  ORDER_STATUS_COUNTS {
    int store_id PK
    string status PK
    bigint order_count
  }
  ORDER_ITEMS {
    bigint id PK
    bigint order_id FK
    bigint product_id FK
    int tenant_id
    int quantity
    decimal line_total
  }
  PAYMENTS {
    bigint id PK
    bigint order_id FK
    int tenant_id
    decimal amount
    string status
  }
  CUSTOMER_ADDRESSES {
    int id PK
    int user_id FK
  }
  CHECKOUT_ORDER_DETAILS {
    bigint order_id PK,FK
    int user_id FK
    string cart_revision
  }
  ADMIN_AUDIT_LOG {
    bigint id PK
    int admin_id FK
    string action
    string target_type
  }
  CATEGORIES {
    int id PK
    string name UK
    boolean is_active
  }
  EVENTS {
    bigint id PK
    int tenant_id
    int store_id
    bigint order_id
    string event_type
    datetime occurred_at
  }
  SEARCH_SYNC_QUEUE {
    string kind PK
    bigint entity_id PK
    bigint revision
    datetime changed_at
  }
```

The base schema deliberately does **not** declare foreign keys for events or all repeated tenant IDs.
The API includes tenant and store predicates; the application associates product category text with
the managed category list. Redis owns transient carts and sessions. Elasticsearch is a rebuildable
search projection, while MySQL remains the source of truth.

The optional advanced event projection has two independent physical MySQL servers, each with the
partitioned `event_facts` DDL in [event-shard.sql](../backend/sql/advanced/event-shard.sql). No cross-server
foreign keys or distributed transactions are claimed. The replica is an identical copy of the
primary, not a shard.

The order status summary has a composite primary key and no declared FK. The three order triggers maintain exact counts per store/status in the same transaction; raw reconciliation checks are in [reconcile-order-status-counts.sql](../backend/sql/advanced/reconcile-order-status-counts.sql).
