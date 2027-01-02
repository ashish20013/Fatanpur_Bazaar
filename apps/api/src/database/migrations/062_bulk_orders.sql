-- v2 P11d (C169, A47) — big orders (wedding / puja / party): the customer sends a list, staff talk to him and send a final
-- price, he pays the whole of it first, staff deliver on the day. No rider pool, no automatic stock change. Additive only.

CREATE TABLE IF NOT EXISTS bulk_number_seq (
  day DATE NOT NULL,
  n   INT UNSIGNED NOT NULL,
  PRIMARY KEY (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bulk_requests (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  bulk_number       VARCHAR(24)  NOT NULL,
  customer_id       BIGINT UNSIGNED NOT NULL,
  occasion          ENUM('WEDDING','PUJA','PARTY','OTHER') NOT NULL,
  need_date         DATE         NOT NULL,
  people            INT UNSIGNED NULL,
  note              VARCHAR(500) NULL,
  -- the place as it was when he asked; a later change of the address does not move this
  ship_name         VARCHAR(100) NOT NULL,
  ship_phone        VARCHAR(20)  NOT NULL,
  ship_village      VARCHAR(120) NULL,
  ship_line1        VARCHAR(255) NOT NULL,
  ship_landmark     VARCHAR(255) NULL,
  ship_lat          DECIMAL(10,7) NULL,
  ship_lng          DECIMAL(10,7) NULL,
  est_total         DECIMAL(10,2) NOT NULL DEFAULT 0,
  status            ENUM('NEW','CONTACTED','QUOTED','PAID','DONE','CANCELLED') NOT NULL DEFAULT 'NEW',
  assigned_to       BIGINT UNSIGNED NULL,
  contacted_at      DATETIME     NULL,
  quote_version     INT UNSIGNED NOT NULL DEFAULT 0,
  delivery_fee      DECIMAL(10,2) NOT NULL DEFAULT 0,
  discount          DECIMAL(10,2) NOT NULL DEFAULT 0,
  final_total       DECIMAL(10,2) NULL,
  quote_note        VARCHAR(500) NULL,
  quoted_at         DATETIME     NULL,
  valid_until       DATETIME     NULL,
  delivery_date     DATE         NULL,
  delivery_time     VARCHAR(40)  NULL,
  pay_method        ENUM('WALLET','ONLINE','MANUAL') NULL,
  pay_reference     VARCHAR(80)  NULL,
  amount_paid       DECIMAL(10,2) NOT NULL DEFAULT 0,
  gateway_payment_id VARCHAR(64) NULL,
  paid_at           DATETIME     NULL,
  refunded_amount   DECIMAL(10,2) NOT NULL DEFAULT 0,
  done_at           DATETIME     NULL,
  cancelled_at      DATETIME     NULL,
  cancelled_by_role VARCHAR(16)  NULL,
  cancel_reason     VARCHAR(255) NULL,
  late_alert_at     DATETIME     NULL,
  day_alert_at      DATETIME     NULL,
  overdue_alert_at  DATETIME     NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bulk_number (bulk_number),
  KEY idx_bulk_customer (customer_id, id),
  KEY idx_bulk_status (status, delivery_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- quote_version 0 = what the customer asked for (kept for ever); 1, 2, … = each price list staff sent
CREATE TABLE IF NOT EXISTS bulk_request_items (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id    BIGINT UNSIGNED NOT NULL,
  quote_version INT UNSIGNED NOT NULL DEFAULT 0,
  product_id    BIGINT UNSIGNED NULL,
  variant_id    BIGINT UNSIGNED NULL,
  name          VARCHAR(160) NOT NULL,
  pack          VARCHAR(60)  NULL,
  quantity      INT UNSIGNED NOT NULL,
  price         DECIMAL(10,2) NULL,             -- one pack; NULL = not in our shop yet, staff fill it
  line_total    DECIMAL(10,2) NULL,
  PRIMARY KEY (id),
  KEY idx_bulk_items (request_id, quote_version),
  CONSTRAINT fk_bulk_items FOREIGN KEY (request_id) REFERENCES bulk_requests (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE escalations MODIFY kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_bulk_order_enabled', '0', 'bool', 'feature', 'Big orders (wedding / puja)', 1),
  ('bulk_contact_hours', '6', 'int', 'order', 'Contact the customer about a big order within (hours)', 1),
  ('bulk_min_days', '1', 'int', 'order', 'A big order needs at least this many days', 1),
  ('bulk_quote_days', '3', 'int', 'order', 'A big order price stays valid for (days)', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('bulk.manage', 'Big orders (wedding / puja): talk, price, deliver', 'orders', 0);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'bulk.manage'), ('SUPERVISOR', 'bulk.manage');
