-- v2 P9a (C152) — rate boards: farm inputs, mandi crop rates, gold/silver. Typed by admin/supervisor (rates.manage),
-- never fetched from a paid or scraped feed (MASTER §1.7). Additive only: three new tables, three flags (OFF), one permission.

CREATE TABLE IF NOT EXISTS rate_boards (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug        VARCHAR(40)  NOT NULL,
  feature_key VARCHAR(40)  NOT NULL,
  name_hi     VARCHAR(120) NOT NULL,
  name_en     VARCHAR(120) NOT NULL,
  intro_hi    VARCHAR(1000) NULL,
  intro_en    VARCHAR(1000) NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rate_boards_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_items (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  board_id    INT UNSIGNED NOT NULL,
  name_hi     VARCHAR(120) NOT NULL,
  name_en     VARCHAR(120) NOT NULL,
  unit_hi     VARCHAR(40)  NOT NULL,
  unit_en     VARCHAR(40)  NOT NULL,
  rate        DECIMAL(12,2) NULL,
  rate_date   DATE         NULL,
  note_hi     VARCHAR(200) NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  updated_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rate_items_board (board_id, is_active, sort_order),
  CONSTRAINT fk_rate_items_board FOREIGN KEY (board_id) REFERENCES rate_boards (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- append-only: every rate ever set (the public "पिछले 7 दिन" and the audit trail)
CREATE TABLE IF NOT EXISTS rate_history (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id     INT UNSIGNED NOT NULL,
  rate        DECIMAL(12,2) NOT NULL,
  rate_date   DATE         NOT NULL,
  changed_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rate_history_item (item_id, rate_date),
  CONSTRAINT fk_rate_history_item FOREIGN KEY (item_id) REFERENCES rate_items (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO rate_boards (slug, feature_key, name_hi, name_en, intro_hi, intro_en, sort_order) VALUES
  ('kheti', 'kheti_rates', 'खेती के भाव', 'Farm input rates',
   'बीज, खाद और दवा के आज के भाव — फतनपुर बाज़ार, रानीगंज। दाम दुकान पर बदल सकते हैं, ख़रीदने से पहले पूछ लें।',
   'Today''s seed, fertiliser and spray rates at Fatanpur Bazaar, Raniganj. Shop prices can change; confirm before buying.', 1),
  ('mandi', 'mandi_rates', 'मंडी भाव', 'Mandi crop rates',
   'आज व्यापारी फ़सल किस भाव ले रहे हैं — गेहूँ, धान, सरसों और बाक़ी। भाव रोज़ बदलते हैं।',
   'What traders pay for crops today — wheat, paddy, mustard and more. Rates change daily.', 2),
  ('sona-chandi', 'jewellery_rates', 'सोना-चाँदी का भाव', 'Gold & silver rates',
   'आज का सोना और चाँदी का भाव (बिना GST और बनवाई के)।',
   'Today''s gold and silver rate (before GST and making charges).', 3);

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_kheti_rates_enabled', '0', 'bool', 'feature', 'Farm input rates', 1),
  ('feature_mandi_rates_enabled', '0', 'bool', 'feature', 'Mandi crop rates', 1),
  ('feature_jewellery_rates_enabled', '0', 'bool', 'feature', 'Gold & silver rates', 1);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('rates.manage', 'Daily rates (farm, mandi, gold/silver)', 'content', 0);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'rates.manage'), ('SUPERVISOR', 'rates.manage');
