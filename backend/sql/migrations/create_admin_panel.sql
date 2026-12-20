-- Stage 4: admin panel (UC-16 to UC-19).
-- Apply once, after create_checkout_order_details.sql. The products table is not changed.

-- UC-18: an admin can suspend and reactivate accounts. Existing accounts stay active.
ALTER TABLE users
  ADD COLUMN status ENUM('ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE';

-- UC-17: the managed category list. products.category stays VARCHAR(60) text and
-- the API only accepts names of active categories. categories.name copies the
-- exact charset and collation of products.category, so the two compare without
-- a collation error and match exactly as the catalogue filters do (with the
-- usual case-insensitive collations, "books" and "Books" are the same name).
SELECT CHARACTER_SET_NAME, COLLATION_NAME INTO @category_charset, @category_collation
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'category';

SET @create_categories = CONCAT(
  'CREATE TABLE categories (',
  '  id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
  '  name VARCHAR(60) CHARACTER SET ', @category_charset, ' COLLATE ', @category_collation, ' NOT NULL,',
  '  is_active TINYINT(1) NOT NULL DEFAULT 1,',
  '  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,',
  '  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,',
  '  PRIMARY KEY (id),',
  '  UNIQUE KEY uq_categories_name (name)',
  ') ENGINE=InnoDB');
PREPARE create_categories FROM @create_categories;
EXECUTE create_categories;
DEALLOCATE PREPARE create_categories;

-- Every category already used by a product becomes an active managed category,
-- so existing products remain valid. Values are copied exactly (not trimmed):
-- the collation does not ignore spaces, and each product must match its category
-- for the in-use checks. An admin can tidy a name later by renaming it.
INSERT IGNORE INTO categories (name)
SELECT DISTINCT category FROM products WHERE category <> '';

-- Who changed which store, user or category, and when.
CREATE TABLE admin_audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id INT UNSIGNED NOT NULL,
  action VARCHAR(40) NOT NULL,
  target_type ENUM('STORE', 'USER', 'CATEGORY') NOT NULL,
  target_id BIGINT UNSIGNED NOT NULL,
  details JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  KEY idx_admin_audit_created (created_at),
  KEY idx_admin_audit_target (target_type, target_id),
  CONSTRAINT fk_admin_audit_admin FOREIGN KEY (admin_id) REFERENCES users (id)
) ENGINE=InnoDB;

-- First admin account: there is no public sign-up for admins. Register a normal
-- customer account through the website, then promote it as a database administrator:
--
--   UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.com' AND role = 'CUSTOMER';
