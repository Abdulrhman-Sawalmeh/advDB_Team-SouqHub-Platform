-- Installation MUST run once while all order writers (including imports) are stopped.
-- Back up first. DDL autocommits; do not resume writers until the three triggers exist
-- and reconciliation passes. Only maintenance on a separate disposable copy in tests.
CREATE TABLE order_status_counts (
  store_id INT UNSIGNED NOT NULL,
  status ENUM('pending','paid','fulfilled','shipped','delivered','cancelled','refunded') NOT NULL,
  order_count BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (store_id,status)
) ENGINE=InnoDB;

INSERT INTO order_status_counts(store_id,status,order_count)
SELECT store_id,status,COUNT(*) FROM orders GROUP BY store_id,status;

DELIMITER $$
CREATE TRIGGER trg_orders_count_insert AFTER INSERT ON orders FOR EACH ROW
BEGIN
  INSERT INTO order_status_counts(store_id,status,order_count)
  VALUES(NEW.store_id,NEW.status,1)
  ON DUPLICATE KEY UPDATE order_count=order_count+1;
END$$
CREATE TRIGGER trg_orders_count_update AFTER UPDATE ON orders FOR EACH ROW
BEGIN
  IF OLD.store_id <> NEW.store_id OR OLD.status <> NEW.status THEN
    UPDATE order_status_counts SET order_count=order_count-1
    WHERE store_id=OLD.store_id AND status=OLD.status AND order_count>0;
    IF ROW_COUNT() <> 1 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Order status count needs reconciliation';
    END IF;
    INSERT INTO order_status_counts(store_id,status,order_count)
    VALUES(NEW.store_id,NEW.status,1)
    ON DUPLICATE KEY UPDATE order_count=order_count+1;
  END IF;
END$$
CREATE TRIGGER trg_orders_count_delete AFTER DELETE ON orders FOR EACH ROW
BEGIN
  UPDATE order_status_counts SET order_count=order_count-1
  WHERE store_id=OLD.store_id AND status=OLD.status AND order_count>0;
  IF ROW_COUNT() <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Order status count needs reconciliation';
  END IF;
END$$
DELIMITER ;
