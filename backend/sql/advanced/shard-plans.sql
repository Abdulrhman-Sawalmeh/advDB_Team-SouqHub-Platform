SELECT @@server_uuid AS server_uuid;
SELECT MOD(tenant_id,2) AS tenant_parity, COUNT(*) AS events FROM event_facts GROUP BY tenant_parity;
EXPLAIN SELECT COUNT(*) FROM event_facts
 WHERE tenant_id=1 AND store_id=1 AND occurred_at >= '2026-01-01' AND occurred_at < '2026-02-01';
EXPLAIN SELECT COUNT(*) FROM event_facts
 WHERE tenant_id=1 AND store_id=1 AND occurred_at >= '2025-12-01' AND occurred_at < '2026-02-01';
