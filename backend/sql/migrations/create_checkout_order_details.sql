CREATE TABLE checkout_order_details (
  order_id BIGINT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  cart_revision CHAR(36) NOT NULL,
  recipient_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  address_line VARCHAR(255) NOT NULL,
  PRIMARY KEY (order_id),
  UNIQUE KEY uq_checkout_user_revision (user_id, cart_revision),
  CONSTRAINT fk_checkout_order FOREIGN KEY (order_id) REFERENCES orders (id),
  CONSTRAINT fk_checkout_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;
