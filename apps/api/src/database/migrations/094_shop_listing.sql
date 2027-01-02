-- C311 (owner 2 Jan 2027) — a shop lists its own new item in one of our live categories, with a photo and a video.
-- The item is a product like every other; `listed_by_seller_id` says whose it is, `listed_at` stays empty until it is accepted.
ALTER TABLE products ADD COLUMN IF NOT EXISTS listed_by_seller_id BIGINT UNSIGNED NULL;
ALTER TABLE products ADD COLUMN IF NOT EXISTS listed_at DATETIME NULL;
ALTER TABLE products ADD INDEX IF NOT EXISTS idx_products_listed_by (listed_by_seller_id);
-- a shop's accepted photo also stands in the product's gallery
ALTER TABLE product_images ADD COLUMN IF NOT EXISTS offer_id BIGINT UNSIGNED NULL;

ALTER TABLE service_photos MODIFY COLUMN subject ENUM('WORK_AD','CARE_SERVICE','SELLER','DOCTOR','LISTING','VEHICLE','OFFER','MED_ITEM') NOT NULL;

-- C312 — a YouTube video beside the photo, for products, medicines and every service; looked at before customers see it
CREATE TABLE IF NOT EXISTS service_videos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  subject ENUM('WORK_AD','CARE_SERVICE','SELLER','DOCTOR','LISTING','VEHICLE','OFFER','MED_ITEM') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  youtube_id CHAR(11) NOT NULL,
  status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reason VARCHAR(255) NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_svideo_subject (subject, subject_id, status),
  KEY idx_svideo_status (status, id),
  KEY idx_svideo_owner (uploaded_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('seller_photo_required', '1', 'bool', 'catalog', 'A shop''s new item needs a photo', 1),
  ('service_video_enabled', '1', 'bool', 'catalog', 'Videos on services and medicines', 1);
