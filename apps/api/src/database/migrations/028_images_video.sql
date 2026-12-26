-- v2 P3c — product photos (owner 10 Dec: 600×600 WebP 15–20 KB master + 300×300 thumb) and the seller video.
-- Settings only. No image file or product row is touched: old photos keep their 200/600/1200 files.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('product_images_max', '1', 'int', 'catalog', 'Photos allowed per product (1–6)', 0),
('seller_video_enabled', '1', 'bool', 'catalog', 'Show a shop''s YouTube video on the product page', 1);
