-- Review SHOW INDEX FROM orders first; do not duplicate equivalent indexes.
-- Run on a disposable benchmark copy before scheduling production maintenance.
CREATE INDEX ix_orders_tenant_store_date ON orders (tenant_id, store_id, created_at);
CREATE INDEX ix_orders_created_at ON orders (created_at);
CREATE INDEX ix_orders_status ON orders (status);
