-- C299 (owner 31 Dec) — every request rings its people several times before the admin is asked; one row per wait.
CREATE TABLE IF NOT EXISTS request_rings (
  kind    VARCHAR(20) NOT NULL,
  ref_id  BIGINT UNSIGNED NOT NULL,
  since   DATETIME NOT NULL,
  n       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, ref_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- "I am busy": this rider is not rung again for this ride or medicine trip.
CREATE TABLE IF NOT EXISTS job_declines (
  kind        VARCHAR(20) NOT NULL,
  ref_id      BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (kind, ref_id, user_id),
  CONSTRAINT fk_job_declines_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- C300 — a ride for a day and hour he chooses, at the same fare per km. NULL = now.
ALTER TABLE rides
  ADD COLUMN IF NOT EXISTS starts_at     DATETIME NULL AFTER passenger_note,
  ADD COLUMN IF NOT EXISTS reminded_at   DATETIME NULL AFTER starts_at,
  ADD COLUMN IF NOT EXISTS late_alert_at DATETIME NULL AFTER reminded_at,
  ADD INDEX IF NOT EXISTS idx_rides_starts (status, starts_at);

-- C301 — who may write to whom and call whom: for a kind of work, one category of it, or one person's listing.
CREATE TABLE IF NOT EXISTS talk_rules (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  service     VARCHAR(16) NOT NULL,
  scope       ENUM('ALL','CATEGORY','LISTING') NOT NULL,
  ref_key     VARCHAR(40) NOT NULL DEFAULT '',
  chat_by     ENUM('BOTH','CUSTOMER','PARTNER','OFF') NULL,
  call_by     ENUM('BOTH','CUSTOMER','PARTNER','OFF') NULL,
  watch       ENUM('STUCK','ALWAYS') NULL,
  handler_id  BIGINT UNSIGNED NULL,
  updated_by  BIGINT UNSIGNED NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_talk_rules (service, scope, ref_key),
  CONSTRAINT fk_talk_rules_handler FOREIGN KEY (handler_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS watched TINYINT(1) NOT NULL DEFAULT 0 AFTER escalated_at;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('ring_times',         '4',  'int', 'order', 'Ring this many times before the admin is asked', 0),
  ('ring_times_order',   '0',  'int', 'order', 'Rings: delivery order (0 = as above)', 0),
  ('ring_times_seller',  '0',  'int', 'order', 'Rings: shop order (0 = as above)', 0),
  ('ring_times_worker',  '0',  'int', 'order', 'Rings: worker booking and price talk (0 = as above)', 0),
  ('ring_times_medical', '0',  'int', 'order', 'Rings: medical store, test centre, hospital (0 = as above)', 0),
  ('ride_days_ahead',    '7',  'int', 'rides', 'A ride may be booked this many days ahead (0 = only now)', 0),
  ('ride_lead_minutes',  '30', 'int', 'rides', 'Booked ride: the rider is on it this many minutes before', 0);

-- twice our own riders, twice the others: four rings, then the admin. A value the owner has set himself stays.
UPDATE settings SET value = '2' WHERE `key` = 'ride_ring_only_times' AND value = '3' AND updated_by IS NULL;
UPDATE settings SET value = '2' WHERE `key` = 'pool_outside_minutes' AND value = '4' AND updated_by IS NULL;
