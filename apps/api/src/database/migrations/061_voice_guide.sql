-- v2 P11c (C168, A45) — spoken help and a spoken "yes" to a cash order. Settings only. Additive.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_voice_guide_enabled', '0', 'bool', 'feature', 'Spoken help and a spoken yes', 1),
  ('voice_order_enabled', '1', 'bool', 'order', 'Cash orders can be confirmed by voice', 1);
