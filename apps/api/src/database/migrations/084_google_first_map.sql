-- C253 (owner 29 Dec) — Google's map first, inside its free share only; our own setup when the share is nearly used.
-- Nothing changes until all three keys are in the panel and the shared counter answers. app_map_provider (083) is no longer read.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('map_mode', 'AUTO', 'string', 'integrations', 'Map: Google or our own (AUTO / OSM)', 0),
  ('google_maps_web_key', '', 'string', 'integrations', 'Google Maps key: website', 0),
  ('google_maps_android_key', '', 'string', 'integrations', 'Google Maps key: Android app', 1),
  ('google_maps_server_key', '', 'string', 'integrations', 'Google Maps key: server (routes)', 0),
  ('map_switch_percent', '90', 'int', 'integrations', 'Switch at this % of the free share', 0),
  ('map_day_limit', '1800', 'int', 'integrations', 'Google: limit for one day', 0),
  ('map_switch_url', 'http://mapswitch:8010', 'string', 'integrations', 'Map counter internal URL', 0);
