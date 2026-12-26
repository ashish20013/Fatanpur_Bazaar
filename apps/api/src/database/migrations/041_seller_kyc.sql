-- v2 P7c (A41, C147) — a shop's KYC on its application, its pickup pin and bank (encrypted), copied onto the shop when
-- approved. Additive only: new NULL-able columns + one setting. Aadhaar: last 4 digits only, never the number.

ALTER TABLE partner_applications
  ADD COLUMN IF NOT EXISTS shop_address   VARCHAR(300) NULL AFTER village_text,
  ADD COLUMN IF NOT EXISTS gstin          VARCHAR(15)  NULL AFTER shop_address,
  ADD COLUMN IF NOT EXISTS fssai          VARCHAR(14)  NULL AFTER gstin,
  ADD COLUMN IF NOT EXISTS aadhaar_last4  CHAR(4)      NULL AFTER fssai,
  ADD COLUMN IF NOT EXISTS pin_lat        DECIMAL(10,7) NULL AFTER aadhaar_last4,
  ADD COLUMN IF NOT EXISTS pin_lng        DECIMAL(10,7) NULL AFTER pin_lat,
  ADD COLUMN IF NOT EXISTS pin_source     VARCHAR(16)  NULL AFTER pin_lng,
  ADD COLUMN IF NOT EXISTS pin_accuracy_m SMALLINT UNSIGNED NULL AFTER pin_source,
  ADD COLUMN IF NOT EXISTS bank_enc       VARCHAR(512) NULL AFTER pin_accuracy_m,
  ADD COLUMN IF NOT EXISTS bank_last4     CHAR(4)      NULL AFTER bank_enc,
  ADD COLUMN IF NOT EXISTS bank_ifsc      VARCHAR(11)  NULL AFTER bank_last4,
  ADD COLUMN IF NOT EXISTS seller_id      BIGINT UNSIGNED NULL AFTER bank_ifsc;

ALTER TABLE sellers
  ADD COLUMN IF NOT EXISTS pin_source       VARCHAR(16)  NULL AFTER lng,
  ADD COLUMN IF NOT EXISTS pin_accuracy_m   SMALLINT UNSIGNED NULL AFTER pin_source,
  ADD COLUMN IF NOT EXISTS pin_confirmed_at DATETIME     NULL AFTER pin_accuracy_m,
  ADD COLUMN IF NOT EXISTS pin_confirmed_by BIGINT UNSIGNED NULL AFTER pin_confirmed_at,
  ADD COLUMN IF NOT EXISTS gstin            VARCHAR(15)  NULL AFTER pin_confirmed_by,
  ADD COLUMN IF NOT EXISTS fssai            VARCHAR(14)  NULL AFTER gstin,
  ADD COLUMN IF NOT EXISTS aadhaar_last4    CHAR(4)      NULL AFTER fssai,
  ADD COLUMN IF NOT EXISTS bank_enc         VARCHAR(512) NULL AFTER aadhaar_last4,
  ADD COLUMN IF NOT EXISTS bank_last4       CHAR(4)      NULL AFTER bank_enc,
  ADD COLUMN IF NOT EXISTS bank_ifsc        VARCHAR(11)  NULL AFTER bank_last4;
-- (commission for a new shop: the existing setting `seller_commission_pct`)
