-- v2 P8b (A43, C150) — Refer & earn, traceable end to end: link opened → account made → first order → delivered →
-- reward paid (or flagged / rejected). Additive only: one new table + new NULL-able columns on referrals.
CREATE TABLE IF NOT EXISTS referral_events (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(12)     NOT NULL,
  referrer_id BIGINT UNSIGNED NULL,
  referred_id BIGINT UNSIGNED NULL,
  event       ENUM('LINK_OPEN','SIGNUP','FIRST_ORDER','DELIVERED','REWARDED','FLAGGED','REJECTED') NOT NULL,
  order_id    BIGINT UNSIGNED NULL,
  source      VARCHAR(12)     NULL COMMENT 'WEB | APP | CODE',
  ip_hash     CHAR(64)        NULL COMMENT 'sha256(ip + APP_SECRET) — never the address itself',
  ua_hash     CHAR(64)        NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_refev_referrer (referrer_id, event, created_at),
  KEY idx_refev_event (event, created_at),
  KEY idx_refev_open (code, ip_hash, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE referrals
  ADD COLUMN IF NOT EXISTS source         VARCHAR(12)  NULL AFTER signup_ip,
  ADD COLUMN IF NOT EXISTS first_order_id BIGINT UNSIGNED NULL AFTER source,
  ADD COLUMN IF NOT EXISTS first_order_at DATETIME     NULL AFTER first_order_id,
  ADD COLUMN IF NOT EXISTS delivered_at   DATETIME     NULL AFTER first_order_at,
  ADD COLUMN IF NOT EXISTS flag_reason    VARCHAR(120) NULL AFTER is_flagged,
  ADD COLUMN IF NOT EXISTS rejected_at    DATETIME     NULL AFTER flag_reason,
  ADD COLUMN IF NOT EXISTS rejected_by    BIGINT UNSIGNED NULL AFTER rejected_at;
