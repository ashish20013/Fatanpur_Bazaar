-- v2 P6b — in-app voice call (owner 19 Dec): only audio, at most call_max_seconds (120), then the server ends it.
-- Additive: one feature flag (default OFF — switch on after the TURN relay is running). The `calls` table came in 035.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('feature_voice_call_enabled', '0', 'bool', 'feature', 'In-app voice call', 1);
