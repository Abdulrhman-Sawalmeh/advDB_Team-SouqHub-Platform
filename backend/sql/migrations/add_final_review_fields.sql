-- Apply once after create_admin_panel.sql, before deploying the updated backend.
ALTER TABLE users ADD COLUMN session_version INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN description TEXT NULL, ADD COLUMN image_url VARCHAR(2048) NULL;
ALTER TABLE stores ADD COLUMN logo_url VARCHAR(2048) NULL, ADD COLUMN contact_email VARCHAR(190) NULL, ADD COLUMN contact_phone VARCHAR(30) NULL;
