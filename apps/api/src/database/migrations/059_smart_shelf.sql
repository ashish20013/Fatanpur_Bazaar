-- v2 P11a (C166, A44) — "आपके लिए": each customer's own row, worked out at night from HIS orders. Additive.
CREATE TABLE IF NOT EXISTS user_shelf (
  user_id     BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  pos         SMALLINT UNSIGNED NOT NULL,
  reason      ENUM('DUE','OFTEN','WITH','SEASON') NOT NULL,
  score       DECIMAL(8,3) NOT NULL,
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  KEY idx_user_shelf_pos (user_id, pos)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shelf_seasons (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  label_hi   VARCHAR(80)  NOT NULL,
  label_en   VARCHAR(80)  NULL,
  starts_on  DATE         NOT NULL,
  ends_on    DATE         NOT NULL,
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shelf_season_dates (is_active, starts_on, ends_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shelf_season_products (
  season_id  BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (season_id, product_id)
) ENGINE=InnoDB;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_smart_shelf_enabled', '0', 'bool', 'feature', '"For you" shelf', 1),
  ('shelf_items', '6', 'int', 'catalog', 'Items in the "For you" row', 0),
  ('shelf_history_days', '180', 'int', 'catalog', '"For you": days of past orders to look at', 0);
