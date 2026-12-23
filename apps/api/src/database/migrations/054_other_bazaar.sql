-- v2 P9e (C160) — "दूसरे बाज़ार से खरीदें": a switch (OFF) and a link the owner sets. The site only sends the visitor there;
-- nothing is sold or stored for it. Additive only.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_other_bazaar_enabled', '0', 'bool', 'feature', 'Shop at another bazaar (link out)', 1),
  ('other_bazaar_url', '', 'string', 'brand', 'Another bazaar: link', 1),
  ('other_bazaar_name_hi', 'दूसरे बाज़ार से खरीदें', 'string', 'brand', 'Another bazaar: button text (Hindi)', 1),
  ('other_bazaar_name_en', 'Shop at another bazaar', 'string', 'brand', 'Another bazaar: button text (English)', 1);
