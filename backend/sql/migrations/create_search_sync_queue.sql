-- Apply once, after Stage 1 migrations, as a database administrator.
-- InnoDB makes these change markers part of the same transaction as the source write.
CREATE TABLE search_sync_queue (
  kind ENUM('PRODUCT', 'STORE') NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (kind, entity_id),
  KEY idx_search_sync_changed (changed_at)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER search_sync_product_insert AFTER INSERT ON products
FOR EACH ROW
BEGIN
  INSERT INTO search_sync_queue (kind, entity_id) VALUES ('PRODUCT', NEW.id)
  ON DUPLICATE KEY UPDATE revision = revision + 1;
END$$

CREATE TRIGGER search_sync_product_update AFTER UPDATE ON products
FOR EACH ROW
BEGIN
  INSERT INTO search_sync_queue (kind, entity_id) VALUES ('PRODUCT', NEW.id)
  ON DUPLICATE KEY UPDATE revision = revision + 1;
  IF OLD.id <> NEW.id THEN
    INSERT INTO search_sync_queue (kind, entity_id) VALUES ('PRODUCT', OLD.id)
    ON DUPLICATE KEY UPDATE revision = revision + 1;
  END IF;
END$$

CREATE TRIGGER search_sync_product_delete AFTER DELETE ON products
FOR EACH ROW
BEGIN
  INSERT INTO search_sync_queue (kind, entity_id) VALUES ('PRODUCT', OLD.id)
  ON DUPLICATE KEY UPDATE revision = revision + 1;
END$$

CREATE TRIGGER search_sync_store_update AFTER UPDATE ON stores
FOR EACH ROW
BEGIN
  INSERT INTO search_sync_queue (kind, entity_id) VALUES ('STORE', NEW.id)
  ON DUPLICATE KEY UPDATE revision = revision + 1;
  IF OLD.id <> NEW.id THEN
    INSERT INTO search_sync_queue (kind, entity_id) VALUES ('STORE', OLD.id)
    ON DUPLICATE KEY UPDATE revision = revision + 1;
  END IF;
END$$
DELIMITER ;
