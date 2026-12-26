-- v2 P12c (C177, owner 24 Dec) — the new features are categories like any other: a photograph in the rail, on the home page, in the
-- menu and in the footer; name, picture, order and on/off from Admin → Categories. Additive.
-- feature_key: this category opens a feature's own page (packages/shared-types/src/doors.ts) and never holds products. It shows
--              only while the feature itself is switched on, so nothing appears on the shop by running this file.
-- join_role:   who can register from this category's page. NULL = worked out (goods → shop, worker booking → worker, …), NONE = nobody.
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS feature_key VARCHAR(40) NULL AFTER item_type,
  ADD COLUMN IF NOT EXISTS join_role   ENUM('SELLER','DELIVERY_BOY','WORKER','DOCTOR','SCHOOL','NONE') NULL AFTER feature_key;
ALTER TABLE categories ADD UNIQUE KEY IF NOT EXISTS uq_cat_feature (feature_key);

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'list_shopping',   'SELLER',       'Shop by list',     'लिस्ट ऑर्डर',  'list',            'microphone', 0,  1, '/uploads/categories/seed/cat-list-600.webp',            '/uploads/categories/seed/cat-list-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'bulk_order',      'SELLER',       'Wedding / puja',   'शादी-पूजा',    'bada-order',      'gift',       1,  1, '/uploads/categories/seed/cat-bada-order-600.webp',      '/uploads/categories/seed/cat-bada-order-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'rides',           'DELIVERY_BOY', 'Rides',            'सवारी',        'sawari',          'motorbike',  3,  1, '/uploads/categories/seed/cat-sawari-600.webp',          '/uploads/categories/seed/cat-sawari-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'doctor',          'DOCTOR',       'Video doctor',     'वीडियो डॉक्टर', 'doctors',         'stethoscope', 4, 1, '/uploads/categories/seed/cat-doctors-600.webp',         '/uploads/categories/seed/cat-doctors-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'schools',         'SCHOOL',       'School / coaching', 'स्कूल-कोचिंग', 'school',         'article',    6,  1, '/uploads/categories/seed/cat-school-600.webp',          '/uploads/categories/seed/cat-school-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'plans',           'SELLER',       'Weekly plans',     'रोज़ का प्लान', 'plans',           'calendar',   7,  1, '/uploads/categories/seed/cat-plans-600.webp',           '/uploads/categories/seed/cat-plans-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'kheti_rates',     'SELLER',       'Farm rates',       'खेती के भाव',  'bhav-kheti',      'chart-bar',  8,  1, '/uploads/categories/seed/cat-bhav-kheti-600.webp',      '/uploads/categories/seed/cat-bhav-kheti-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'mandi_rates',     'SELLER',       'Mandi rates',      'मंडी भाव',     'bhav-mandi',      'chart-bar',  9,  1, '/uploads/categories/seed/cat-bhav-mandi-600.webp',      '/uploads/categories/seed/cat-bhav-mandi-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'jewellery_rates', 'SELLER',       'Gold & silver',    'सोना-चाँदी',   'bhav-sona-chandi', 'chart-bar', 10, 1, '/uploads/categories/seed/cat-bhav-sona-chandi-600.webp', '/uploads/categories/seed/cat-bhav-sona-chandi-320.webp');

-- the service categories the shop already has
UPDATE categories SET join_role = 'WORKER'       WHERE join_role IS NULL AND slug IN ('ghar-sewa', 'pashu-doctor');
UPDATE categories SET join_role = 'DELIVERY_BOY' WHERE join_role IS NULL AND slug = 'bhada-gadi';
UPDATE categories SET join_role = 'DOCTOR'       WHERE join_role IS NULL AND slug IN ('doctor', 'doctor-consult');
UPDATE categories SET join_role = 'SELLER'       WHERE join_role IS NULL AND slug = 'body-checkup';
