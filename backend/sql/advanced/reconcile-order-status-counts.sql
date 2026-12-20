-- Read-only check, preferably during an idle maintenance window.
-- Zero rows means the summary agrees with every store/status group.
WITH actual AS (
  SELECT store_id,status,COUNT(*) AS n FROM orders GROUP BY store_id,status
)
SELECT a.store_id,a.status,a.n AS actual_count,COALESCE(s.order_count,0) AS summary_count
FROM actual a LEFT JOIN order_status_counts s USING(store_id,status)
WHERE a.n <> COALESCE(s.order_count,0)
UNION ALL
SELECT s.store_id,s.status,0,s.order_count
FROM order_status_counts s LEFT JOIN actual a USING(store_id,status)
WHERE a.store_id IS NULL AND s.order_count<>0;
