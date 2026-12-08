-- v2 P2.3 — full activity log. One row per write request (POST/PUT/PATCH/DELETE) by ANYONE:
-- customer, seller, worker, rider, supervisor, admin, and anonymous login attempts.
--
-- Why a separate table and not audit_logs: audit_logs is the business record (who changed a
-- price, who verified a payment, with before/after) and is NEVER deleted. This table is the
-- "what did everyone do, when, from where" trail — far more rows, so it has a retention window
-- (settings.activity_log_retention_days, cleanup cron). Only the GLOBAL admin can read it.
--
-- Bodies are stored scrubbed (OTP, tokens, passwords, bank/ID numbers dropped; phones masked)
-- and capped at 2 KB. Auth bodies are never stored.
--
-- ⚠️ ADDITIVE ONLY. New table + one INSERT IGNORE setting + one index on audit_logs.
CREATE TABLE IF NOT EXISTS activity_logs (
  id          BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  actor_id    BIGINT UNSIGNED   NULL,
  actor_role  VARCHAR(20)       NULL,
  method      VARCHAR(7)        NOT NULL,
  route       VARCHAR(160)      NOT NULL,   -- route pattern: /v1/admin/orders/:no/assign
  path        VARCHAR(255)      NOT NULL,   -- actual path, no query string
  status      SMALLINT UNSIGNED NOT NULL,
  duration_ms INT UNSIGNED      NULL,
  platform    VARCHAR(20)       NULL,       -- web | android | other
  ip_address  VARCHAR(45)       NULL,
  user_agent  VARCHAR(255)      NULL,
  body_json   JSON              NULL,
  created_at  DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_activity_created (created_at),
  KEY idx_activity_actor (actor_id, created_at),
  KEY idx_activity_route (route, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('activity_log_retention_days', '180', 'int', 'security', 'Activity log kitne din rakhein (30–730)', 0);

-- Date-range search on the business audit log. MariaDB/MySQL add this online; the table is small.
-- A re-run hits "Duplicate key name" (1061), which the migration runner treats as already applied.
ALTER TABLE audit_logs ADD KEY idx_audit_created (created_at);
