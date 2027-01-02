-- C237 — a delivery rider carries customers' goods and cash: his papers are looked at before he is let in. Shops: the panel decides.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('rider_docs_required', 'AADHAAR', 'string', 'order', 'Papers that must be accepted before a delivery rider is approved', 0),
  ('shop_docs_required', 'NONE', 'string', 'order', 'Papers that must be accepted before an ordinary shop is approved', 0);
