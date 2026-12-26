-- v2 P13 (owner 25 Dec, C180–C182). Additive only.
-- The customer makes the plan his own: adds, removes, more or less of anything, before he pays and while it runs.
-- `deliveries_planned` = what he first bought; `deliveries_total` can be lower while he lets the money run shorter.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS deliveries_planned SMALLINT UNSIGNED NULL;
UPDATE subscriptions SET deliveries_planned = deliveries_total WHERE deliveries_planned IS NULL;

CREATE TABLE IF NOT EXISTS subscription_changes (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  change_number      VARCHAR(24) NOT NULL,               -- PC-YYYYMMDD-NNNN (its own Cashfree reference)
  subscription_id    BIGINT UNSIGNED NOT NULL,
  items_json         JSON NOT NULL,                      -- [{productId, quantity, unitPrice, …}] price fixed when asked
  before_json        JSON NULL,
  per_delivery       DECIMAL(10,2) NOT NULL,
  settle             ENUM('NONE','WALLET','ONLINE','FEWER') NOT NULL,
  extra_amount       DECIMAL(10,2) NOT NULL DEFAULT 0,
  status             ENUM('PENDING_PAYMENT','APPLIED','EXPIRED') NOT NULL,
  gateway_payment_id VARCHAR(64) NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  applied_at         DATETIME NULL,
  UNIQUE KEY uq_sub_change (change_number),
  KEY idx_sub_change (subscription_id, status),
  KEY idx_sub_change_open (status, created_at),
  CONSTRAINT fk_sub_change FOREIGN KEY (subscription_id) REFERENCES subscriptions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Wallet money back to the customer's bank: he asks, the money is held at once, the owner sends it and writes the UTR.
CREATE TABLE IF NOT EXISTS wallet_withdrawals (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_number VARCHAR(24) NOT NULL,                   -- WD-YYYYMMDD-NNNN
  user_id        BIGINT UNSIGNED NOT NULL,
  amount         DECIMAL(10,2) NOT NULL,
  method         ENUM('BANK','UPI') NOT NULL,
  dest_enc       VARCHAR(700) NULL,                      -- holder + account/IFSC or UPI ID, encrypted; cleared on account deletion
  dest_hint      VARCHAR(40) NOT NULL,                   -- "SBIN0001234 ••6655"
  status         ENUM('REQUESTED','PAID','REJECTED','CANCELLED') NOT NULL DEFAULT 'REQUESTED',
  reference      VARCHAR(80) NULL,
  note           VARCHAR(255) NULL,
  handled_by     BIGINT UNSIGNED NULL,
  handled_at     DATETIME NULL,
  late_alert_at  DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_withdrawal (request_number),
  KEY idx_withdrawal_user (user_id, id),
  KEY idx_withdrawal_open (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS money_number_seq (
  prefix CHAR(2) NOT NULL,
  day    DATE NOT NULL,
  n      INT UNSIGNED NOT NULL,
  PRIMARY KEY (prefix, day)
) ENGINE=InnoDB;

-- a value added at the END of an ENUM: in place, old rows and old code unaffected
ALTER TABLE wallet_transactions MODIFY source ENUM('ORDER_PAYMENT','ORDER_REFUND','REFERRAL_REWARD','CASHBACK','ADMIN_ADJUSTMENT','RIDER_EARNING','PAYOUT','WITHDRAWAL') NOT NULL;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('wallet_withdraw_enabled', '1', 'bool', 'payment', 'Customers may ask for wallet money in their bank', 1),
('wallet_withdraw_min', '10.00', 'decimal', 'payment', 'Smallest wallet-to-bank request', 1);
