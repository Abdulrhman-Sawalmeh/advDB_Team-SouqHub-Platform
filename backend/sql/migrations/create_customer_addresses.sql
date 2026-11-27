CREATE TABLE customer_addresses (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED NOT NULL,
  recipient_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  country_code CHAR(2) NOT NULL,
  city VARCHAR(80) NOT NULL,
  address_line VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_customer_addresses_user_id (user_id),
  CONSTRAINT fk_customer_addresses_user
    FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;