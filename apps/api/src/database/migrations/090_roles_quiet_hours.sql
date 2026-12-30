-- C292 (owner 31 Dec) — one number, several roles. users.role stays the main one; this table holds only the others.
CREATE TABLE IF NOT EXISTS user_roles (
  user_id     BIGINT UNSIGNED NOT NULL,
  role        ENUM('SUPERVISOR','DELIVERY_BOY','SELLER','WORKER','DOCTOR') NOT NULL,
  granted_by  BIGINT UNSIGNED NULL,
  granted_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role),
  KEY idx_user_roles_role (role, user_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- C293 (owner 31 Dec) — at night no push, no ringing and no calls, for everybody.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('quiet_hours_enabled', '1',     'bool',   'system', 'Night: no notifications and no calls', 1),
  ('quiet_hours_from',    '23:00', 'string', 'system', 'Night starts',                         1),
  ('quiet_hours_till',    '04:00', 'string', 'system', 'Night ends',                           1);
