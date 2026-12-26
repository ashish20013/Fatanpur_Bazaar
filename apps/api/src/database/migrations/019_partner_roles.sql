-- v2 P2.1 — two new roles (SELLER, WORKER) and the ONLY way into them: a partner application
-- that an admin approves.
--
-- ⚠️ ADDITIVE ONLY (v2 §0.4). ENUMs gain values at the END, nothing is renamed or dropped, every
-- existing row keeps its value, and the old code keeps working against this schema (it simply
-- never writes the new values). Rollback of the app image needs no rollback of this file.

-- ── Roles ─────────────────────────────────────────────────────────────────────
-- The DEFAULT stays 'CUSTOMER': public registration still never names a role (4-layer rule, A3).
ALTER TABLE users
  MODIFY role ENUM('CUSTOMER','ADMIN','SUPERVISOR','DELIVERY_BOY','SELLER','WORKER') NOT NULL DEFAULT 'CUSTOMER';

ALTER TABLE role_permissions
  MODIFY role ENUM('CUSTOMER','ADMIN','SUPERVISOR','DELIVERY_BOY','SELLER','WORKER') NOT NULL;

-- ── Permission to decide applications ─────────────────────────────────────────
-- ADMIN is seeded with every code (the global admin bypasses anyway; a scoped admin gets it only
-- when the owner ticks it). Nobody else holds it by default.
INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('partners.review', 'Approve seller / worker / rider applications', 'staff', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'partners.review');

-- ── Applications ──────────────────────────────────────────────────────────────
-- A signed-in CUSTOMER asks to become a seller / worker / rider. The row says what he ASKED for;
-- users.role changes only when an admin approves it (PartnersService.approve), in the same
-- transaction as the audit entry. "At most one PENDING per user" is enforced in that service under
-- a row lock — MariaDB has no partial unique index.
CREATE TABLE IF NOT EXISTS partner_applications (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        BIGINT UNSIGNED NOT NULL,
  requested_role ENUM('SELLER','WORKER','DELIVERY_BOY') NOT NULL,
  status         ENUM('PENDING','APPROVED','REJECTED','WITHDRAWN') NOT NULL DEFAULT 'PENDING',
  full_name      VARCHAR(100) NOT NULL,
  -- Shop name (seller) / skill (worker) / vehicle (rider) — free text, shown to the reviewer.
  business_name  VARCHAR(120) NULL,
  village_text   VARCHAR(120) NOT NULL,
  about          VARCHAR(1000) NULL,
  -- KYC documents arrive in P7 (private storage, signed URLs); nothing sensitive is stored here.
  review_note    VARCHAR(255) NULL,
  reviewed_by    BIGINT UNSIGNED NULL,
  reviewed_at    DATETIME NULL,
  ip_address     VARCHAR(45) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pa_user (user_id, status),
  KEY idx_pa_status (status, created_at),
  CONSTRAINT fk_pa_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_pa_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── Switch ────────────────────────────────────────────────────────────────────
-- OFF until the owner turns it on (Admin → Settings → feature). While OFF the apply endpoints
-- answer 404 and nothing links to the form — the feature does not exist for the public.
INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('feature_partner_apply_enabled', '0', 'bool', 'feature', 'Seller / worker / rider applications (public form)', 1);
