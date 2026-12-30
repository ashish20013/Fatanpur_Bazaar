-- C284 (owner 30 Dec) — three YouTube videos under "How to order"; empty until the owner pastes a link.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('how_videos_enabled',   '1', 'bool',   'content', 'Show videos under How to order', 1),
  ('how_video_1_url',      '',  'string', 'content', 'Video 1: YouTube link',      0),
  ('how_video_1_title_hi', '',  'string', 'content', 'Video 1: title (Hindi)',     0),
  ('how_video_1_title_en', '',  'string', 'content', 'Video 1: title (English)',   0),
  ('how_video_2_url',      '',  'string', 'content', 'Video 2: YouTube link',      0),
  ('how_video_2_title_hi', '',  'string', 'content', 'Video 2: title (Hindi)',     0),
  ('how_video_2_title_en', '',  'string', 'content', 'Video 2: title (English)',   0),
  ('how_video_3_url',      '',  'string', 'content', 'Video 3: YouTube link',      0),
  ('how_video_3_title_hi', '',  'string', 'content', 'Video 3: title (Hindi)',     0),
  ('how_video_3_title_en', '',  'string', 'content', 'Video 3: title (English)',   0);
