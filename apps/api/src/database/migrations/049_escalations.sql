-- v2 P9c (C155, owner 22 Dec) — every escalation is kept as data: what waited (order for a rider, shop packing,
-- worker booking, ride), why, how long it had waited, when and how it was resolved. Admin chart reads this.
-- Additive only.

CREATE TABLE IF NOT EXISTS escalations (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind           ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE') NOT NULL,
  ref_type       VARCHAR(30)  NOT NULL,
  ref_id         BIGINT UNSIGNED NOT NULL,
  ref_label      VARCHAR(60)  NOT NULL,
  cause          VARCHAR(40)  NOT NULL,
  waiting_since  DATETIME     NOT NULL,
  opened_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  wait_sec       INT UNSIGNED NOT NULL DEFAULT 0,
  open_slot      TINYINT      NULL DEFAULT 1,        -- 1 while open, NULL once resolved → one open row per thing
  resolved_at    DATETIME     NULL,
  resolution     VARCHAR(40)  NULL,
  resolved_by    BIGINT UNSIGNED NULL,
  resolve_sec    INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_escalations_open (kind, ref_id, open_slot),
  KEY idx_escalations_day (opened_at, kind),
  KEY idx_escalations_open (open_slot, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
