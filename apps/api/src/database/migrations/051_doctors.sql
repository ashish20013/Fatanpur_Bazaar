-- v2 P9d-1 (C157, A48) — doctors join: role DOCTOR (only through an approved application, checked by someone holding
-- `doctors.verify`), the doctor's fee entered at registration (editable later by the doctor and by the admin; every
-- change in doctor_fee_history + audit), commission set by the admin (0 % when left empty), flags.
--
-- ⚠️ ADDITIVE ONLY. ENUMs gain values at the END, nothing renamed or dropped; the old image never writes 'DOCTOR'.

ALTER TABLE users
  MODIFY role ENUM('CUSTOMER','ADMIN','SUPERVISOR','DELIVERY_BOY','SELLER','WORKER','DOCTOR') NOT NULL DEFAULT 'CUSTOMER';
ALTER TABLE role_permissions
  MODIFY role ENUM('CUSTOMER','ADMIN','SUPERVISOR','DELIVERY_BOY','SELLER','WORKER','DOCTOR') NOT NULL;
ALTER TABLE partner_applications
  MODIFY requested_role ENUM('SELLER','WORKER','DELIVERY_BOY','DOCTOR') NOT NULL;

-- What the reviewer checks (NMC / State Medical Council) and what the doctor charges. Public later: name, degree,
-- speciality, council + registration number (Telemedicine Practice Guidelines 2020 ask for it to be shown), fee.
ALTER TABLE partner_applications
  ADD COLUMN IF NOT EXISTS doctor_reg_no        VARCHAR(40)  NULL,
  ADD COLUMN IF NOT EXISTS doctor_council       VARCHAR(80)  NULL,
  ADD COLUMN IF NOT EXISTS doctor_qualification VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS doctor_speciality    VARCHAR(80)  NULL,
  ADD COLUMN IF NOT EXISTS doctor_experience    TINYINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS doctor_fee           DECIMAL(10,2) NULL;

-- A SERVICE category that is the doctor's door ("डॉक्टर के रूप में जुड़ें") and, in P9d-2, where consultations are booked.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS doctor_booking TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS doctor_profiles (
  user_id         BIGINT UNSIGNED NOT NULL,
  display_name    VARCHAR(100) NOT NULL,
  qualification   VARCHAR(120) NOT NULL,
  speciality      VARCHAR(80)  NOT NULL,
  reg_no          VARCHAR(40)  NOT NULL,
  council         VARCHAR(80)  NOT NULL,
  experience_years TINYINT UNSIGNED NULL,
  languages       VARCHAR(120) NULL,
  about           VARCHAR(1000) NULL,
  fee             DECIMAL(10,2) NOT NULL,
  is_listed       TINYINT(1) NOT NULL DEFAULT 1,
  is_available    TINYINT(1) NOT NULL DEFAULT 0,
  application_id  BIGINT UNSIGNED NULL,
  verified_by     BIGINT UNSIGNED NULL,
  verified_at     DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  KEY idx_doctor_listed (is_listed, speciality)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every fee the doctor ever had: who changed it (doctor or admin), when, from → to, why. Never deleted.
CREATE TABLE IF NOT EXISTS doctor_fee_history (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  doctor_id     BIGINT UNSIGNED NOT NULL,
  old_fee       DECIMAL(10,2) NULL,
  new_fee       DECIMAL(10,2) NOT NULL,
  changed_by    BIGINT UNSIGNED NOT NULL,
  changed_role  VARCHAR(16) NOT NULL,
  reason        VARCHAR(255) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_dfh_doctor (doctor_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_doctor_enabled', '0', 'bool', 'feature', 'Doctor consultation (website)', 1),
  ('feature_doctor_app_enabled', '0', 'bool', 'feature', 'Doctor consultation (Android app)', 1),
  ('feature_pharmacy_app_enabled', '0', 'bool', 'feature', 'Medicines in the Android app', 1),
  ('doctor_commission_pct', '0', 'decimal', 'catalog', 'Commission on doctor consultations (%)', 0),
  ('doctor_fee_max', '2000', 'int', 'catalog', 'Highest consultation fee a doctor may set (₹)', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('doctors.verify', 'Verify doctors (registration number) and change their fee', 'staff', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'doctors.verify');
