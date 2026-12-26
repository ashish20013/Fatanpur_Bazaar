-- v2 P3a — sellers + seller offers (A33/A34). Owner decisions 17 Dec 2026 (C79–C81).
-- ⚠️ ADDITIVE ONLY. No product, price, stock or order row is read or changed here.
--   C79: the default seller's offer IS the product row (products.price / stock_qty / cod_enabled).
--        seller_offers holds only OTHER sellers' offers, so there is no live-data copy to approve.
--   C80: a cart with several shops is still ONE order; each item carries its seller (one rider, many pickups).
--   C81: delivery fee and minimum order apply once to the whole order.

CREATE TABLE IF NOT EXISTS sellers (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         BIGINT UNSIGNED NULL,                 -- login account (P7); NULL for the default seller
  name            VARCHAR(120) NOT NULL,
  name_hi         VARCHAR(120) NULL,
  slug            VARCHAR(140) NOT NULL,
  is_default      TINYINT(1) NOT NULL DEFAULT 0,
  status          ENUM('ACTIVE','PAUSED','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  address         VARCHAR(300) NULL,
  village_id      BIGINT UNSIGNED NULL,
  lat             DECIMAL(10,7) NULL,                   -- pickup pin (§11); default seller uses the store pin settings
  lng             DECIMAL(10,7) NULL,
  commission_pct  DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  cod_enabled     TINYINT(1) NOT NULL DEFAULT 1,
  rating_avg      DECIMAL(3,2) NOT NULL DEFAULT 0.00,
  rating_count    INT UNSIGNED NOT NULL DEFAULT 0,
  avg_pack_min    SMALLINT UNSIGNED NULL,               -- measured packing time; NULL = not known yet
  note            VARCHAR(500) NULL,                    -- staff-only
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sellers_slug (slug),
  KEY idx_sellers_user (user_id),
  KEY idx_sellers_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The one default seller. INSERT IGNORE on the unique slug keeps this idempotent.
INSERT IGNORE INTO sellers (name, name_hi, slug, is_default, status, commission_pct, cod_enabled)
VALUES ('Fatanpur Bazaar', 'फतनपुर बाज़ार', 'fatanpur-bazaar', 1, 'ACTIVE', 0.00, 1);

CREATE TABLE IF NOT EXISTS seller_offers (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id      BIGINT UNSIGNED NOT NULL,
  seller_id       BIGINT UNSIGNED NOT NULL,
  price           DECIMAL(10,2) NOT NULL,
  stock_qty       INT UNSIGNED NOT NULL DEFAULT 0,
  cod_enabled     TINYINT(1) NOT NULL DEFAULT 1,
  buy_enabled     TINYINT(1) NOT NULL DEFAULT 1,
  video_url       VARCHAR(300) NULL,
  status          ENUM('PENDING','APPROVED','REJECTED','REMOVED') NOT NULL DEFAULT 'PENDING',
  reason          VARCHAR(300) NULL,                    -- shown to the seller on reject/remove
  approved_by     BIGINT UNSIGNED NULL,
  approved_at     DATETIME NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_offer_product_seller (product_id, seller_id),
  KEY idx_offer_seller (seller_id, status),
  KEY idx_offer_product_status (product_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Admin pin (A34): NULL = automatic best seller; otherwise this seller wins while eligible.
ALTER TABLE products       ADD COLUMN IF NOT EXISTS pinned_seller_id BIGINT UNSIGNED NULL;
-- NULL offer_id = the default seller (the product row itself).
ALTER TABLE cart_items     ADD COLUMN IF NOT EXISTS offer_id BIGINT UNSIGNED NULL;
ALTER TABLE order_items    ADD COLUMN IF NOT EXISTS seller_id BIGINT UNSIGNED NULL,
                           ADD COLUMN IF NOT EXISTS offer_id BIGINT UNSIGNED NULL,
                           ADD COLUMN IF NOT EXISTS seller_name VARCHAR(120) NULL;
ALTER TABLE inventory_logs ADD COLUMN IF NOT EXISTS offer_id BIGINT UNSIGNED NULL;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('best_seller_w_stock',  '0.20', 'decimal', 'catalog', 'Best seller weight — stock', 0),
('best_seller_w_speed',  '0.25', 'decimal', 'catalog', 'Best seller weight — packing speed', 0),
('best_seller_w_price',  '0.35', 'decimal', 'catalog', 'Best seller weight — low price', 0),
('best_seller_w_rating', '0.20', 'decimal', 'catalog', 'Best seller weight — rating', 0),
('seller_commission_pct','10',   'decimal', 'catalog', 'Default commission % for a new seller', 0);
