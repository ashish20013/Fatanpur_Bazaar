-- v2 P14i (owner 26 Dec, point 10; C217-C222) - hospitals, on the tables of the test centres (074): departments, doctors to see, operations,
-- beds / ICU / ventilator by the day, and an ambulance that can be asked for now. Additive only.

ALTER TABLE partner_applications
  ADD COLUMN IF NOT EXISTS care_dept_ids VARCHAR(200) NULL;
ALTER TABLE kyc_documents MODIFY kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR','REGISTRATION','DEGREE','DRUG_LICENCE','PHARMACIST','CLINIC_REG','PCPNDT','AERB','FIRE_NOC','BMW','AMBULANCE') NOT NULL;

ALTER TABLE care_centres
  ADD COLUMN IF NOT EXISTS emergency     TINYINT(1)   NOT NULL DEFAULT 0,   -- open day and night
  ADD COLUMN IF NOT EXISTS ambulance_on  TINYINT(1)   NOT NULL DEFAULT 0,   -- only with its accepted paper
  ADD COLUMN IF NOT EXISTS ambulance_fee DECIMAL(8,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS about         VARCHAR(400) NULL;

CREATE TABLE IF NOT EXISTS care_centre_depts (
  seller_id BIGINT UNSIGNED NOT NULL,
  dept_id   INT UNSIGNED    NOT NULL,
  PRIMARY KEY (seller_id, dept_id),
  KEY idx_care_dept (dept_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE care_services
  MODIFY type ENUM('LAB','XRAY','ULTRASOUND','CT','MRI','ECG','OTHER','OPD','OPERATION','BED','ICU','VENTILATOR') NOT NULL,
  ADD COLUMN IF NOT EXISTS doctor   VARCHAR(100) NULL,                      -- who sees or operates
  ADD COLUMN IF NOT EXISTS free_now SMALLINT UNSIGNED NULL;                 -- beds free right now, kept by the hospital; NULL = not counted

ALTER TABLE care_bookings
  MODIFY how ENUM('HOME','VISIT','RIDE','AMBULANCE') NOT NULL,
  ADD COLUMN IF NOT EXISTS is_now       TINYINT(1) NOT NULL DEFAULT 0,      -- "send it now"
  ADD COLUMN IF NOT EXISTS needs_report TINYINT(1) NOT NULL DEFAULT 1;      -- 0 = finished with the patient's code

ALTER TABLE care_booking_items
  ADD COLUMN IF NOT EXISTS quantity SMALLINT UNSIGNED NOT NULL DEFAULT 1;   -- days, for a bed

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_hospital_enabled', '0', 'bool', 'feature', 'Hospitals', 1),
  ('hospital_docs_required', 'CLINIC_REG,REGISTRATION,FIRE_NOC,BMW,SHOP_PHOTO,PAN,AADHAAR', 'string', 'order', 'Papers a hospital needs before approval', 0),
  ('hospital_commission_pct', '0', 'decimal', 'order', 'Commission on hospital services (%)', 0),
  ('care_ambulance_minutes', '5', 'int', 'order', 'Vehicle asked for now and nobody set out: tell the admin after (minutes)', 0),
  ('care_max_ambulance_fee', '3000', 'int', 'order', 'Highest ambulance charge a hospital may set', 0);

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'hospital', 'SELLER', 'Hospital', 'अस्पताल', 'aspatal', 'stethoscope', 4, 1, '/uploads/categories/seed/cat-aspatal-600.webp', '/uploads/categories/seed/cat-aspatal-320.webp');
