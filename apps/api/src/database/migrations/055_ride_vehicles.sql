-- v2 P10a (C161, C162) — bike / auto / taxi rides, part 1: the riders' ride vehicles, their papers (private files, expiry),
-- and the owner's own legal-check record that must exist before rides can be switched on. Additive only.
-- ⚠️ Vehicle papers and legal checks are legal records — rows are never hard-deleted.
CREATE TABLE IF NOT EXISTS ride_vehicles (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rider_id     BIGINT UNSIGNED NOT NULL,
  kind         ENUM('BIKE','AUTO','TAXI') NOT NULL,
  reg_no       VARCHAR(16)     NOT NULL,
  model        VARCHAR(60)     NOT NULL,
  colour       VARCHAR(30)     NULL,
  seats        TINYINT UNSIGNED NOT NULL DEFAULT 1,
  status       ENUM('PENDING','APPROVED','REJECTED','ARCHIVED') NOT NULL DEFAULT 'PENDING',
  review_note  VARCHAR(255)    NULL,
  reviewed_by  BIGINT UNSIGNED NULL,
  reviewed_at  DATETIME        NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ride_vehicle_reg (reg_no),
  KEY idx_ride_vehicle_rider (rider_id, status),
  KEY idx_ride_vehicle_status (status, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ride_vehicle_docs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  vehicle_id   BIGINT UNSIGNED NOT NULL,
  rider_id     BIGINT UNSIGNED NOT NULL,
  kind         ENUM('RC','INSURANCE','LICENCE','PERMIT','FITNESS','PUC','OTHER') NOT NULL,
  doc_no       VARCHAR(40)     NULL,
  expires_on   DATE            NULL,
  file_path    VARCHAR(255)    NOT NULL,
  file_mime    VARCHAR(40)     NOT NULL,
  file_size    INT UNSIGNED    NOT NULL,
  status       ENUM('PENDING','ACCEPTED','REJECTED') NOT NULL DEFAULT 'PENDING',
  review_note  VARCHAR(255)    NULL,
  reviewed_by  BIGINT UNSIGNED NULL,
  reviewed_at  DATETIME        NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ride_doc_vehicle (vehicle_id, kind, status),
  KEY idx_ride_doc_expiry (status, expires_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ride_legal_checks (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  checked_on   DATE            NOT NULL,
  valid_until  DATE            NOT NULL,
  summary      VARCHAR(600)    NOT NULL,
  created_by   BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ride_legal_valid (valid_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_rides_enabled', '0', 'bool', 'feature', 'Bike / auto / taxi rides (website)', 1),
  ('feature_rides_app_enabled', '0', 'bool', 'feature', 'Bike / auto / taxi rides (Android app)', 1),
  ('ride_bike_enabled', '0', 'bool', 'rides', 'Bike rides on', 1),
  ('ride_auto_enabled', '0', 'bool', 'rides', 'Auto rides on', 1),
  ('ride_taxi_enabled', '0', 'bool', 'rides', 'Taxi rides on', 1),
  ('ride_rate_bike_per_km', '8.00', 'decimal', 'rides', 'Bike fare per km', 1),
  ('ride_rate_auto_per_km', '0.00', 'decimal', 'rides', 'Auto fare per km', 1),
  ('ride_rate_taxi_per_km', '0.00', 'decimal', 'rides', 'Taxi fare per km', 1),
  ('ride_docs_bike', 'RC,INSURANCE,LICENCE', 'string', 'rides', 'Papers a bike needs', 0),
  ('ride_docs_auto', 'RC,INSURANCE,LICENCE,PERMIT', 'string', 'rides', 'Papers an auto needs', 0),
  ('ride_docs_taxi', 'RC,INSURANCE,LICENCE,PERMIT', 'string', 'rides', 'Papers a taxi needs', 0),
  ('ride_doc_warn_days', '15', 'int', 'rides', 'Warn this many days before a paper expires', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('rides.verify', 'Check ride vehicles and their papers', 'staff', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'rides.verify');
