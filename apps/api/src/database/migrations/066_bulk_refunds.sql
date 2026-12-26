-- v2 P12b (C174, owner 24 Dec) — money of a big order goes back the way it came: online → the same UPI / card / bank account
-- through the gateway, cash or bank transfer → staff send it and write the reference down, wallet → wallet. Additive.
-- `part` NULL = an online payment that settled nothing (paid twice, or for an old price); it is not in refunded_amount.
CREATE TABLE IF NOT EXISTS bulk_refunds (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id         BIGINT UNSIGNED NOT NULL,
  part               ENUM('ADVANCE','BALANCE') NULL,
  method             ENUM('ONLINE','MANUAL','WALLET') NOT NULL,
  amount             DECIMAL(10,2) NOT NULL,
  status             ENUM('PENDING','SENT','FAILED') NOT NULL DEFAULT 'PENDING',
  gateway_ref        VARCHAR(40)  NULL,
  gateway_payment_id VARCHAR(64)  NULL,
  reference          VARCHAR(80)  NULL,
  reason             VARCHAR(255) NULL,
  tries              INT UNSIGNED NOT NULL DEFAULT 0,
  late_alert_at      DATETIME     NULL,
  created_by         BIGINT UNSIGNED NULL,
  sent_by            BIGINT UNSIGNED NULL,
  sent_at            DATETIME     NULL,
  created_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_bulk_refunds_request (request_id),
  KEY idx_bulk_refunds_open (status, method, created_at),
  CONSTRAINT fk_bulk_refunds_request FOREIGN KEY (request_id) REFERENCES bulk_requests (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
