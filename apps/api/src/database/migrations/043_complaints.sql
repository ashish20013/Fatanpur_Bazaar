-- v2 P8a (A42, C149) — returns / damage. (1) At the door the rider takes items back (order adjusted, A16 rules).
-- (2) After delivery, within a short window, the customer complains with a photo → customer care refunds to the
-- wallet or rejects with a reason. Additive only: two new tables + settings.
CREATE TABLE IF NOT EXISTS order_complaints (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id       BIGINT UNSIGNED NOT NULL,
  customer_id    BIGINT UNSIGNED NOT NULL,
  reason         ENUM('DAMAGED','WRONG_ITEM','MISSING','QUALITY','OTHER') NOT NULL,
  note           VARCHAR(500)    NULL,
  photo_path     VARCHAR(255)    NOT NULL,
  claimed_amount DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
  status         ENUM('OPEN','REFUNDED','REJECTED') NOT NULL DEFAULT 'OPEN',
  refund_amount  DECIMAL(10,2)   NULL,
  resolution_note VARCHAR(255)   NULL,
  resolved_by    BIGINT UNSIGNED NULL,
  resolved_at    DATETIME        NULL,
  is_flagged     TINYINT(1)      NOT NULL DEFAULT 0,
  created_at     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_complaint_order (order_id),
  KEY idx_complaint_status (status, created_at),
  KEY idx_complaint_customer (customer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_complaint_items (
  complaint_id  BIGINT UNSIGNED NOT NULL,
  order_item_id BIGINT UNSIGNED NOT NULL,
  quantity      INT UNSIGNED    NOT NULL,
  amount        DECIMAL(10,2)   NOT NULL,
  PRIMARY KEY (complaint_id, order_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
  ('complaint_window_min', '3', 'int', 'order', 'Minutes after delivery a customer can complain (with a photo)', 1),
  ('complaint_max_per_month', '3', 'int', 'order', 'Complaints a customer can make in 30 days before they are flagged for review', 0),
  ('complaint_policy_hi', 'डिलीवरी के समय सामान खोलकर देख लें — खराब हो तो राइडर को वहीं लौटा दें। बाद में डिलीवरी के 3 मिनट के अंदर फ़ोटो के साथ शिकायत करें। जाँच के बाद पैसा वॉलेट में आता है।', 'string', 'order', 'Returns policy (Hindi)', 1),
  ('complaint_policy_en', 'Open and check the goods at delivery — hand anything damaged back to the rider right there. After that, complain with a photo within 3 minutes of delivery. Once checked, the money comes to your wallet.', 'string', 'order', 'Returns policy (English)', 1);
