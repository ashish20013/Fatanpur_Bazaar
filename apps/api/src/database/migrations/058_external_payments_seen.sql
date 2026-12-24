-- v2 (C165) — one row per gateway payment seen for a plan / consultation / ride (SUB- / DC- / RD-): the same payment told
-- twice (webhook + reconcile) is done once, and a SECOND payment for something already paid goes back in full. Additive.
CREATE TABLE IF NOT EXISTS external_payments_seen (
  gateway_payment_id VARCHAR(64)   NOT NULL,
  ref                VARCHAR(40)   NOT NULL,
  amount             DECIMAL(10,2) NULL,
  created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (gateway_payment_id),
  KEY idx_ext_pay_ref (ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('ride_pickup_village_km', '5', 'decimal', 'rides', 'Pickup pin may be this far (km) from the chosen village', 0);
