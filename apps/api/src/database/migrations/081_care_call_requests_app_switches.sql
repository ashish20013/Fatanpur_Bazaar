-- C240 (owner 29 Dec) — nobody rings customer care; he asks for a call and customer care calls him.
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS call_asked_at DATETIME NULL,
  ADD INDEX IF NOT EXISTS idx_conv_call_asked (call_asked_at);

-- C241 — every health category has its own switch for the Android app. Each starts as the app shows it today.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public)
  SELECT 'feature_medstore_app_enabled', IF(COALESCE(MAX(IF(`key` = 'feature_medstore_enabled', value, NULL)), '0') = '1' AND COALESCE(MAX(IF(`key` = 'feature_pharmacy_app_enabled', value, NULL)), '0') = '1', '1', '0'), 'bool', 'feature', 'Medical stores (Android app)', 1 FROM settings;
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public)
  SELECT 'feature_labs_app_enabled', IF(COALESCE(MAX(IF(`key` = 'feature_labs_enabled', value, NULL)), '0') = '1' AND COALESCE(MAX(IF(`key` = 'feature_doctor_app_enabled', value, NULL)), '0') = '1', '1', '0'), 'bool', 'feature', 'Test centres (Android app)', 1 FROM settings;
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public)
  SELECT 'feature_hospital_app_enabled', IF(COALESCE(MAX(IF(`key` = 'feature_hospital_enabled', value, NULL)), '0') = '1' AND COALESCE(MAX(IF(`key` = 'feature_doctor_app_enabled', value, NULL)), '0') = '1', '1', '0'), 'bool', 'feature', 'Hospitals (Android app)', 1 FROM settings;
-- it used to need the website switch as well; with that one off the app must stay as it is
UPDATE settings a JOIN settings w ON w.`key` = 'feature_doctor_enabled' SET a.value = '0' WHERE a.`key` = 'feature_doctor_app_enabled' AND w.value <> '1' AND a.value = '1';

-- Any category can be kept out of the app: 'OFF', or the switch it goes with. NULL = shown.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS app_switch VARCHAR(40) NULL;
UPDATE categories SET app_switch = 'doctor_app' WHERE app_switch IS NULL AND feature_key IS NULL AND (join_role = 'DOCTOR' OR doctor_booking = 1);
UPDATE categories SET app_switch = 'labs_app' WHERE app_switch IS NULL AND feature_key IS NULL AND slug = 'body-checkup';
