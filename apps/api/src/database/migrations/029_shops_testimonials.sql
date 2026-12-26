-- v2 P3d — shop pages + dukan patti (MASTER §6) and footer testimonials (§5.2 brand). Additive only.
CREATE TABLE IF NOT EXISTS testimonials (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(80) NOT NULL,                 -- as the customer agreed to be shown (first name)
  village     VARCHAR(80) NULL,
  text_hi     VARCHAR(400) NOT NULL,
  text_en     VARCHAR(400) NULL,
  rating      TINYINT UNSIGNED NULL,                -- 1..5, optional
  is_active   TINYINT(1) NOT NULL DEFAULT 1,        -- "remove" = off (archive), never a hard delete from the panel
  sort_order  INT NOT NULL DEFAULT 0,
  created_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_testimonials_active (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (`key`, `value`, `type`, `group_name`, `label`, is_public) VALUES
('shop_strip_enabled', '1', 'bool', 'catalog', 'Show the moving shop strip above the footer', 1),
('testimonials_enabled', '1', 'bool', 'brand', 'Show customer testimonials above the footer', 1);
