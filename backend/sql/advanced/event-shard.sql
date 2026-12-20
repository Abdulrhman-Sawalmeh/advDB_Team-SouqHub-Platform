-- Install on each independent analytics MySQL server, not the OLTP database.
-- Projection of append-only marketplace events; contains no customer/session/PII.
CREATE TABLE IF NOT EXISTS event_facts (
  source_id BIGINT UNSIGNED NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  store_id INT UNSIGNED NOT NULL,
  event_type ENUM('page_view','product_view','search','add_to_cart','remove_from_cart','checkout_started','order_placed') NOT NULL,
  occurred_at DATETIME(3) NOT NULL,
  PRIMARY KEY (source_id, occurred_at),
  KEY ix_tenant_store_time (tenant_id, store_id, occurred_at, event_type),
  KEY ix_event_time (occurred_at, event_type)
) ENGINE=InnoDB
PARTITION BY RANGE COLUMNS(occurred_at) (
  PARTITION p_before_2025 VALUES LESS THAN ('2025-01-01'),
  PARTITION p2025 VALUES LESS THAN ('2026-01-01'),
  PARTITION p2026 VALUES LESS THAN ('2027-01-01'),
  PARTITION p_future VALUES LESS THAN (MAXVALUE)
);
