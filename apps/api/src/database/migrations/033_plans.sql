-- v2 P5d — weekly / monthly plans (MASTER §9, owner 18 Dec, C122–C126). Additive only.
-- The customer picks how often: every day, every 2nd day or every 3rd day (plan_gap_options); the plan's days stay
-- the same, so fewer deliveries cost less (deliveries = ceil(days / gap)).
-- Plans and their items are made by the admin in the panel; this migration ships NO plans (live data untouched).

CREATE TABLE IF NOT EXISTS plans (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name_hi        VARCHAR(120) NOT NULL,
  name_en        VARCHAR(120) NULL,
  description_hi VARCHAR(500) NULL,
  description_en VARCHAR(500) NULL,
  period         ENUM('WEEKLY','MONTHLY') NOT NULL,
  days           SMALLINT UNSIGNED NOT NULL,            -- how long the plan runs: 7 (weekly) / 30 (monthly)
  is_active      TINYINT(1) NOT NULL DEFAULT 0,
  sort_order     INT NOT NULL DEFAULT 0,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_plans_active (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_items (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  plan_id     BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  quantity    SMALLINT UNSIGNED NOT NULL DEFAULT 1,     -- per delivery
  sort_order  INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_plan_product (plan_id, product_id),
  CONSTRAINT fk_plan_items_plan FOREIGN KEY (plan_id) REFERENCES plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A customer's bought plan. Money is paid in full first; the price is locked here (subscription_items).
CREATE TABLE IF NOT EXISTS subscriptions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sub_number          VARCHAR(24) NOT NULL,
  user_id             BIGINT UNSIGNED NOT NULL,
  plan_id             BIGINT UNSIGNED NOT NULL,
  plan_name_hi        VARCHAR(120) NOT NULL,
  plan_name_en        VARCHAR(120) NULL,
  period              ENUM('WEEKLY','MONTHLY') NOT NULL,
  address_id          BIGINT UNSIGNED NOT NULL,
  slot                ENUM('MORNING','EVENING') NOT NULL,
  deliveries_total    SMALLINT UNSIGNED NOT NULL,
  deliveries_done     SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  every_days          TINYINT UNSIGNED NOT NULL DEFAULT 1,
  start_date          DATE NOT NULL,
  next_date           DATE NULL,
  per_delivery_amount DECIMAL(10,2) NOT NULL,
  amount_total        DECIMAL(10,2) NOT NULL,
  amount_paid         DECIMAL(10,2) NOT NULL DEFAULT 0,
  amount_used         DECIMAL(10,2) NOT NULL DEFAULT 0,
  status              ENUM('PENDING_PAYMENT','ACTIVE','CANCELLED','COMPLETED','EXPIRED') NOT NULL DEFAULT 'PENDING_PAYMENT',
  gateway_payment_id  VARCHAR(64) NULL,
  paid_at             DATETIME NULL,
  cancelled_at        DATETIME NULL,
  cancel_reason       VARCHAR(255) NULL,
  cancelled_by        BIGINT UNSIGNED NULL,
  refund_due          DECIMAL(10,2) NOT NULL DEFAULT 0,
  refund_status       ENUM('NONE','PENDING','DONE') NOT NULL DEFAULT 'NONE',
  refund_method       ENUM('WALLET','MANUAL') NULL,
  refund_reference    VARCHAR(120) NULL,
  refunded_at         DATETIME NULL,
  refunded_by         BIGINT UNSIGNED NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sub_number (sub_number),
  KEY idx_sub_user (user_id, created_at),
  KEY idx_sub_due (status, next_date, slot),
  KEY idx_sub_refund (refund_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_items (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subscription_id  BIGINT UNSIGNED NOT NULL,
  product_id       BIGINT UNSIGNED NOT NULL,
  name             VARCHAR(255) NOT NULL,
  name_hi          VARCHAR(255) NULL,
  unit             VARCHAR(40) NULL,
  unit_value       VARCHAR(40) NULL,
  unit_price       DECIMAL(10,2) NOT NULL,              -- locked at purchase
  quantity         SMALLINT UNSIGNED NOT NULL,
  KEY idx_sub_items (subscription_id),
  CONSTRAINT fk_sub_items_sub FOREIGN KEY (subscription_id) REFERENCES subscriptions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_number_seq (
  day DATE NOT NULL PRIMARY KEY,
  n   INT UNSIGNED NOT NULL
) ENGINE=InnoDB;

-- Each plan delivery is an ordinary order (rider pool, tracking, OTP), paid from the plan.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subscription_id BIGINT UNSIGNED NULL,
                   ADD KEY IF NOT EXISTS idx_orders_subscription (subscription_id);
-- Appending a value at the END of an ENUM is in-place in MariaDB; old rows and old code are unaffected (C123).
ALTER TABLE orders   MODIFY payment_method ENUM('COD','UPI','WALLET','GATEWAY','PLAN') NOT NULL DEFAULT 'COD';
ALTER TABLE payments MODIFY method         ENUM('COD','UPI','WALLET','GATEWAY','PLAN') NOT NULL;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('feature_plans_enabled', '0', 'bool', 'feature', 'Weekly / monthly plans', 1),
('plan_gap_options', '1,2,3', 'string', 'order', 'Plan: delivery every N days — the choices a customer gets', 1),
('plan_morning_label', 'सुबह 7–10 बजे', 'string', 'order', 'Plan: morning slot label', 1),
('plan_evening_label', 'शाम 5–8 बजे', 'string', 'order', 'Plan: evening slot label', 1),
('plan_morning_create_at', '06:00', 'string', 'order', 'Plan: morning orders are made at (IST)', 0),
('plan_evening_create_at', '15:00', 'string', 'order', 'Plan: evening orders are made at (IST)', 0),
('plan_morning_by', '10:00', 'string', 'order', 'Plan: morning delivery by (IST)', 1),
('plan_evening_by', '20:00', 'string', 'order', 'Plan: evening delivery by (IST)', 1);
