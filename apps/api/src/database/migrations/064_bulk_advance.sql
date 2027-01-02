-- v2 P11f (C171, owner 24 Dec) — a big order takes an advance; the whole of the rest is paid at delivery. Additive.
-- advance_amount belongs to the newest price list; NULL (a price sent before this) = the full price is paid first.
-- status PAID = the advance has come; what is still due = final_total − amount_paid.
ALTER TABLE bulk_requests
  ADD COLUMN IF NOT EXISTS advance_amount      DECIMAL(10,2) NULL AFTER final_total,
  ADD COLUMN IF NOT EXISTS balance_method      ENUM('WALLET','ONLINE','MANUAL') NULL AFTER paid_at,
  ADD COLUMN IF NOT EXISTS balance_reference   VARCHAR(80) NULL AFTER balance_method,
  ADD COLUMN IF NOT EXISTS balance_gateway_id  VARCHAR(64) NULL AFTER balance_reference,
  ADD COLUMN IF NOT EXISTS balance_paid_at     DATETIME    NULL AFTER balance_gateway_id;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('bulk_advance_percent', '30', 'int', 'order', 'Big order: advance (% of the price)', 0);
