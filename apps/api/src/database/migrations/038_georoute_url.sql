-- C143 — the shared road-routing service of the VPS answers at http://georoute:8002 (infra/shared/georoute).
-- Fills the URL only where it is still empty; the provider stays as the owner set it (STRAIGHT until he picks VALHALLA).
UPDATE settings SET value = 'http://georoute:8002' WHERE `key` = 'routing_url' AND (value IS NULL OR value = '');
