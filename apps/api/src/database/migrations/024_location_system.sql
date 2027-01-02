-- v2 P2.5b — A52 location system (MASTER §11). DEVICE_FIX · DELIVERY_PIN · APPROACH_POINT kabhi mile nahi (§11.6).
-- ⚠️ ADDITIVE ONLY: naye table, naye NULL column, naye settings (INSERT IGNORE). Koi purana column badla/hataya nahi.
-- Coordinates hamesha DECIMAL(10,7) — wahi precision jo addresses/orders me hai (§11.7: kabhi round nahi, DB hi sach).

-- DEVICE_FIX — phone/browser ki asli GPS reading, jaisi aayi (accuracy + device ka samay). Sirf kaam ki reading (≤ threshold)
-- save hoti hai; >500 m wali kabhi nahi (§11.4).
CREATE TABLE IF NOT EXISTS location_fixes (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id      BIGINT UNSIGNED NOT NULL,
  purpose      ENUM('ADDRESS','STORE','OTHER') NOT NULL DEFAULT 'ADDRESS',
  platform     ENUM('WEB','ANDROID','IOS') NOT NULL,
  lat          DECIMAL(10,7) NOT NULL,
  lng          DECIMAL(10,7) NOT NULL,
  accuracy_m   SMALLINT UNSIGNED NOT NULL,
  captured_at  DATETIME NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_fixes_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- DELIVERY_PIN — customer ne map par rakha + "यही सही जगह है" dabaya. Source server tay karta hai (C70):
-- GPS_CONFIRMED = GPS ka sujhav bina khiskaye pakka kiya · MAP_PIN = haath se khiskaya · MANUAL = admin sudhaar ·
-- LEGACY = purane app se aaya, pushti nahi (C69). NULL = pin hi nahi (sirf rasta likha) ya purana data.
ALTER TABLE addresses
  ADD COLUMN pin_source       ENUM('GPS_CONFIRMED','MAP_PIN','MANUAL','LEGACY') NULL,
  ADD COLUMN pin_confirmed_at DATETIME NULL,
  ADD COLUMN pin_confirmed_by BIGINT UNSIGNED NULL,
  ADD COLUMN device_fix_id    BIGINT UNSIGNED NULL;

-- APPROACH_POINT — sadak par alag jagah jahan gaadi pahunch sake. Asli pin ko kabhi overwrite nahi karta.
CREATE TABLE IF NOT EXISTS approach_points (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_type   ENUM('ADDRESS','STORE') NOT NULL,
  owner_id     BIGINT UNSIGNED NOT NULL,
  lat          DECIMAL(10,7) NOT NULL,
  lng          DECIMAL(10,7) NOT NULL,
  source       ENUM('AUTO_CANDIDATE','RIDER','ADMIN') NOT NULL,
  status       ENUM('UNVERIFIED','VERIFIED','REJECTED') NOT NULL DEFAULT 'UNVERIFIED',
  note         VARCHAR(300) NULL,
  created_by   BIGINT UNSIGNED NULL,
  verified_by  BIGINT UNSIGNED NULL,
  verified_at  DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_approach_owner (owner_type, owner_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Har order ki location ki tasveer — placement transaction me EK baar. Pata badle to purana order nahi badalta (§11.10).
CREATE TABLE IF NOT EXISTS order_location_snapshots (
  order_id             BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  pin_lat              DECIMAL(10,7) NULL,
  pin_lng              DECIMAL(10,7) NULL,
  pin_source           VARCHAR(20) NULL,
  pin_confirmed_at     DATETIME NULL,
  confirmed_for_order  TINYINT(1) NOT NULL DEFAULT 0,
  address_text         VARCHAR(600) NULL,
  village_id           BIGINT UNSIGNED NULL,
  locality_id          BIGINT UNSIGNED NULL,
  approach_point_id    BIGINT UNSIGNED NULL,
  pickup_lat           DECIMAL(10,7) NULL,
  pickup_lng           DECIMAL(10,7) NULL,
  pickup_source        VARCHAR(20) NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('gps_max_age_sec',        '120', 'int',    'delivery', 'GPS reading kitni purani tak maani jaaye (second) — purani reading kabhi final nahi', 1),
('gps_readings',           '3',   'int',    'delivery', 'Pin ke sujhav ke liye kitni GPS readings li jaayein (sabse acchi chuni jaati hai)', 1),
('map_tile_url',           'https://tile.openstreetmap.org/{z}/{x}/{y}.png', 'string', 'integrations', 'Map tiles ka URL ({z}/{x}/{y}) — self-host par yahan badlein', 1),
('map_tile_attribution',   '© OpenStreetMap contributors', 'string', 'integrations', 'Map par dikhne wala credit (tile policy ke hisaab se)', 1),
('store_pin_source',       '',    'string', 'delivery', 'Dukaan (pickup) pin kaise pakka hua — STORE_CONFIRMED jab admin ne map par pushti ki', 0),
('store_pin_confirmed_at', '',    'string', 'delivery', 'Dukaan pin ki pushti kab hui', 0),
('store_pin_confirmed_by', '',    'string', 'delivery', 'Dukaan pin ki pushti kisne ki (user id)', 0);
