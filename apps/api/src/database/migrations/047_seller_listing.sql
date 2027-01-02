-- v2 P9b (C153) — a shop lists its own goods: offers on existing products (admin approves, A35) and requests for
-- products that are not in the catalog yet. Also: which category a shop applied for (category page "दुकान जोड़ें").
-- Additive only.

ALTER TABLE partner_applications ADD COLUMN IF NOT EXISTS category_id BIGINT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS product_requests (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  seller_id    BIGINT UNSIGNED NOT NULL,
  category_id  BIGINT UNSIGNED NULL,
  name         VARCHAR(150) NOT NULL,
  pack         VARCHAR(60)  NOT NULL,
  price        DECIMAL(10,2) NOT NULL,
  stock_qty    INT UNSIGNED NOT NULL DEFAULT 0,
  note         VARCHAR(500) NULL,
  status       ENUM('NEW','DONE','REJECTED') NOT NULL DEFAULT 'NEW',
  reason       VARCHAR(300) NULL,
  product_id   BIGINT UNSIGNED NULL,              -- the catalog product the admin made / matched
  reviewed_by  BIGINT UNSIGNED NULL,
  reviewed_at  DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product_requests_status (status, created_at),
  KEY idx_product_requests_seller (seller_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
