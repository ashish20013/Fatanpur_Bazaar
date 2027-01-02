-- v2 P6a-2 — owner 18/19 Dec (C129–C133): one conversation table for every allowed pair, read ticks, presence-gated
-- chat and 2-minute voice calls. Additive: the P6a tables (support_threads/messages) are copied here and left unused
-- (dropping them later = owner approval).
CREATE TABLE IF NOT EXISTS conversations (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind             ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE') NOT NULL,
  ukey             VARCHAR(64) NOT NULL,                 -- S:<user> · OS:<order>:<seller> · OR:<assignment>
  user_id          BIGINT UNSIGNED NOT NULL,             -- SUPPORT: the person · ORDER_*: the customer
  partner_id       BIGINT UNSIGNED NULL,                 -- ORDER_SELLER: seller's login · ORDER_RIDER: the rider
  order_id         BIGINT UNSIGNED NULL,
  seller_id        BIGINT UNSIGNED NULL,
  assignment_id    BIGINT UNSIGNED NULL,
  status           ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
  assigned_to      BIGINT UNSIGNED NULL,                 -- SUPPORT: staff member handling it
  last_message_at  DATETIME NULL,
  last_preview     VARCHAR(160) NULL,
  last_side        ENUM('USER','PARTNER','STAFF','SYSTEM') NULL,
  unread_user      INT UNSIGNED NOT NULL DEFAULT 0,
  unread_other     INT UNSIGNED NOT NULL DEFAULT 0,      -- SUPPORT: customer care · ORDER_*: seller / rider
  closed_at        DATETIME NULL,
  closed_by        BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_conv_key (ukey),
  KEY idx_conv_user (user_id, last_message_at),
  KEY idx_conv_partner (partner_id, last_message_at),
  KEY idx_conv_support (kind, status, last_message_at),
  KEY idx_conv_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversation_messages (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id  BIGINT UNSIGNED NOT NULL,
  sender_id        BIGINT UNSIGNED NULL,
  side             ENUM('USER','PARTNER','STAFF','SYSTEM') NOT NULL,
  body             VARCHAR(1000) NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  delivered_at     DATETIME NULL,                         -- ✓✓ grey
  read_at          DATETIME NULL,                         -- ✓✓ blue
  KEY idx_cmsg (conversation_id, id),
  KEY idx_cmsg_age (created_at),
  CONSTRAINT fk_cmsg_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- voice calls: log only (who, when, how long) — never recorded (MASTER §9.1)
CREATE TABLE IF NOT EXISTS calls (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  call_uuid        CHAR(36) NOT NULL,
  conversation_id  BIGINT UNSIGNED NOT NULL,
  caller_id        BIGINT UNSIGNED NOT NULL,
  callee_id        BIGINT UNSIGNED NULL,                  -- SUPPORT to customer care: who picked up
  status           ENUM('RINGING','ACTIVE','ENDED','MISSED','REJECTED','FAILED') NOT NULL DEFAULT 'RINGING',
  started_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  answered_at      DATETIME NULL,
  ended_at         DATETIME NULL,
  duration_sec     INT UNSIGNED NULL,
  end_reason       VARCHAR(32) NULL,
  UNIQUE KEY uq_call_uuid (call_uuid),
  KEY idx_call_conv (conversation_id, id),
  KEY idx_call_caller (caller_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- P6a data (staging only so far) → the new table
INSERT IGNORE INTO conversations (kind, ukey, user_id, status, assigned_to, last_message_at, last_preview, last_side, unread_user, unread_other, closed_at, closed_by, created_at)
  SELECT 'SUPPORT', CONCAT('S:', user_id), user_id, status, assigned_to, last_message_at, last_preview, last_side, unread_user, unread_staff, closed_at, closed_by, created_at
  FROM support_threads;
INSERT INTO conversation_messages (conversation_id, sender_id, side, body, created_at, delivered_at, read_at)
  SELECT c.id, m.sender_id, m.side, m.body, m.created_at, m.created_at, m.created_at
  FROM support_messages m JOIN support_threads t ON t.id = m.thread_id JOIN conversations c ON c.ukey = CONCAT('S:', t.user_id)
  WHERE NOT EXISTS (SELECT 1 FROM conversation_messages x WHERE x.conversation_id = c.id);

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('chat_offline_send_enabled', '0', 'bool', 'communication', 'Chat: allow sending while the other side is offline', 1),
('presence_timeout_sec', '75', 'int', 'communication', 'Online: seconds since the last sign of life', 0),
('call_max_seconds', '120', 'int', 'communication', 'Voice call: maximum length (seconds)', 1),
('call_ring_seconds', '30', 'int', 'communication', 'Voice call: ring this long before "missed"', 1),
('stun_urls', 'stun:stun.l.google.com:19302', 'string', 'integrations', 'STUN URLs (comma separated)', 0);
