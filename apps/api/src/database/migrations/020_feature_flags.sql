-- v2 P2.2 — feature flags. One settings row per feature in packages/shared-types/src/features.ts,
-- same default. is_public = 1: the website hides links/pages without a login. Only the GLOBAL admin
-- may change feature_* and vertical_* rows (SettingsService.update enforces it).
--
-- ⚠️ ADDITIVE ONLY. INSERT IGNORE: an existing row (and the owner's choice in it) is never touched.
-- blog and referral are ON by default because they are live today — adding the switch changes nothing.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('feature_blog_enabled',     '1', 'bool', 'feature', 'Blog', 1),
  ('feature_referral_enabled', '1', 'bool', 'feature', 'Refer & earn', 1);
