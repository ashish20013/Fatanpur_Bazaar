-- v2 P7a — a shop (seller with a login) packs its part of an order before the rider pool sees it (A41, A55, MASTER §8).
-- One row per (order, seller). NEW → ACCEPTED ("पैक करना शुरू") → READY ("पिकअप के लिए तैयार"); CANCELLED with the order.
-- Additive only.
CREATE TABLE IF NOT EXISTS order_seller_tasks (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id      BIGINT UNSIGNED NOT NULL,
  seller_id     BIGINT UNSIGNED NOT NULL,
  status        ENUM('NEW','ACCEPTED','READY','CANCELLED') NOT NULL DEFAULT 'NEW',
  item_count    INT UNSIGNED NOT NULL DEFAULT 0,
  gross         DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at   DATETIME NULL,
  ready_at      DATETIME NULL,
  escalated_at  DATETIME NULL,
  cancelled_at  DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_task_order_seller (order_id, seller_id),
  KEY idx_task_seller (seller_id, status, created_at),
  KEY idx_task_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('seller_accept_minutes', '20', 'int', 'orders', 'Shop must start packing within (min) — then customer care is alerted', 0);
