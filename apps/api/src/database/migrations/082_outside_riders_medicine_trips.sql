-- C244 (owner 29 Dec) — an order nobody of ours takes goes to the riders who only do rides, like a ride already does (C191).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS pool_since DATETIME NULL,       -- free for a rider to take since then
  ADD COLUMN IF NOT EXISTS outside_at DATETIME NULL;       -- open to ride-only riders since then

-- C245 (owner 29 Dec) — our riders bring medicines, not the store. Orders already placed stay with the store.
ALTER TABLE med_orders
  MODIFY COLUMN status ENUM('OPEN','TAKEN','UNPAID','PLACED','ACCEPTED','READY','OUT','DELIVERED','CANCELLED') NOT NULL,
  ADD COLUMN IF NOT EXISTS by_rider TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ready_at DATETIME NULL;

CREATE TABLE IF NOT EXISTS med_trips (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id         BIGINT UNSIGNED NOT NULL,
  return_id        BIGINT UNSIGNED NULL,
  kind             ENUM('DELIVER','RETURN','REPLACE') NOT NULL,
  status           ENUM('SEARCHING','TAKEN','PICKED','DONE','CANCELLED') NOT NULL DEFAULT 'SEARCHING',
  rider_id         BIGINT UNSIGNED NULL,
  earning          DECIMAL(10,2) NOT NULL,
  ring_step        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_ring_at     DATETIME NULL,
  escalated_at     DATETIME NULL,
  searching_since  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  taken_at         DATETIME NULL,
  picked_at        DATETIME NULL,
  done_at          DATETIME NULL,
  last_lat         DECIMAL(10,7) NULL,
  last_lng         DECIMAL(10,7) NULL,
  last_accuracy_m  SMALLINT UNSIGNED NULL,
  last_at          DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  open_slot        TINYINT GENERATED ALWAYS AS (IF(status IN ('SEARCHING','TAKEN','PICKED'), 1, NULL)) STORED,
  UNIQUE KEY uq_med_trip_open (order_id, open_slot),
  KEY idx_med_trip_rider (rider_id, status),
  KEY idx_med_trip_wait (status, next_ring_at),
  CONSTRAINT fk_med_trip_order FOREIGN KEY (order_id) REFERENCES med_orders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations
  MODIFY COLUMN kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT','DEAL','MED','CARE','MED_RIDER') NOT NULL,
  ADD COLUMN IF NOT EXISTS med_trip_id BIGINT UNSIGNED NULL;
ALTER TABLE escalations MODIFY COLUMN kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT','WORK_REPLY','MED_STORE','CARE_ACCEPT','CARE_GO','CARE_REPORT','CHAT_REPLY','MED_RIDER') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('pool_outside_minutes', '4', 'int', 'order', 'Nobody of ours took the order: ring ride-only riders after (minutes, 0 = never)', 0),
  ('med_delivery_by', 'RIDER', 'string', 'order', 'Medicines are brought by (RIDER / STORE)', 0),
  ('med_delivery_fee', '20.00', 'decimal', 'order', 'Medicines: delivery charge when our rider brings them (₹)', 1);
