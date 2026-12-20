-- Controlled synthetic 50M benchmark; representative marketplace read queries.
-- Q01 platform orders by status
SELECT status, CAST(SUM(order_count) AS UNSIGNED) AS count FROM order_status_counts GROUP BY status HAVING SUM(order_count)>0 ORDER BY status;
-- Q02 platform daily report
SELECT CAST(DATE(created_at) AS CHAR) AS date,currency,COUNT(*) AS orders,SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS sales FROM orders WHERE created_at >= '2026-06-01' AND created_at < '2026-07-01' GROUP BY date,currency ORDER BY date,currency;
-- Q03 large merchant daily
SELECT CAST(DATE(created_at) AS CHAR) AS date,currency,CAST(COUNT(*) AS DOUBLE) AS orders,CAST(SUM(CASE WHEN status IN ('paid','delivered') THEN total ELSE 0 END) AS CHAR) AS sales FROM orders WHERE tenant_id=1 AND store_id=1 AND created_at >= '2026-06-01' AND created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY) GROUP BY date,currency ORDER BY date,currency;
-- Q04 large merchant top products (final tuned join order)
SELECT CAST(p.id AS CHAR) AS productId,p.title,CAST(SUM(i.quantity) AS CHAR) AS quantity FROM orders o STRAIGHT_JOIN order_items i ON i.order_id=o.id AND i.tenant_id=o.tenant_id STRAIGHT_JOIN products p ON p.id=i.product_id AND p.tenant_id=o.tenant_id AND p.store_id=o.store_id WHERE o.tenant_id=1 AND o.store_id=1 AND o.created_at >= '2026-06-01' AND o.created_at < DATE_ADD('2026-06-30',INTERVAL 1 DAY) AND o.status IN ('paid','delivered') GROUP BY p.id,p.title ORDER BY SUM(i.quantity) DESC,p.id ASC LIMIT 10;
-- Q05 merchant orders page (summary projection)
SELECT o.id,o.order_number,o.status,o.total,o.currency,o.item_count,o.created_at,o.updated_at,s.name FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.tenant_id=1 AND o.store_id=1 ORDER BY o.id DESC LIMIT 21;
-- Q06 public store products page
SELECT CAST(p.id AS CHAR) AS id,p.title,p.category,p.description,p.image_url AS imageUrl,CAST(p.price AS CHAR) AS price,p.stock_qty AS stockQty,s.id AS storeId,s.name AS storeName,s.slug AS storeSlug,s.currency FROM products p JOIN stores s ON s.id=p.store_id AND s.tenant_id=p.tenant_id WHERE s.status='APPROVED' AND p.is_active=1 AND s.id=1 ORDER BY p.id ASC LIMIT 25;
-- Q07 public categories
SELECT DISTINCT p.category FROM products p JOIN stores s ON s.id=p.store_id AND s.tenant_id=p.tenant_id WHERE s.status='APPROVED' AND p.is_active=1 ORDER BY p.category ASC LIMIT 25;
-- Q08 approved stores page
SELECT s.id,s.name,s.slug,s.description,s.logo_url AS logoUrl,s.contact_email AS contactEmail,s.contact_phone AS contactPhone,s.currency FROM stores s WHERE s.status='APPROVED' ORDER BY s.id ASC LIMIT 25;
-- Q09 public product detail
SELECT CAST(p.id AS CHAR) AS id,p.title,p.category,p.description,p.image_url AS imageUrl,CAST(p.price AS CHAR) AS price,p.stock_qty AS stockQty,s.id AS storeId,s.name AS storeName,s.slug AS storeSlug,s.currency FROM products p JOIN stores s ON s.id=p.store_id AND s.tenant_id=p.tenant_id WHERE s.status='APPROVED' AND p.is_active=1 AND p.id=1;
-- Q10 approved store detail
SELECT s.id,s.name,s.slug,s.description,s.logo_url AS logoUrl,s.contact_email AS contactEmail,s.contact_phone AS contactPhone,s.currency FROM stores s WHERE s.status='APPROVED' AND s.id=1;
