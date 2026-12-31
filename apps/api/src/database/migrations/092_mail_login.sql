-- C305 (owner 31 Dec) — log in with an email address: the code goes by mail, so fewer paid SMS.
-- `login_email` is the address that opens the account (proved by a code, or given by an admin); `email` is only what we show.
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_email VARCHAR(160) NULL AFTER email;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_email_at DATETIME NULL COMMENT 'proved by a code; NULL = given by an admin, not used yet' AFTER login_email;
ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_asked_at DATETIME NULL COMMENT 'the missing number or email is asked for once' AFTER login_email_at;
ALTER TABLE users ADD UNIQUE KEY IF NOT EXISTS uq_users_login_email (login_email);

CREATE TABLE IF NOT EXISTS mail_otps (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email        VARCHAR(160) NOT NULL,
  user_id      BIGINT UNSIGNED NULL COMMENT 'set when the code adds the address to an account; such a code never logs anybody in',
  code_hash    VARCHAR(255) NOT NULL,
  attempts     TINYINT NOT NULL DEFAULT 0,
  ip_address   VARCHAR(45) NULL,
  consumed_at  DATETIME NULL,
  expires_at   DATETIME NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_mail_otps_email (email, id),
  KEY ix_mail_otps_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_mail_login_enabled', '0',   'bool', 'feature', 'Login with email', 1),
  ('mail_otp_daily_max',         '300', 'int',  'auth',     'Email codes per day, at most', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('accounts.link_email', 'Add or remove the email that opens an account', 'staff', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'accounts.link_email');
