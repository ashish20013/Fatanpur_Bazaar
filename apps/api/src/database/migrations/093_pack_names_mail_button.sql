-- C307 (owner 1 Jan 2027) — every pack has its own name, size, price and stock, and that includes the product's own (base) pack.
-- Two packs of one size ("1 packet" for Rs 10 and for Rs 20) are told apart by this name.
ALTER TABLE products ADD COLUMN IF NOT EXISTS pack_label_hi VARCHAR(60) NULL AFTER unit_value;
ALTER TABLE products ADD COLUMN IF NOT EXISTS pack_label_en VARCHAR(60) NULL AFTER pack_label_hi;

-- C308 (owner 1 Jan 2027) — the "log in with email" button: shown or not, and shown-but-invisible.
INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('mail_login_button_show',      '1', 'bool', 'auth', 'Login with email: show the button', 1),
  ('mail_login_button_invisible', '0', 'bool', 'auth', 'Login with email: button works but cannot be seen', 1);
