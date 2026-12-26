-- v2 P5a — delivery slots (A38) + category slot sets (A54). Additive only: new tables, new NULL-able columns,
-- no existing row changed (a category uses the standard set until an admin picks another).
CREATE TABLE IF NOT EXISTS slot_sets (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code       VARCHAR(40) NOT NULL,
  name_hi    VARCHAR(80) NOT NULL,
  name_en    VARCHAR(80) NOT NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,       -- the set every category uses unless it names another
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_slot_sets_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_slots (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slot_set_id    INT UNSIGNED NOT NULL,
  label_hi       VARCHAR(60) NOT NULL,
  label_en       VARCHAR(60) NOT NULL,
  min_minutes    INT UNSIGNED NOT NULL,
  max_minutes    INT UNSIGNED NOT NULL,
  fee            DECIMAL(10,2) NULL,                -- NULL = the area's delivery fee; a value REPLACES it (C114)
  is_default     TINYINT(1) NOT NULL DEFAULT 0,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  requires_admin TINYINT(1) NOT NULL DEFAULT 0,     -- an order with this slot is flagged for the admin to schedule
  sort_order     INT NOT NULL DEFAULT 0,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_delivery_slots_set (slot_set_id, is_active, sort_order),
  CONSTRAINT fk_delivery_slots_set FOREIGN KEY (slot_set_id) REFERENCES slot_sets (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE categories ADD COLUMN IF NOT EXISTS slot_set_id INT UNSIGNED NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS slot_id INT UNSIGNED NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS slot_label VARCHAR(60) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promised_by DATETIME NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS slot_needs_admin TINYINT(1) NOT NULL DEFAULT 0;

INSERT IGNORE INTO slot_sets (code, name_hi, name_en, is_default) VALUES
('standard', 'सामान्य', 'Standard', 1),
('building', 'भवन सामग्री', 'Building material', 0);

-- Owner 10 Dec: 30–60 min default, 2/4/6 h; building material "8 घंटे में" (normal delivery charge) and
-- "24 घंटे में" (its own charge, default ₹0 — K6). Everything here is editable in Admin → Delivery slots.
INSERT INTO delivery_slots (slot_set_id, label_hi, label_en, min_minutes, max_minutes, fee, is_default, sort_order)
SELECT s.id, x.label_hi, x.label_en, x.min_m, x.max_m, x.fee, x.is_def, x.so
FROM slot_sets s
JOIN (
  SELECT 'standard' AS code, '30–60 मिनट' AS label_hi, '30–60 min' AS label_en, 30 AS min_m, 60 AS max_m, NULL AS fee, 1 AS is_def, 1 AS so
  UNION ALL SELECT 'standard', '2 घंटे में', 'Within 2 h', 60, 120, NULL, 0, 2
  UNION ALL SELECT 'standard', '4 घंटे में', 'Within 4 h', 120, 240, NULL, 0, 3
  UNION ALL SELECT 'standard', '6 घंटे में', 'Within 6 h', 240, 360, NULL, 0, 4
  UNION ALL SELECT 'building', '8 घंटे में', 'Within 8 h', 240, 480, NULL, 1, 1
  UNION ALL SELECT 'building', '24 घंटे में', 'Within 24 h', 480, 1440, 0.00, 0, 2
) x ON x.code = s.code
WHERE NOT EXISTS (SELECT 1 FROM delivery_slots d WHERE d.slot_set_id = s.id);
