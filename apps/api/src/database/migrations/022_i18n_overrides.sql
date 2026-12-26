-- v2 P2.4 — text overrides (A32 / C32): the global admin may change the Hindi or English text of any
-- allow-listed UI line (apps/api/src/modules/content/i18n-keys.ts). Plain text only; one row per key + language.
-- "Default par lautana" = delete the row. Every change is in audit_logs (before/after).
--
-- ⚠️ ADDITIVE ONLY: a new table. Nothing existing is altered.
CREATE TABLE IF NOT EXISTS i18n_overrides (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  i18n_key    VARCHAR(120)    NOT NULL,
  lang        ENUM('hi','en') NOT NULL,
  text        VARCHAR(500)    NOT NULL,
  updated_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_i18n_overrides_key_lang (i18n_key, lang),
  KEY idx_i18n_overrides_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
