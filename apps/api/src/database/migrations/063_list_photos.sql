-- v2 P11e (C170, A46) — photo of a written list. The app reads it on the phone; what the phone cannot read (and every photo
-- from the website) goes privately to customer care, who write the list back. Pictures are deleted after some days. Additive.
CREATE TABLE IF NOT EXISTS list_photos (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  photo_path   VARCHAR(255) NULL,                 -- NULL once the picture is deleted
  for_bulk     TINYINT(1)   NOT NULL DEFAULT 0,
  status       ENUM('NEW','READY','CLOSED') NOT NULL DEFAULT 'NEW',
  reply_text   VARCHAR(1000) NULL,
  close_reason VARCHAR(255) NULL,
  handled_by   BIGINT UNSIGNED NULL,
  handled_at   DATETIME     NULL,
  late_alert_at DATETIME    NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_list_photo_user (user_id, id),
  KEY idx_list_photo_status (status, id),
  KEY idx_list_photo_age (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_list_photo_enabled', '0', 'bool', 'feature', 'Photo of a written list', 1),
  ('list_photo_minutes', '30', 'int', 'communication', 'Answer a list photo within (minutes)', 1),
  ('list_photo_days', '30', 'int', 'communication', 'Delete list photos after (days)', 1);
