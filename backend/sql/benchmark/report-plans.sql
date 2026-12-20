-- MySQL 8.4; use EXPLAIN ANALYZE on a dedicated benchmark copy.
-- Heavy merchant daily. Repeat with tenant/store 11 for a small merchant.
EXPLAIN ANALYZE SELECT CAST(DATE(created_at) AS CHAR) AS date,currency,CAST(COUNT(*) AS DOUBLE) AS orders,CAST(SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS CHAR) AS sales
FROM orders WHERE tenant_id=1 AND store_id=1 AND created_at >= '2026-06-01' AND created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY)
GROUP BY date,currency ORDER BY date,currency;
-- Heavy merchant top products.
EXPLAIN ANALYZE SELECT CAST(p.id AS CHAR) AS productId,p.title,CAST(SUM(i.quantity) AS CHAR) AS quantity
FROM orders o STRAIGHT_JOIN order_items i ON i.order_id=o.id AND i.tenant_id=o.tenant_id
STRAIGHT_JOIN products p ON p.id=i.product_id AND p.tenant_id=o.tenant_id AND p.store_id=o.store_id
WHERE o.tenant_id=1 AND o.store_id=1 AND o.created_at >= '2026-06-01' AND o.created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY) AND o.status IN ('paid','delivered')
GROUP BY p.id,p.title ORDER BY SUM(i.quantity) DESC,p.id ASC LIMIT 10;
-- Small merchant daily.
EXPLAIN ANALYZE SELECT CAST(DATE(created_at) AS CHAR) AS date,currency,CAST(COUNT(*) AS DOUBLE) AS orders,CAST(SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS CHAR) AS sales
FROM orders WHERE tenant_id=11 AND store_id=11 AND created_at >= '2026-06-01' AND created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY)
GROUP BY date,currency ORDER BY date,currency;
-- Small merchant top products.
EXPLAIN ANALYZE SELECT CAST(p.id AS CHAR) AS productId,p.title,CAST(SUM(i.quantity) AS CHAR) AS quantity
FROM orders o STRAIGHT_JOIN order_items i ON i.order_id=o.id AND i.tenant_id=o.tenant_id
STRAIGHT_JOIN products p ON p.id=i.product_id AND p.tenant_id=o.tenant_id AND p.store_id=o.store_id
WHERE o.tenant_id=11 AND o.store_id=11 AND o.created_at >= '2026-06-01' AND o.created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY) AND o.status IN ('paid','delivered')
GROUP BY p.id,p.title ORDER BY SUM(i.quantity) DESC,p.id ASC LIMIT 10;
EXPLAIN ANALYZE SELECT DATE(created_at) AS day,currency,COUNT(*) AS orders,SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS sales
FROM orders WHERE created_at >= '2026-06-01' AND created_at < '2026-07-01' GROUP BY day,currency ORDER BY day,currency;
EXPLAIN ANALYZE SELECT status,COUNT(*) FROM orders GROUP BY status;
