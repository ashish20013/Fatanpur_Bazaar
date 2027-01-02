-- v2 P9c-2 (C156, A49) — worker booking (mazdoor, karigar). A worker category is an ordinary SERVICE category with
-- `worker_booking` on: its bookings are paid first (no COD), offered to available workers with that skill, accepted
-- by one (row lock), finished with the customer's completion code. Not accepted in time → the admin is alerted and
-- the wait is recorded (C155). Additive only.

ALTER TABLE categories ADD COLUMN IF NOT EXISTS worker_booking TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE service_bookings ADD COLUMN IF NOT EXISTS worker_escalated_at DATETIME NULL;

CREATE TABLE IF NOT EXISTS worker_profiles (
  user_id       BIGINT UNSIGNED NOT NULL,
  is_available  TINYINT(1) NOT NULL DEFAULT 0,
  about         VARCHAR(300) NULL,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS worker_skills (
  user_id      BIGINT UNSIGNED NOT NULL,
  category_id  BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, category_id),
  KEY idx_worker_skills_cat (category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('worker_accept_minutes', '30', 'int', 'order', 'Worker must accept within (minutes)', 0),
  ('worker_commission_pct', '0', 'decimal', 'catalog', 'Commission on worker bookings (%)', 0);
