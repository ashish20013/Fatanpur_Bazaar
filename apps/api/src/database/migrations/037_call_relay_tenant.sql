-- v2 P6b — shared call relay (C139): this site's tenant name on the relay. Each project AND environment has its
-- own tenant + secret, so staging can never use production's (fill both in Global Admin → Integrations).
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('turn_tenant', 'fb', 'string', 'integrations', 'Call relay tenant name', 0);
