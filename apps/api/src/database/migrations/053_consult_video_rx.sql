-- v2 P9d-3 (C159, A66) — the consultation itself: an in-app VIDEO call between the patient and the doctor (only around
-- the booked time, both online, up to `doctor_call_max_seconds` — owner: doctor 10 min), and the doctor's prescription
-- in `consult_prescriptions` (the older `prescriptions` table is the pharmacy Rx upload) — only the patient and that doctor see it; every save audited; never in a notification). Nothing recorded.
-- ⚠️ ADDITIVE ONLY: the ENUM gains one value at the END.

ALTER TABLE conversations
  MODIFY kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT') NOT NULL;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS consultation_id BIGINT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS consult_prescriptions (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  consultation_id    BIGINT UNSIGNED NOT NULL,
  doctor_id          BIGINT UNSIGNED NOT NULL,
  patient_id         BIGINT UNSIGNED NOT NULL,
  diagnosis          VARCHAR(500) NOT NULL,
  medicines_json     TEXT NOT NULL,
  investigations     VARCHAR(500) NULL,
  advice             VARCHAR(1000) NULL,
  follow_up_days     TINYINT UNSIGNED NULL,
  -- who wrote it, as it was that day (the profile may change later)
  doctor_name        VARCHAR(100) NOT NULL,
  doctor_qualification VARCHAR(120) NOT NULL,
  doctor_reg_no      VARCHAR(40) NOT NULL,
  doctor_council     VARCHAR(80) NOT NULL,
  restricted_checked TINYINT(1) NOT NULL DEFAULT 1,
  version            INT UNSIGNED NOT NULL DEFAULT 1,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rx_consult (consultation_id),
  KEY idx_rx_patient (patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('doctor_call_max_seconds', '600', 'int', 'communication', 'Doctor video call: longest call (seconds)', 0),
  ('consult_join_before_min', '10', 'int', 'order', 'Video call opens this many minutes before the consultation', 1),
  ('consult_join_after_min', '30', 'int', 'order', 'Video call stays open this many minutes after the slot ends', 1),
  ('rx_edit_hours', '24', 'int', 'order', 'Doctor can change a prescription for this many hours after the consultation', 0);
