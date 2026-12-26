-- v2 P3b — pack sizes / variants (A36, owner 17 Dec: separate variants table) + "पूछताछ करें" enquiries.
-- No product, price, stock or order ROW is read or changed here.
--
-- C85: the product row itself is the BASE pack (its unit / unit_value / price / stock_qty), exactly like
--      C79 makes it the default seller's offer. product_variants holds only the OTHER pack sizes, so a
--      product without variants behaves exactly as before. variant_id NULL everywhere = the base pack.
--
-- ⚠️ Two index swaps (no data change): cart_items and seller_offers allow one line per product AND pack.
--    The new unique index is added first, then the old one dropped (the cart_id foreign key stays indexed).

CREATE TABLE IF NOT EXISTS product_variants (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id   BIGINT UNSIGNED NOT NULL,
  label_hi     VARCHAR(60) NULL,                 -- e.g. "5 किलो का बोरा"; NULL → built from unit + unit_value
  label_en     VARCHAR(60) NULL,
  unit         VARCHAR(30) NOT NULL,
  unit_value   DECIMAL(10,3) NOT NULL,
  price        DECIMAL(10,2) NOT NULL,           -- the default seller's price for this pack
  stock_qty    INT UNSIGNED NOT NULL DEFAULT 0,  -- the default seller's stock for this pack
  sku          VARCHAR(60) NULL,
  sort_order   INT NOT NULL DEFAULT 0,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,    -- "remove" = 0 (never hard-deleted: old orders point at it)
  created_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_variant_product (product_id, is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cart: one line per product + pack.
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS variant_id BIGINT UNSIGNED NULL;
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS variant_key BIGINT UNSIGNED AS (IFNULL(variant_id, 0)) STORED;
ALTER TABLE cart_items ADD UNIQUE INDEX IF NOT EXISTS uq_cart_product_variant (cart_id, product_id, variant_key);
ALTER TABLE cart_items DROP INDEX IF EXISTS uq_cart_product;

-- Seller offers: a shop's offer is for one pack of a product (026 table; not live yet).
ALTER TABLE seller_offers ADD COLUMN IF NOT EXISTS variant_id BIGINT UNSIGNED NULL;
ALTER TABLE seller_offers ADD COLUMN IF NOT EXISTS variant_key BIGINT UNSIGNED AS (IFNULL(variant_id, 0)) STORED;
ALTER TABLE seller_offers ADD UNIQUE INDEX IF NOT EXISTS uq_offer_product_variant_seller (product_id, variant_key, seller_id);
ALTER TABLE seller_offers DROP INDEX IF EXISTS uq_offer_product_seller;

ALTER TABLE order_items    ADD COLUMN IF NOT EXISTS variant_id BIGINT UNSIGNED NULL,
                           ADD COLUMN IF NOT EXISTS variant_label VARCHAR(60) NULL;
ALTER TABLE inventory_logs ADD COLUMN IF NOT EXISTS variant_id BIGINT UNSIGNED NULL;

-- "पूछताछ करें" (MASTER §6): buying switched off for a product → customers ask instead.
ALTER TABLE products ADD COLUMN IF NOT EXISTS buy_enabled TINYINT(1) NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS enquiries (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NULL,
  product_id   BIGINT UNSIGNED NULL,
  name         VARCHAR(80) NULL,
  village      VARCHAR(80) NULL,
  message      VARCHAR(500) NOT NULL,
  status       ENUM('NEW','IN_PROGRESS','DONE') NOT NULL DEFAULT 'NEW',
  staff_note   VARCHAR(500) NULL,
  handled_by   BIGINT UNSIGNED NULL,
  handled_at   DATETIME NULL,
  ip_hash      CHAR(64) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_enq_status (status, created_at),
  KEY idx_enq_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
