-- v2 P5b — rider maps: road routing provider (MASTER §11.8, C118). Default STRAIGHT = nothing changes until the
-- owner approves the shared geo service and the Global Admin switches it on.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('routing_provider', 'STRAIGHT', 'string', 'integrations', 'Road routing provider (STRAIGHT / VALHALLA)', 0),
('routing_url', '', 'string', 'integrations', 'Routing service internal URL', 0),
('routing_timeout_ms', '2000', 'int', 'integrations', 'Routing timeout (ms)', 0),
('routing_cache_sec', '600', 'int', 'integrations', 'Routing cache (seconds)', 0);
