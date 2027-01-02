-- v2 P2.5a — A30 AreaRules (ilaka), A31 COD-band samay, A53/C61 category + product niyam.
-- ⚠️ ADDITIVE ONLY: naye table + naye NULL column. Purane villages/service_zones ke delivery_fee/min_order/eta_minutes
-- (NOT NULL, 0 = "upar se") bilkul nahi badle — resolver unhe bhi maanta hai. NULL = "upar wale level se lo".
-- MySQL 8 + MariaDB dono: plain ADD COLUMN (migration runner har file ek hi baar chalata hai).

CREATE TABLE IF NOT EXISTS localities (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  village_id        BIGINT UNSIGNED NOT NULL,
  name              VARCHAR(120)    NOT NULL,
  name_hi           VARCHAR(120)    NULL,
  is_active         TINYINT(1)      NOT NULL DEFAULT 1,
  sort              SMALLINT        NOT NULL DEFAULT 0,
  rule_eta_minutes  SMALLINT UNSIGNED NULL,
  rule_min_order    DECIMAL(10,2)   NULL,
  rule_delivery_fee DECIMAL(10,2)   NULL,
  rule_cod_enabled  TINYINT(1)      NULL,
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_localities_village (village_id, is_active, sort)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE villages
  ADD COLUMN rule_eta_minutes  SMALLINT UNSIGNED NULL,
  ADD COLUMN rule_min_order    DECIMAL(10,2) NULL,
  ADD COLUMN rule_delivery_fee DECIMAL(10,2) NULL,
  ADD COLUMN rule_cod_enabled  TINYINT(1) NULL;

ALTER TABLE service_zones
  ADD COLUMN rule_eta_minutes  SMALLINT UNSIGNED NULL,
  ADD COLUMN rule_min_order    DECIMAL(10,2) NULL,
  ADD COLUMN rule_delivery_fee DECIMAL(10,2) NULL,
  ADD COLUMN rule_cod_enabled  TINYINT(1) NULL;

ALTER TABLE addresses ADD COLUMN locality_id BIGINT UNSIGNED NULL;

ALTER TABLE categories
  ADD COLUMN cod_enabled TINYINT(1) NULL,
  ADD COLUMN eta_minutes SMALLINT UNSIGNED NULL,
  ADD COLUMN open_time   TIME NULL,
  ADD COLUMN close_time  TIME NULL,
  ADD COLUMN days_mask   TINYINT UNSIGNED NULL;

ALTER TABLE products
  ADD COLUMN cod_enabled TINYINT(1) NULL,
  ADD COLUMN eta_minutes SMALLINT UNSIGNED NULL,
  ADD COLUMN open_time   TIME NULL,
  ADD COLUMN close_time  TIME NULL,
  ADD COLUMN days_mask   TINYINT UNSIGNED NULL;

-- A31 — COD-band samay-khand (IST). start > end = aadhi raat paar (22:00–02:00). days_mask 7 bit, 127 = roz;
-- aadhi raat paar wale khand ka "din" = jis din khand SHURU hua.
CREATE TABLE IF NOT EXISTS cod_blackout_windows (
  id          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
  start_time  TIME             NOT NULL,
  end_time    TIME             NOT NULL,
  days_mask   TINYINT UNSIGNED NOT NULL DEFAULT 127,
  is_active   TINYINT(1)       NOT NULL DEFAULT 1,
  label_hi    VARCHAR(120)     NULL,
  label_en    VARCHAR(120)     NULL,
  created_by  BIGINT UNSIGNED  NULL,
  created_at  DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
