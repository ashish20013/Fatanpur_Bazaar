-- v2 P11b (C167, A45) — shopping from a spoken / typed list. Settings only; the text itself is never stored. Additive.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_list_shopping_enabled', '0', 'bool', 'feature', 'Shopping from a spoken / typed list', 1),
  ('list_voice_enabled', '1', 'bool', 'catalog', 'Microphone on the list screen', 1);
