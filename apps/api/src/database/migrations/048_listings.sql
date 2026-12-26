-- v2 P9b-2 (C154) — school / coaching listings: anyone signed in submits, the admin approves, the public sees approved
-- ones. Listing only (no booking, no payment); contact is an enquiry through customer care, never a phone number.
-- Additive only.

CREATE TABLE IF NOT EXISTS listings (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind          ENUM('SCHOOL','COACHING') NOT NULL,
  slug          VARCHAR(160) NOT NULL,
  name          VARCHAR(150) NOT NULL,
  village_id    BIGINT UNSIGNED NULL,
  village_text  VARCHAR(120) NOT NULL,
  address       VARCHAR(300) NOT NULL,
  classes       VARCHAR(120) NOT NULL,
  medium        VARCHAR(60)  NULL,
  fees_text     VARCHAR(120) NULL,
  timings       VARCHAR(120) NULL,
  about         VARCHAR(1000) NULL,
  status        ENUM('PENDING','APPROVED','REJECTED','ARCHIVED') NOT NULL DEFAULT 'PENDING',
  reason        VARCHAR(300) NULL,
  submitted_by  BIGINT UNSIGNED NOT NULL,
  reviewed_by   BIGINT UNSIGNED NULL,
  reviewed_at   DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_listings_slug (slug),
  KEY idx_listings_public (status, kind, village_id),
  KEY idx_listings_user (submitted_by, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_schools_enabled', '0', 'bool', 'feature', 'School & coaching listings', 1);
