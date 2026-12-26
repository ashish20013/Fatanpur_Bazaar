-- v2 P6a — customer care chat (MASTER §9.1, docs/design/P6.md, C127). Additive only.
CREATE TABLE IF NOT EXISTS support_threads (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NOT NULL,
  status           ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
  assigned_to      BIGINT UNSIGNED NULL,
  last_message_at  DATETIME NULL,
  last_preview     VARCHAR(160) NULL,
  last_side        ENUM('USER','STAFF','SYSTEM') NULL,
  unread_staff     INT UNSIGNED NOT NULL DEFAULT 0,
  unread_user      INT UNSIGNED NOT NULL DEFAULT 0,
  closed_at        DATETIME NULL,
  closed_by        BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_support_user (user_id),
  KEY idx_support_list (status, last_message_at),
  KEY idx_support_assigned (assigned_to, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_messages (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  thread_id   BIGINT UNSIGNED NOT NULL,
  sender_id   BIGINT UNSIGNED NULL,
  side        ENUM('USER','STAFF','SYSTEM') NOT NULL,
  body        VARCHAR(1000) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_support_msgs (thread_id, id),
  KEY idx_support_msgs_age (created_at),
  CONSTRAINT fk_support_msgs_thread FOREIGN KEY (thread_id) REFERENCES support_threads(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('support.manage', 'Customer care: read and answer chats', 'customers', 0);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'support.manage');

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('feature_support_chat_enabled', '0', 'bool', 'feature', 'Customer care chat', 1),
('support_welcome_hi', 'नमस्ते! अपनी बात लिखें — कस्टमर केयर जल्द जवाब देगा।', 'string', 'communication', 'Chat: first line (Hindi)', 1),
('support_welcome_en', 'Hello! Write to us — customer care will answer soon.', 'string', 'communication', 'Chat: first line (English)', 1),
('support_hours_label', 'सुबह 8 से रात 8 बजे तक', 'string', 'communication', 'Chat: when customer care answers', 1),
('support_retention_days', '365', 'int', 'communication', 'Chat: delete messages older than (days)', 0);
