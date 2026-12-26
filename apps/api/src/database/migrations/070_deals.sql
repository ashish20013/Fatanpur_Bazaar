-- v2 P14d (C192, owner 26 Dec) - a booking for a later time whose price the two sides agree in the chat, paid in
-- full first. Used by scheduled rides; other work with no fixed price uses the same table. Additive only.
CREATE TABLE IF NOT EXISTS deals (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  deal_number      VARCHAR(20)     NOT NULL,
  kind             ENUM('RIDE','WORK') NOT NULL,
  customer_id      BIGINT UNSIGNED NOT NULL,
  provider_id      BIGINT UNSIGNED NOT NULL,
  vehicle_id       BIGINT UNSIGNED NULL,
  status           ENUM('TALK','AGREED','PAID','STARTED','DONE','CANCELLED') NOT NULL DEFAULT 'TALK',
  pickup_lat       DECIMAL(10,7)   NULL,
  pickup_lng       DECIMAL(10,7)   NULL,
  pickup_label     VARCHAR(200)    NULL,
  drop_lat         DECIMAL(10,7)   NULL,
  drop_lng         DECIMAL(10,7)   NULL,
  drop_label       VARCHAR(200)    NULL,
  note             VARCHAR(300)    NULL,
  starts_at        DATETIME        NULL,
  price            DECIMAL(10,2)   NULL,
  offer_by         ENUM('CUSTOMER','PROVIDER') NULL,
  offer_version    INT UNSIGNED    NOT NULL DEFAULT 0,
  commission_pct   DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
  provider_share   DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  pay_method       ENUM('WALLET','ONLINE') NULL,
  amount_paid      DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  refunded_amount  DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  gateway_payment_id VARCHAR(64)   NULL,
  start_otp        CHAR(4)         NOT NULL,
  agreed_at        DATETIME        NULL,
  paid_at          DATETIME        NULL,
  reminded_at      DATETIME        NULL,
  late_alert_at    DATETIME        NULL,
  started_at       DATETIME        NULL,
  done_at          DATETIME        NULL,
  cancelled_at     DATETIME        NULL,
  cancelled_by_role VARCHAR(20)    NULL,
  cancel_reason    VARCHAR(255)    NULL,
  created_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deal_number (deal_number),
  KEY idx_deal_customer (customer_id, status),
  KEY idx_deal_provider (provider_id, status),
  KEY idx_deal_clock (status, starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deal_number_seq (
  day DATE NOT NULL PRIMARY KEY,
  n   INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations MODIFY kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT','DEAL') NOT NULL;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS deal_id BIGINT UNSIGNED NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('ride_later_enabled', '1', 'bool', 'rides', 'Booking a vehicle for a later time (price agreed in chat)', 1),
  ('deal_max_price', '20000', 'int', 'rides', 'Highest price two sides may agree', 0),
  ('deal_days_ahead', '60', 'int', 'rides', 'How many days ahead a vehicle can be booked', 0);
