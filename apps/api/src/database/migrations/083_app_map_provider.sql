-- C249 (owner 29 Dec) — the Android app draws its maps with Google's own map when the build carries a key; otherwise OpenStreetMap.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('app_map_provider', 'GOOGLE', 'string', 'integrations', 'Map in the Android app (GOOGLE / OSM)', 1);
