-- v2 P2.6 — Global Admin control plane (MASTER §5). Owner decision 17 Dec 2026 (C75).
-- ⚠️ ADDITIVE ONLY: INSERT IGNORE of new settings rows. No existing value is changed.

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
-- Privacy: shop number hidden by default (MASTER §2); rider↔customer numbers stay ON until P6 in-app calling.
('show_support_phone',          '0', 'bool',   'privacy',      'Show the shop phone number on website/app', 1),
('share_phone_rider_customer',  '1', 'bool',   'privacy',      'Rider and customer see each other''s number', 0),
-- Brand: social links (footer)
('social_facebook_url',         '',  'string', 'brand',        'Facebook page link', 1),
('social_instagram_url',        '',  'string', 'brand',        'Instagram link', 1),
('social_youtube_url',          '',  'string', 'brand',        'YouTube link', 1),
-- Integrations (secrets stored encrypted by the API; never public)
('vapid_public_key',            '',  'string', 'integrations', 'Web Push public key (empty = server .env)', 0),
('vapid_private_key',           '',  'string', 'integrations', 'Web Push private key (secret)', 0),
('fcm_service_account',         '',  'json',   'integrations', 'Firebase service account JSON (secret)', 0),
('smtp_host',                   '',  'string', 'integrations', 'SMTP host (P6)', 0),
('smtp_port',                   '587', 'int',  'integrations', 'SMTP port (P6)', 0),
('smtp_user',                   '',  'string', 'integrations', 'SMTP user (P6)', 0),
('smtp_password',               '',  'string', 'integrations', 'SMTP password (secret, P6)', 0),
('smtp_from',                   '',  'string', 'integrations', 'Email from address (P6)', 0),
('turn_url',                    '',  'string', 'integrations', 'TURN relay URL (P6)', 0),
('turn_secret',                 '',  'string', 'integrations', 'TURN shared secret (secret, P6)', 0);
