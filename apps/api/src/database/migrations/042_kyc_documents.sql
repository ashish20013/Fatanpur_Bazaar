-- v2 P7c-2 (A41, C148) — a partner's KYC papers (shop photo, GST / FSSAI certificate, bank proof, PAN, licence):
-- private files (never public URLs), re-encoded, read only through a short signed link re-checked against the DB,
-- every view audited. Additive: one new table. ⚠️ KYC is a legal record — rows are never hard-deleted.
CREATE TABLE IF NOT EXISTS kyc_documents (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        BIGINT UNSIGNED NOT NULL,
  application_id BIGINT UNSIGNED NULL,
  seller_id      BIGINT UNSIGNED NULL,
  kind           ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER') NOT NULL,
  file_path      VARCHAR(255)    NOT NULL,
  file_mime      VARCHAR(40)     NOT NULL,
  file_size      INT UNSIGNED    NOT NULL,
  status         ENUM('PENDING','ACCEPTED','REJECTED') NOT NULL DEFAULT 'PENDING',
  review_note    VARCHAR(255)    NULL,
  reviewed_by    BIGINT UNSIGNED NULL,
  reviewed_at    DATETIME        NULL,
  created_at     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_kyc_user (user_id, created_at),
  KEY idx_kyc_app (application_id),
  KEY idx_kyc_seller (seller_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
