-- C267 (owner 29 Dec) — an admin can block or remove any customer, partner or staff member at any time.
ALTER TABLE users ADD COLUMN IF NOT EXISTS removal_requested_at DATETIME NULL AFTER disable_reason;
ALTER TABLE users ADD COLUMN IF NOT EXISTS removal_requested_by BIGINT UNSIGNED NULL AFTER removal_requested_at;

-- The shop was closed together with its owner's account, and opens again with it. A shop an admin had paused stays paused.
ALTER TABLE sellers ADD COLUMN IF NOT EXISTS paused_with_account TINYINT(1) NOT NULL DEFAULT 0 AFTER status;

-- Only a keyed hash: the number itself is gone once the account is removed.
CREATE TABLE IF NOT EXISTS blocked_numbers (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  phone_hash  CHAR(64) NOT NULL,
  hint        VARCHAR(20) NOT NULL,
  reason      VARCHAR(255) NULL,
  blocked_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_blocked_numbers (phone_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('accounts.remove', 'Remove an account for good and block its number', 'staff', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'accounts.remove');
