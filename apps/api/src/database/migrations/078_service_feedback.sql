-- C234, C235 (owner 27 Dec) — a photo on every listed service (one fixed size), and what customers said, shown in the service itself.
CREATE TABLE IF NOT EXISTS service_photos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subject ENUM('WORK_AD','CARE_SERVICE','SELLER','DOCTOR','LISTING','VEHICLE') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(255) NOT NULL,
  url_sm VARCHAR(255) NOT NULL,
  status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reason VARCHAR(255) NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sphoto_subject (subject, subject_id, status),
  KEY idx_sphoto_status (status, id),
  KEY idx_sphoto_owner (uploaded_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  subject ENUM('WORKER','RIDER','DOCTOR','SELLER','LISTING') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  ref VARCHAR(48) NOT NULL,                    -- the finished booking it is about: one review for each
  what VARCHAR(120) NULL,                      -- the work, test… it was for
  rating TINYINT NOT NULL,
  comment VARCHAR(1000) NULL,
  is_approved TINYINT(1) NOT NULL DEFAULT 1,
  is_flagged TINYINT(1) NOT NULL DEFAULT 0,    -- waits for the admin
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sreview_ref (ref),
  KEY idx_sreview_subject (subject, subject_id, is_approved),
  KEY idx_sreview_flag (is_flagged),
  KEY idx_sreview_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- C236 — a library is not a coaching centre
ALTER TABLE listings MODIFY COLUMN kind ENUM('SCHOOL','COACHING','LIBRARY') NOT NULL;
