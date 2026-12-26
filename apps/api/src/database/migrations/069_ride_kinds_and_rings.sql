-- v2 P14c (C189-C191, owner 26 Dec) - more ride vehicles, PAN and Aadhaar papers, the order in which phones ring,
-- riders who only do rides, and a shorter reminder for partners' money. Additive only.
ALTER TABLE ride_vehicles MODIFY kind ENUM('BIKE','AUTO','TAXI','SCOOTY','ERICKSHAW','BOLERO') NOT NULL;
ALTER TABLE rides MODIFY vehicle_kind ENUM('BIKE','AUTO','TAXI','SCOOTY','ERICKSHAW','BOLERO') NOT NULL;
ALTER TABLE ride_vehicle_docs MODIFY kind ENUM('RC','INSURANCE','LICENCE','PERMIT','FITNESS','PUC','OTHER','PAN','AADHAAR') NOT NULL;
ALTER TABLE rides
  ADD COLUMN IF NOT EXISTS ring_step TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER searching_since,
  ADD COLUMN IF NOT EXISTS next_ring_at DATETIME NULL AFTER ring_step;
UPDATE rides SET next_ring_at = NOW() WHERE status = 'SEARCHING' AND escalated_at IS NULL AND next_ring_at IS NULL;
ALTER TABLE staff_profiles ADD COLUMN IF NOT EXISTS ride_only TINYINT(1) NOT NULL DEFAULT 0;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('ride_scooty_enabled', '0', 'bool', 'rides', 'Scooty rides on', 1),
  ('ride_erickshaw_enabled', '0', 'bool', 'rides', 'Battery rickshaw rides on', 1),
  ('ride_bolero_enabled', '0', 'bool', 'rides', 'Bolero rides on', 1),
  ('ride_rate_scooty_per_km', '0.00', 'decimal', 'rides', 'Scooty fare per km', 1),
  ('ride_rate_erickshaw_per_km', '0.00', 'decimal', 'rides', 'Battery rickshaw fare per km', 1),
  ('ride_rate_bolero_per_km', '0.00', 'decimal', 'rides', 'Bolero fare per km', 1),
  ('ride_docs_scooty', 'RC,INSURANCE,LICENCE,PAN,AADHAAR', 'string', 'rides', 'Papers a scooty needs', 0),
  ('ride_docs_erickshaw', 'RC,INSURANCE,LICENCE,PAN,AADHAAR', 'string', 'rides', 'Papers a battery rickshaw needs', 0),
  ('ride_docs_bolero', 'RC,INSURANCE,LICENCE,PERMIT,PAN,AADHAAR', 'string', 'rides', 'Papers a Bolero needs', 0),
  ('ride_ring_delivery_times', '2', 'int', 'rides', 'Ring delivery riders this many times', 0),
  ('ride_ring_delivery_gap', '2', 'int', 'rides', 'Minutes between those rings', 0),
  ('ride_ring_only_times', '3', 'int', 'rides', 'Then ring ride-only riders this many times', 0),
  ('ride_ring_only_gap', '1', 'int', 'rides', 'Minutes between those rings', 0);
-- only where the owner has not changed the list himself
UPDATE settings SET value = 'RC,INSURANCE,LICENCE,PAN,AADHAAR' WHERE `key` = 'ride_docs_bike' AND value = 'RC,INSURANCE,LICENCE';
UPDATE settings SET value = 'RC,INSURANCE,LICENCE,PERMIT,PAN,AADHAAR' WHERE `key` IN ('ride_docs_auto', 'ride_docs_taxi') AND value = 'RC,INSURANCE,LICENCE,PERMIT';
UPDATE settings SET value = '12' WHERE `key` = 'payout_remind_hours' AND value = '24';
UPDATE settings SET value = '24' WHERE `key` = 'payout_alert_hours' AND value = '48';
-- replaced by the four ring settings above; older code falls back to its own 5 minutes when the row is not there
DELETE FROM settings WHERE `key` = 'ride_accept_minutes';
