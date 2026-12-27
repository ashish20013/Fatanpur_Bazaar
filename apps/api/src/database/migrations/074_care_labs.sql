-- v2 P14h (owner 26 Dec, point 9; C211-C216) - pathology and diagnostic centres: a verified centre lists its tests with price; the
-- customer books a time, pays first, and gets the report on his phone. Tables are called care_*: hospitals use the same ones (P14i).
-- Additive only.

ALTER TABLE partner_applications
  ADD COLUMN IF NOT EXISTS care_kind       ENUM('PATHOLOGY','DIAGNOSTIC','HOSPITAL') NULL,
  ADD COLUMN IF NOT EXISTS care_reg_no     VARCHAR(60)  NULL,
  ADD COLUMN IF NOT EXISTS care_reg_till   DATE         NULL,
  ADD COLUMN IF NOT EXISTS care_doctor     VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS care_doctor_reg VARCHAR(40)  NULL,
  ADD COLUMN IF NOT EXISTS care_types      VARCHAR(120) NULL;
ALTER TABLE kyc_documents MODIFY kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR','REGISTRATION','DEGREE','DRUG_LICENCE','PHARMACIST','CLINIC_REG','PCPNDT','AERB') NOT NULL;

CREATE TABLE IF NOT EXISTS care_centres (
  seller_id       BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  kind            ENUM('PATHOLOGY','DIAGNOSTIC','HOSPITAL') NOT NULL,
  reg_no          VARCHAR(60)   NOT NULL,            -- clinical establishment registration
  reg_till        DATE          NOT NULL,            -- the day after this the centre is not shown and gets no booking
  doctor          VARCHAR(100)  NOT NULL,            -- the doctor in charge (pathologist / radiologist)
  doctor_reg      VARCHAR(40)   NOT NULL,
  types           VARCHAR(120)  NOT NULL,            -- what it may list, by the papers it gave: "LAB,XRAY"
  is_open         TINYINT(1)    NOT NULL DEFAULT 1,
  open_from       CHAR(5)       NOT NULL DEFAULT '09:00',
  open_to         CHAR(5)       NOT NULL DEFAULT '18:00',
  off_days        VARCHAR(20)   NOT NULL DEFAULT '', -- weekday numbers, 0 = Sunday
  slot_min        SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  slot_cap        SMALLINT UNSIGNED NOT NULL DEFAULT 2,
  home_on         TINYINT(1)    NOT NULL DEFAULT 0,  -- comes home for the sample
  home_fee        DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  ride_on         TINYINT(1)    NOT NULL DEFAULT 0,  -- brings the patient and takes him back
  ride_fee        DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  paper_on        TINYINT(1)    NOT NULL DEFAULT 0,  -- also brings the printed report home
  paper_fee       DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  blocked_reason  VARCHAR(255)  NULL,
  reg_alert       DATE          NULL,
  verified_by     BIGINT UNSIGNED NULL,
  verified_at     DATETIME      NULL,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS care_services (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  seller_id     BIGINT UNSIGNED NOT NULL,
  type          ENUM('LAB','XRAY','ULTRASOUND','CT','MRI','ECG','OTHER') NOT NULL,
  name          VARCHAR(120)  NOT NULL,
  detail        VARCHAR(300)  NULL,                  -- what is checked in it
  prep          VARCHAR(200)  NULL,                  -- "come on an empty stomach"
  price         DECIMAL(10,2) NOT NULL,
  report_hours  SMALLINT UNSIGNED NOT NULL DEFAULT 24,
  rx_required   TINYINT(1)    NOT NULL DEFAULT 0,
  at_home       TINYINT(1)    NOT NULL DEFAULT 0,
  is_on         TINYINT(1)    NOT NULL DEFAULT 1,
  is_removed    TINYINT(1)    NOT NULL DEFAULT 0,
  stopped       VARCHAR(255)  NULL,                  -- the admin's reason
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_care_service_seller (seller_id, is_removed),
  KEY idx_care_service_type (type, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS care_number_seq (
  day DATE NOT NULL PRIMARY KEY,
  n   INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS care_bookings (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_no       VARCHAR(20)   NOT NULL,
  customer_id      BIGINT UNSIGNED NOT NULL,
  seller_id        BIGINT UNSIGNED NOT NULL,
  -- UNPAID -> BOOKED (paid) -> ACCEPTED -> [HOME, RIDE: COMING] -> DONE (his code) -> REPORTED
  status           ENUM('UNPAID','BOOKED','ACCEPTED','COMING','DONE','REPORTED','CANCELLED') NOT NULL DEFAULT 'UNPAID',
  how              ENUM('HOME','VISIT','RIDE') NOT NULL,
  slot_at          DATETIME      NOT NULL,
  patient_name     VARCHAR(100)  NOT NULL,
  patient_age      TINYINT UNSIGNED NOT NULL,
  patient_sex      ENUM('M','F','O') NOT NULL,
  rx_id            BIGINT UNSIGNED NULL,
  note             VARCHAR(300)  NULL,
  ship_name        VARCHAR(100)  NULL,
  ship_village     VARCHAR(120)  NULL,
  ship_line1       VARCHAR(255)  NULL,
  ship_landmark    VARCHAR(255)  NULL,
  ship_lat         DECIMAL(10,7) NULL,
  ship_lng         DECIMAL(10,7) NULL,
  want_paper       TINYINT(1)    NOT NULL DEFAULT 0,
  items_total      DECIMAL(10,2) NOT NULL,
  trip_fee         DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  paper_fee        DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  total            DECIMAL(10,2) NOT NULL,
  commission_pct   DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  report_hours     SMALLINT UNSIGNED NOT NULL,
  pay_method       ENUM('WALLET','ONLINE') NULL,
  amount_paid      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  refunded_amount  DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  gateway_payment_id VARCHAR(64) NULL,
  code             CHAR(4)       NOT NULL,
  paid_at          DATETIME      NULL,
  accepted_at      DATETIME      NULL,
  coming_at        DATETIME      NULL,
  done_at          DATETIME      NULL,
  reported_at      DATETIME      NULL,
  paper_at         DATETIME      NULL,
  cancelled_at     DATETIME      NULL,
  cancelled_by_role VARCHAR(20)  NULL,
  cancel_reason    VARCHAR(255)  NULL,
  rung_at          DATETIME      NULL,               -- each clock rings once
  accept_alert_at  DATETIME      NULL,
  remind_at        DATETIME      NULL,
  go_alert_at      DATETIME      NULL,
  report_alert_at  DATETIME      NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_care_booking (booking_no),
  KEY idx_care_customer (customer_id, id),
  KEY idx_care_seller (seller_id, slot_at),
  KEY idx_care_clock (status, slot_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS care_booking_items (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id   BIGINT UNSIGNED NOT NULL,
  service_id   BIGINT UNSIGNED NOT NULL,
  type         VARCHAR(12)   NOT NULL,
  name         VARCHAR(120)  NOT NULL,
  prep         VARCHAR(200)  NULL,
  price        DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_care_items (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS care_reports (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  booking_id   BIGINT UNSIGNED NOT NULL,
  file_path    VARCHAR(255)  NOT NULL,
  file_mime    VARCHAR(40)   NOT NULL,
  file_size    INT UNSIGNED  NOT NULL,
  uploaded_by  BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_care_report (booking_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations MODIFY kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT','DEAL','MED','CARE') NOT NULL;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS care_booking_id BIGINT UNSIGNED NULL;
ALTER TABLE escalations MODIFY kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT','WORK_REPLY','MED_STORE','CARE_ACCEPT','CARE_GO','CARE_REPORT') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_labs_enabled', '0', 'bool', 'feature', 'Pathology and diagnostic centres', 1),
  ('care_docs_required', 'CLINIC_REG,REGISTRATION,SHOP_PHOTO,PAN,AADHAAR', 'string', 'order', 'Papers a test centre needs before approval', 0),
  ('care_commission_pct', '0', 'decimal', 'order', 'Commission on tests (%)', 0),
  ('care_accept_minutes', '15', 'int', 'order', 'Centre has not answered a paid booking: tell the admin after (minutes)', 0),
  ('care_lead_minutes', '60', 'int', 'order', 'A test can be booked at the earliest (minutes) from now', 1),
  ('care_days_ahead', '7', 'int', 'order', 'A test can be booked this many days ahead', 1),
  ('care_max_trip_fee', '500', 'int', 'order', 'Highest charge a centre may set for coming home or for the vehicle', 0),
  ('care_blocked_words', 'लिंग जाँच,लिंग जांच,लिंग परीक्षण,भ्रूण लिंग,gender,sex determination,sex test,boy or girl,ling janch,ladka ladki', 'string', 'order', 'Words that may not be in the name of a test (comma separated)', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('care.manage', 'Test centres and hospitals: check centres, services and bookings', 'pharmacy', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'care.manage');

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'labs', 'SELLER', 'Test centre', 'जाँच केंद्र', 'jaanch-kendra', 'stethoscope', 4, 1, '/uploads/categories/seed/cat-jaanch-kendra-600.webp', '/uploads/categories/seed/cat-jaanch-kendra-320.webp');
