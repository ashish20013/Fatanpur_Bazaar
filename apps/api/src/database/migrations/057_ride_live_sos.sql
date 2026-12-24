-- v2 P10c (C164) — during a ride: the rider's live position (last point on the ride + sparse breadcrumbs),
-- rider ↔ customer chat / call only while the ride is on (conversation kind RIDE, already in the ENUM since 035),
-- and an SOS to customer care. Additive only.
ALTER TABLE rides
  ADD COLUMN IF NOT EXISTS last_lat        DECIMAL(10,7)     NULL AFTER vehicle_id,
  ADD COLUMN IF NOT EXISTS last_lng        DECIMAL(10,7)     NULL AFTER last_lat,
  ADD COLUMN IF NOT EXISTS last_accuracy_m SMALLINT UNSIGNED NULL AFTER last_lng,
  ADD COLUMN IF NOT EXISTS last_at         DATETIME          NULL AFTER last_accuracy_m;

CREATE TABLE IF NOT EXISTS ride_locations (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ride_id     BIGINT UNSIGNED NOT NULL,
  rider_id    BIGINT UNSIGNED NOT NULL,
  lat         DECIMAL(10,7)   NOT NULL,
  lng         DECIMAL(10,7)   NOT NULL,
  accuracy_m  SMALLINT UNSIGNED NULL,
  recorded_at DATETIME        NOT NULL,
  PRIMARY KEY (id),
  KEY idx_ride_loc (ride_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ride_sos (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ride_id      BIGINT UNSIGNED NOT NULL,
  raised_by    BIGINT UNSIGNED NOT NULL,
  raised_role  ENUM('CUSTOMER','RIDER') NOT NULL,
  note         VARCHAR(255)    NULL,
  lat          DECIMAL(10,7)   NULL,
  lng          DECIMAL(10,7)   NULL,
  handled_by   BIGINT UNSIGNED NULL,
  handled_at   DATETIME        NULL,
  handled_note VARCHAR(255)    NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ride_sos_open (handled_at, id),
  KEY idx_ride_sos_ride (ride_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ride_id BIGINT UNSIGNED NULL AFTER consultation_id;
