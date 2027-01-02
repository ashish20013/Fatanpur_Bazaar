-- v2 P9d-2 (C158, A65) — a patient books a doctor's slot: consent (Telemedicine Practice Guidelines 2020), the whole fee
-- paid first (wallet or online), the doctor's share after the consultation (fee − commission, 0 % by default) into his
-- wallet and the payout list. A cancelled consultation (by the doctor, by the admin, or by the patient in time) returns
-- the whole fee to the patient's wallet. Additive only.

CREATE TABLE IF NOT EXISTS doctor_slots (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  doctor_id      BIGINT UNSIGNED NOT NULL,
  slot_date      DATE NOT NULL,
  start_time     TIME NOT NULL,
  end_time       TIME NOT NULL,
  status         ENUM('OPEN','HELD','BOOKED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  consultation_id BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_doctor_slot (doctor_id, slot_date, start_time),
  KEY idx_slot_open (doctor_id, status, slot_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consultation_number_seq (
  day DATE NOT NULL,
  n   INT UNSIGNED NOT NULL,
  PRIMARY KEY (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS consultations (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  consult_number   VARCHAR(24) NOT NULL,
  patient_id       BIGINT UNSIGNED NOT NULL,
  doctor_id        BIGINT UNSIGNED NOT NULL,
  slot_id          BIGINT UNSIGNED NOT NULL,
  slot_date        DATE NOT NULL,
  start_time       TIME NOT NULL,
  end_time         TIME NOT NULL,
  patient_name     VARCHAR(100) NOT NULL,
  patient_age      TINYINT UNSIGNED NOT NULL,
  patient_gender   ENUM('F','M','O') NOT NULL,
  problem_text     VARCHAR(1000) NOT NULL,
  consent_at       DATETIME NOT NULL,
  consent_version  VARCHAR(24) NOT NULL,
  fee              DECIMAL(10,2) NOT NULL,
  commission_pct   DECIMAL(5,2) NOT NULL DEFAULT 0,
  doctor_share     DECIMAL(10,2) NOT NULL,
  pay_method       ENUM('WALLET','ONLINE') NOT NULL,
  amount_paid      DECIMAL(10,2) NOT NULL DEFAULT 0,
  gateway_payment_id VARCHAR(64) NULL,
  status           ENUM('PENDING_PAYMENT','CONFIRMED','COMPLETED','CANCELLED','EXPIRED') NOT NULL DEFAULT 'PENDING_PAYMENT',
  paid_at          DATETIME NULL,
  completed_at     DATETIME NULL,
  cancelled_at     DATETIME NULL,
  cancelled_by_role VARCHAR(16) NULL,
  cancel_reason    VARCHAR(255) NULL,
  refunded_amount  DECIMAL(10,2) NOT NULL DEFAULT 0,
  overdue_alert_at DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_consult_number (consult_number),
  KEY idx_consult_patient (patient_id, id),
  KEY idx_consult_doctor (doctor_id, slot_date),
  KEY idx_consult_status (status, slot_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('doctor_slot_minutes', '15', 'int', 'order', 'Doctor consultation slot length (minutes)', 1),
  ('consult_pay_minutes', '15', 'int', 'order', 'Time to pay for a consultation before the slot is freed (minutes)', 0),
  ('consult_cancel_hours', '2', 'int', 'order', 'Patient may cancel a consultation up to (hours before)', 1),
  ('consult_overdue_hours', '2', 'int', 'order', 'Admin alert when a consultation is not finished this long after its slot (hours)', 0);
