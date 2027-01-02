-- C229–C232 (owner 27 Dec) — talk to the person who brings the order / does the work; no answer in 10 minutes → customer care
-- sees the whole conversation; customer care can be written to without an account.
ALTER TABLE conversations
  MODIFY COLUMN user_id BIGINT UNSIGNED NULL,                    -- NULL = a visitor without an account (guest_*)
  ADD COLUMN IF NOT EXISTS guest_name VARCHAR(60) NULL,
  ADD COLUMN IF NOT EXISTS guest_hash CHAR(64) NULL,             -- SHA-256 of the visitor's browser key, never the key
  ADD COLUMN IF NOT EXISTS waiting_since DATETIME NULL,          -- the customer's first message nobody has answered yet
  ADD COLUMN IF NOT EXISTS nudged_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS escalated_at DATETIME NULL,           -- customer care may read this conversation from here on
  ADD INDEX IF NOT EXISTS idx_conv_waiting (waiting_since),
  ADD INDEX IF NOT EXISTS idx_conv_escalated (escalated_at);

ALTER TABLE escalations MODIFY COLUMN kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT','WORK_REPLY','MED_STORE','CARE_ACCEPT','CARE_GO','CARE_REPORT','CHAT_REPLY') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('chat_nudge_minutes', '5', 'int', 'communication', 'Chat: no answer, remind the other side after (minutes)', 0),
  ('chat_escalate_minutes', '10', 'int', 'communication', 'Chat: no answer, bring it to customer care after (minutes)', 0);
-- a message may wait for its answer now, so it can also be written while the other side is away
UPDATE settings SET value = '1' WHERE `key` = 'chat_offline_send_enabled';
