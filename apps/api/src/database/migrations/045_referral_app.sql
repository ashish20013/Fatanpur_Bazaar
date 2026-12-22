-- v2 P8c (A43, C151) — owner 22 Dec 2026: "referral ka 10 rs ... automatic add ho jaye". The reward becomes ₹10
-- (only if still the old ₹50 default — a value the owner set by hand is left alone), and the Android app's
-- signing fingerprint goes in the panel so https://fatanpurbazaar.com/r/CODE opens the app (App Links).
UPDATE settings SET `value` = '10.00' WHERE `key` = 'referral_reward' AND `value` = '50.00';

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('android_cert_sha256', '', 'string', 'integrations', 'Android app signing SHA-256 (Play Console → App integrity), for App Links', 1);
