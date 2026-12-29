-- C268 (owner 29 Dec) — a second lock for the panel: after the OTP, a code from an authenticator app. The OTP itself is unchanged.
CREATE TABLE IF NOT EXISTS staff_mfa (
  user_id     BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  secret_enc  VARCHAR(255) NOT NULL,
  enabled_at  DATETIME NULL,
  last_step   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_staff_mfa_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff_mfa_backup_codes (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  code_hash   CHAR(64) NOT NULL,
  used_at     DATETIME NULL,
  KEY idx_mfa_backup (user_id, code_hash),
  CONSTRAINT fk_mfa_backup_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('staff_mfa_required', 'OFF', 'string', 'security', 'Second lock is compulsory for (OFF / ADMIN / STAFF)', 0);
