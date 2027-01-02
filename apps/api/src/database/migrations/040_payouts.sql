-- v2 P7b (A41, C60, C146) — partner money: what each shop earned per delivered order (after commission) and every
-- manual bank payout the admin makes. Additive only: two new tables, settings, one permission.
-- ⚠️ Kanooni record: rows are never deleted or edited in place; a correction is a new ADJUST row.

CREATE TABLE IF NOT EXISTS seller_ledger (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  seller_id       BIGINT UNSIGNED NOT NULL,
  order_id        BIGINT UNSIGNED NULL,
  kind            ENUM('SALE','ADJUST') NOT NULL DEFAULT 'SALE',
  gross           DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  commission_pct  DECIMAL(5,2)    NOT NULL DEFAULT 0.00,
  commission      DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  net             DECIMAL(10,2)   NOT NULL,
  payout_id       BIGINT UNSIGNED NULL,
  note            VARCHAR(255)    NULL,
  created_by      BIGINT UNSIGNED NULL,
  earned_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_seller_ledger_sale (kind, order_id, seller_id),
  KEY idx_seller_ledger_due (seller_id, payout_id, earned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payouts (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  party       ENUM('SELLER','RIDER','WORKER') NOT NULL,
  party_id    BIGINT UNSIGNED NOT NULL COMMENT 'sellers.id for SELLER, users.id otherwise',
  amount      DECIMAL(10,2)   NOT NULL,
  method      ENUM('BANK','UPI','CASH') NOT NULL DEFAULT 'BANK',
  reference   VARCHAR(80)     NULL COMMENT 'UTR / transaction reference',
  paid_on     DATE            NOT NULL,
  note        VARCHAR(255)    NULL,
  paid_by     BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_payouts_party (party, party_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('payout_remind_hours', '24', 'int', 'order', 'Remind admin when a partner has money waiting this long (hours)', 0),
  ('payout_alert_hours',  '48', 'int', 'order', 'Red alert when a partner has money waiting this long (hours)', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('payouts.manage', 'Partner payouts: see dues and record bank payments', 'payments', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'payouts.manage');
