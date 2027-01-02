-- C271 (owner 29 Dec) — what a person has switched off on his phone. No row = it comes.
CREATE TABLE IF NOT EXISTS notification_mutes (
  user_id     BIGINT UNSIGNED NOT NULL,
  topic       VARCHAR(20) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, topic),
  CONSTRAINT fk_notification_mutes_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
