-- v2 P14g (owner 26 Dec, point 8; C194, C203-C208) - medical stores. The platform sells no medicine: a verified store lists its own,
-- or takes a prescription a customer uploaded (first store to say yes gets it), and delivers it with batch, expiry and its bill.
-- Kept apart from the shop's own orders on purpose. Additive only.

-- what a store gives at the door, on top of the ordinary shop papers
ALTER TABLE partner_applications
  ADD COLUMN IF NOT EXISTS med_licence_no   VARCHAR(60)  NULL,
  ADD COLUMN IF NOT EXISTS med_licence_till DATE         NULL,
  ADD COLUMN IF NOT EXISTS med_pharmacist   VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS med_pharmacist_reg VARCHAR(40) NULL;
ALTER TABLE kyc_documents MODIFY kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR','REGISTRATION','DEGREE','DRUG_LICENCE','PHARMACIST') NOT NULL;

CREATE TABLE IF NOT EXISTS med_stores (
  seller_id       BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  licence_no      VARCHAR(60)   NOT NULL,
  licence_till    DATE          NOT NULL,          -- the day after this the store is not shown and gets no order
  pharmacist      VARCHAR(100)  NOT NULL,
  pharmacist_reg  VARCHAR(40)   NOT NULL,
  is_open         TINYINT(1)    NOT NULL DEFAULT 1,
  delivery_fee    DECIMAL(8,2)  NOT NULL DEFAULT 20.00,
  delivery_min    SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  blocked_reason  VARCHAR(255)  NULL,              -- the admin stopped it
  licence_alert   DATE          NULL,
  verified_by     BIGINT UNSIGNED NULL,
  verified_at     DATETIME      NULL,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_items (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  seller_id     BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(120)  NOT NULL,
  salt          VARCHAR(200)  NOT NULL,
  company       VARCHAR(100)  NOT NULL,
  form          ENUM('TABLET','SYRUP','CREAM','DROPS','INJECTION','POWDER','ITEM') NOT NULL DEFAULT 'TABLET',
  pack          VARCHAR(60)   NOT NULL,
  price         DECIMAL(10,2) NOT NULL,
  stock_qty     INT UNSIGNED  NOT NULL DEFAULT 0,
  rx_required   TINYINT(1)    NOT NULL DEFAULT 1,
  expiry        DATE          NOT NULL,            -- last day of the printed month, of the pack that expires first
  -- a medicine sold without a prescription is looked at by the admin once; the rest is live at once
  status        ENUM('LIVE','PENDING','REJECTED','REMOVED') NOT NULL DEFAULT 'LIVE',
  reason        VARCHAR(255)  NULL,
  is_on         TINYINT(1)    NOT NULL DEFAULT 1,
  consent_at    DATETIME      NOT NULL,            -- "genuine, in date, bought on a bill, not above MRP" ticked by the store
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_med_item_seller (seller_id, status),
  KEY idx_med_item_status (status, updated_at),
  KEY idx_med_item_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_number_seq (
  day DATE NOT NULL PRIMARY KEY,
  n   INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_orders (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  med_number       VARCHAR(20)   NOT NULL,
  kind             ENUM('LIST','PARCHI') NOT NULL,
  customer_id      BIGINT UNSIGNED NOT NULL,
  seller_id        BIGINT UNSIGNED NULL,
  -- LIST:   UNPAID -> PLACED -> ACCEPTED -> OUT -> DELIVERED
  -- PARCHI: OPEN -> TAKEN -> UNPAID (bill sent) -> ACCEPTED -> OUT -> DELIVERED
  status           ENUM('OPEN','TAKEN','UNPAID','PLACED','ACCEPTED','OUT','DELIVERED','CANCELLED') NOT NULL,
  rx_id            BIGINT UNSIGNED NULL,
  note             VARCHAR(300)  NULL,
  passed_by        VARCHAR(500)  NOT NULL DEFAULT ',',   -- stores that said no to this prescription: ",3,9,"
  ship_name        VARCHAR(100)  NOT NULL,
  ship_village     VARCHAR(120)  NULL,
  ship_line1       VARCHAR(255)  NOT NULL,
  ship_landmark    VARCHAR(255)  NULL,
  ship_lat         DECIMAL(10,7) NULL,
  ship_lng         DECIMAL(10,7) NULL,
  items_total      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  delivery_fee     DECIMAL(8,2)  NOT NULL DEFAULT 0.00,
  total            DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  commission_pct   DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  pay_method       ENUM('WALLET','ONLINE') NULL,
  amount_paid      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  refunded_amount  DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  gateway_payment_id VARCHAR(64) NULL,
  delivery_otp     CHAR(4)       NOT NULL,
  stage_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- when it came to this step; every clock runs from here
  rung_at          DATETIME      NULL,
  alert_at         DATETIME      NULL,
  paid_at          DATETIME      NULL,
  accepted_at      DATETIME      NULL,
  out_at           DATETIME      NULL,
  delivered_at     DATETIME      NULL,
  cancelled_at     DATETIME      NULL,
  cancelled_by_role VARCHAR(20)  NULL,
  cancel_reason    VARCHAR(255)  NULL,
  created_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_med_number (med_number),
  KEY idx_med_customer (customer_id, id),
  KEY idx_med_seller (seller_id, status),
  KEY idx_med_clock (status, stage_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_order_items (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id     BIGINT UNSIGNED NOT NULL,
  item_id      BIGINT UNSIGNED NULL,
  name         VARCHAR(120)  NOT NULL,
  company      VARCHAR(100)  NULL,
  pack         VARCHAR(60)   NOT NULL,
  rx_required  TINYINT(1)    NOT NULL DEFAULT 0,
  quantity     SMALLINT UNSIGNED NOT NULL,
  price        DECIMAL(10,2) NOT NULL,
  line_total   DECIMAL(10,2) NOT NULL,
  batch_no     VARCHAR(40)   NULL,                 -- both read off the pack by the store as it leaves
  expiry       DATE          NULL,
  PRIMARY KEY (id),
  KEY idx_med_order_items (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_returns (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id      BIGINT UNSIGNED NOT NULL,
  customer_id   BIGINT UNSIGNED NOT NULL,
  kind          ENUM('RETURN','REPLACE') NOT NULL,
  reason        ENUM('WRONG','DAMAGED','EXPIRED','NOT_NEEDED') NOT NULL,
  note          VARCHAR(300)  NULL,
  goods_amount  DECIMAL(10,2) NOT NULL,
  fee           DECIMAL(8,2)  NOT NULL DEFAULT 0.00,  -- delivery charge from the second return on (C207)
  status        ENUM('ASKED','ACCEPTED','DONE','REFUSED') NOT NULL DEFAULT 'ASKED',
  decided_role  VARCHAR(20)   NULL,
  decide_note   VARCHAR(255)  NULL,
  decided_at    DATETIME      NULL,
  done_at       DATETIME      NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_med_return_order (order_id),
  KEY idx_med_return_customer (customer_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS med_return_items (
  return_id     BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  quantity      SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (return_id, order_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- a prescription for medical stores is read by the store's pharmacist, not by the office queue
ALTER TABLE prescriptions ADD COLUMN IF NOT EXISTS for_stores TINYINT(1) NOT NULL DEFAULT 0;
-- a line of the shop's money that is not one of the shop orders: MD-… sale, MR-… return
ALTER TABLE seller_ledger ADD COLUMN IF NOT EXISTS ref VARCHAR(24) NULL;
ALTER TABLE seller_ledger ADD UNIQUE KEY IF NOT EXISTS uq_seller_ledger_ref (ref);
ALTER TABLE conversations MODIFY kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT','DEAL','MED') NOT NULL;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS med_order_id BIGINT UNSIGNED NULL;
ALTER TABLE escalations MODIFY kind ENUM('ORDER_RIDER','SELLER_PACK','WORKER_ACCEPT','RIDE','BULK_CONTACT','WORK_REPLY','MED_STORE') NOT NULL;

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_medstore_enabled', '0', 'bool', 'feature', 'Medical stores', 1),
  ('med_docs_required', 'DRUG_LICENCE,PHARMACIST,SHOP_PHOTO,PAN,AADHAAR', 'string', 'order', 'Papers a medical store needs before approval', 0),
  ('med_commission_pct', '0', 'decimal', 'order', 'Commission on medicines (%)', 0),
  ('med_accept_minutes', '10', 'int', 'order', 'Medical store has not answered: tell the admin after this many minutes', 0),
  ('med_quote_minutes', '20', 'int', 'order', 'Store took a prescription but sent no bill: give it to the others after (minutes)', 0),
  ('med_pay_minutes', '120', 'int', 'order', 'Customer has this long to pay a prescription bill (minutes)', 1),
  ('med_return_hours', '24', 'int', 'order', 'Medicines can be returned or replaced within (hours) of delivery', 1),
  ('med_min_expiry_days', '30', 'int', 'order', 'A medicine must have at least this many days left when it leaves the store', 1),
  ('med_max_delivery_fee', '100', 'int', 'order', 'Highest delivery charge a medical store may set', 0),
  ('med_blocked_words', 'codeine,tramadol,alprazolam,diazepam,clonazepam,lorazepam,nitrazepam,zolpidem,morphine,fentanyl,buprenorphine,pentazocine,ketamine,methadone,pethidine,mifepristone,misoprostol,sildenafil,tadalafil,oxytocin,pregabalin,गर्भपात,नशा', 'string', 'order', 'Medicines that may not be listed or billed here (name or salt, comma separated)', 0);

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('medstore.manage', 'Medical stores: check stores, medicines, orders and returns', 'pharmacy', 1);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'medstore.manage');

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'medstore', 'SELLER', 'Medical store', 'मेडिकल स्टोर', 'medical-store', 'stethoscope', 4, 1, '/uploads/categories/seed/cat-medical-store-600.webp', '/uploads/categories/seed/cat-medical-store-320.webp');
