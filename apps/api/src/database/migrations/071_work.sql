-- v2 P14e (owner 26 Dec, point 12) - services: people who work (mason, electrician, farm hands, CSC …) list their jobs, the
-- customer books at the listed price or agrees one in the chat, and pays first. Bookings are `deals` of kind WORK. Additive.
CREATE TABLE IF NOT EXISTS work_types (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug       VARCHAR(60)  NOT NULL,
  grp        ENUM('HOME','BUILD','FARM','OTHER') NOT NULL,
  name       VARCHAR(80)  NOT NULL,
  name_hi    VARCHAR(80)  NOT NULL,
  hint_hi    VARCHAR(160) NULL,
  hint       VARCHAR(160) NULL,
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  sort_order INT          NOT NULL DEFAULT 0,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_work_type_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO work_types (slug, grp, name, name_hi, hint, hint_hi, sort_order) VALUES
  ('bijli-mistri', 'HOME',  'Electrician',            'बिजली मिस्त्री',       'Fan, switch, wiring, motor',        'पंखा, बोर्ड, वायरिंग, मोटर', 1),
  ('nal-mistri',   'HOME',  'Plumber',                'नल मिस्त्री (प्लंबर)',  'Tap, pipe, tank, hand pump',        'नल, पाइप, टंकी, हैंडपंप', 2),
  ('badhai',       'HOME',  'Carpenter',              'बढ़ई',                'Door, window, bed, repair',         'दरवाज़ा, खिड़की, चौकी, मरम्मत', 3),
  ('putai',        'HOME',  'Painter',                'पुताई-पेंट',           'Whitewash and paint',               'चूना, पेंट, पुट्टी', 4),
  ('raj-mistri',   'BUILD', 'Mason',                  'राजमिस्त्री',          'Brickwork, plaster, floor, roof',   'जोड़ाई, प्लास्टर, फ़र्श, छत', 10),
  ('labour',       'BUILD', 'Labourer (mason helper)', 'लेबर / बेलदार',       'Helps the mason, loading, carrying', 'मिस्त्री का साथ, ढुलाई, मसाला', 11),
  ('neev-khudai',  'BUILD', 'Foundation digging',     'नींव की खुदाई',        'Foundation, drain, pit',            'नींव, नाली, गड्ढा', 12),
  ('dhan-behan',   'FARM',  'Pulling paddy seedlings', 'धान का बेहन उखाड़ना', NULL, NULL, 20),
  ('dhan-ropai',   'FARM',  'Paddy planting',         'धान की रोपाई',        NULL, NULL, 21),
  ('dhan-katai',   'FARM',  'Paddy cutting',          'धान की कटाई',         NULL, NULL, 22),
  ('dhan-pitai',   'FARM',  'Paddy threshing',        'धान की पिटाई / मड़ाई', NULL, NULL, 23),
  ('gehu-katai',   'FARM',  'Wheat cutting',          'गेहूँ की कटाई',        NULL, NULL, 24),
  ('bhusa-dhulai', 'FARM',  'Carrying straw',         'भूसा ढोना',           NULL, NULL, 25),
  ('csc-centre',   'OTHER', 'CSC centre',             'CSC / जन सेवा केंद्र', 'Forms, certificates, bills',        'फ़ॉर्म, प्रमाण पत्र, बिल', 30),
  ('dusra-kaam',   'OTHER', 'Other work',             'दूसरा काम',           NULL, NULL, 99);

CREATE TABLE IF NOT EXISTS work_ads (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  worker_id     BIGINT UNSIGNED NOT NULL,
  type_id       INT UNSIGNED    NOT NULL,
  title         VARCHAR(80)     NOT NULL,
  about         VARCHAR(300)    NULL,
  price_mode    ENUM('FIXED','TALK') NOT NULL,
  price         DECIMAL(10,2)   NULL,
  unit          ENUM('JOB','DAY','HOUR','BIGHA','TRIP') NOT NULL DEFAULT 'JOB',
  is_on         TINYINT(1)      NOT NULL DEFAULT 1,
  hidden_reason VARCHAR(255)    NULL,
  archived_at   DATETIME        NULL,
  refreshed_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_work_ad_list (type_id, is_on, refreshed_at),
  KEY idx_work_ad_worker (worker_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS ad_id         BIGINT UNSIGNED NULL AFTER vehicle_id,
  ADD COLUMN IF NOT EXISTS work_title    VARCHAR(80)  NULL AFTER ad_id,
  ADD COLUMN IF NOT EXISTS work_unit     VARCHAR(10)  NULL AFTER work_title,
  ADD COLUMN IF NOT EXISTS qty           SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER work_unit,
  ADD COLUMN IF NOT EXISTS ends_at       DATETIME     NULL AFTER starts_at,
  ADD COLUMN IF NOT EXISTS waiting_since DATETIME     NULL AFTER offer_version,
  ADD COLUMN IF NOT EXISTS wait_alert_at DATETIME     NULL AFTER waiting_since;

-- more work came up on the spot: the worker asks, the customer pays it (or says no) before that work is done
CREATE TABLE IF NOT EXISTS deal_extras (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  deal_id            BIGINT UNSIGNED NOT NULL,
  ref                VARCHAR(24)     NOT NULL,
  amount             DECIMAL(10,2)   NOT NULL,
  provider_share     DECIMAL(10,2)   NOT NULL,
  reason             VARCHAR(200)    NOT NULL,
  status             ENUM('ASKED','PAID','REFUSED','CLOSED') NOT NULL DEFAULT 'ASKED',
  pay_method         ENUM('WALLET','ONLINE') NULL,
  gateway_payment_id VARCHAR(64)     NULL,
  paid_at            DATETIME        NULL,
  created_at         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deal_extra_ref (ref),
  KEY idx_deal_extra (deal_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- a paper is a photo and its number (C190); a worker gives a photo of the masked Aadhaar card
ALTER TABLE kyc_documents MODIFY kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR') NOT NULL;
ALTER TABLE kyc_documents ADD COLUMN IF NOT EXISTS doc_no VARCHAR(40) NULL AFTER kind;

ALTER TABLE escalations MODIFY kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT','WORK_REPLY') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_work_booking_enabled', '0', 'bool', 'feature', 'Services: workers and mistri', 1),
  ('work_max_price', '50000', 'int', 'order', 'Highest price of one service booking', 0),
  ('work_reply_minutes', '30', 'int', 'order', 'Worker has not answered a price: tell the admin after this many minutes', 0),
  ('work_docs_required', 'AADHAAR', 'string', 'order', 'Papers a worker needs before his jobs are shown', 0);

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'work_booking', 'WORKER', 'Workers & mistri', 'मिस्त्री-मज़दूर', 'sevayen', 'tool', 5, 1, '/uploads/categories/seed/cat-sevayen-600.webp', '/uploads/categories/seed/cat-sevayen-320.webp');
