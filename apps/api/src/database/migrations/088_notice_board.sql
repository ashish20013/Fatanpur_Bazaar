-- C273 (owner 30 Dec) — fertiliser news, government schemes, jobs, lawyers and land for sale. One table: they share the photo, the
-- place, the check by the admin, the reports and the day a post goes by itself. Additive only; every category starts switched off.
CREATE TABLE IF NOT EXISTS board_posts (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind           ENUM('KHAD','SCHEME','JOB','LAWYER','LAND') NOT NULL,
  part           VARCHAR(12) NULL,
  topic          VARCHAR(12) NULL,
  slug           VARCHAR(120) NOT NULL,
  title          VARCHAR(150) NOT NULL,
  body           VARCHAR(2000) NULL,
  village_id     BIGINT UNSIGNED NULL,
  village_text   VARCHAR(120) NULL,
  photo_url      VARCHAR(255) NULL,
  photo_url_sm   VARCHAR(255) NULL,
  -- schemes and jobs
  org            VARCHAR(150) NULL,
  eligibility    VARCHAR(600) NULL,
  papers         VARCHAR(600) NULL,
  link_url       VARCHAR(400) NULL,
  last_date      DATE NULL,
  exam_date      DATE NULL,
  admit_date     DATE NULL,
  admit_url      VARCHAR(400) NULL,
  result_date    DATE NULL,
  result_url     VARCHAR(400) NULL,
  -- land: the point is the phone's own reading, never typed or dragged
  lat            DECIMAL(10,7) NULL,
  lng            DECIMAL(10,7) NULL,
  accuracy_m     SMALLINT UNSIGNED NULL,
  device_fix_id  BIGINT UNSIGNED NULL,
  area           DECIMAL(10,2) NULL,
  area_unit      ENUM('BIGHA','BISWA','ACRE','HECTARE','SQFT') NULL,
  price          DECIMAL(12,2) NULL,
  -- lawyers
  enrol_no       VARCHAR(40) NULL,
  bar_council    VARCHAR(100) NULL,
  court          VARCHAR(150) NULL,
  district       VARCHAR(80) NULL,
  tehsil         VARCHAR(80) NULL,
  qualification  VARCHAR(150) NULL,
  practice       VARCHAR(300) NULL,

  status         ENUM('LIVE','PENDING','REJECTED') NOT NULL DEFAULT 'LIVE',
  reason         VARCHAR(300) NULL,
  reports        SMALLINT UNSIGNED NOT NULL DEFAULT 0,     -- since the admin last looked
  expires_on     DATE NULL,                                -- from this day it is gone
  created_by     BIGINT UNSIGNED NOT NULL,
  reviewed_by    BIGINT UNSIGNED NULL,
  reviewed_at    DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_board_list (kind, status, part, id),
  KEY idx_board_waiting (status, id),
  KEY idx_board_expires (expires_on),
  KEY idx_board_mine (created_by, id),
  KEY idx_board_enrol (enrol_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- one word per person and post: "this is wrong" (kept after the admin has looked, so nobody can say it twice), and "is it still there?"
CREATE TABLE IF NOT EXISTS board_reports (
  post_id     BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id),
  CONSTRAINT fk_board_reports_post FOREIGN KEY (post_id) REFERENCES board_posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS board_votes (
  post_id     BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  still_there TINYINT(1) NOT NULL,
  voted_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id),
  CONSTRAINT fk_board_votes_post FOREIGN KEY (post_id) REFERENCES board_posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- who may write schemes and jobs. It is a right, not a role: he stays a customer.
CREATE TABLE IF NOT EXISTS board_posters (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       BIGINT UNSIGNED NOT NULL,
  kind          ENUM('CSC','OTHER') NOT NULL,
  name          VARCHAR(120) NOT NULL,
  centre_no     VARCHAR(20) NULL,
  village_text  VARCHAR(120) NOT NULL,
  about         VARCHAR(500) NULL,
  status        ENUM('PENDING','APPROVED','REJECTED','STOPPED') NOT NULL DEFAULT 'PENDING',
  reason        VARCHAR(300) NULL,
  reviewed_by   BIGINT UNSIGNED NULL,
  reviewed_at   DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_board_poster_user (user_id),
  KEY idx_board_poster_status (status, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE kyc_documents MODIFY COLUMN kind ENUM('SHOP_PHOTO','GST','FSSAI','BANK_PROOF','PAN','LICENCE','OTHER','AADHAAR','REGISTRATION','DEGREE','DRUG_LICENCE','PHARMACIST','CLINIC_REG','PCPNDT','AERB','FIRE_NOC','BMW','AMBULANCE','CSC_ID','BAR_ID') NOT NULL;
ALTER TABLE conversations
  MODIFY COLUMN kind ENUM('SUPPORT','ORDER_SELLER','ORDER_RIDER','RIDE','CONSULT','DEAL','MED','CARE','MED_RIDER','LAND') NOT NULL,
  ADD COLUMN IF NOT EXISTS land_id BIGINT UNSIGNED NULL;
ALTER TABLE categories MODIFY COLUMN join_role ENUM('SELLER','DELIVERY_BOY','WORKER','DOCTOR','SCHOOL','NONE','CSC') NULL;

INSERT IGNORE INTO permissions (code, label, group_name, is_dangerous) VALUES
  ('board.manage', 'Notice board (fertiliser, schemes, jobs, lawyers, land): check, write, remove', 'content', 0);
INSERT IGNORE INTO role_permissions (role, permission_code) VALUES ('ADMIN', 'board.manage');

INSERT IGNORE INTO settings (`key`, value, type, group_name, label, is_public) VALUES
  ('feature_farm_news_enabled', '0', 'bool', 'feature', 'Fertiliser news (farmers)', 1),
  ('feature_schemes_enabled', '0', 'bool', 'feature', 'Government schemes', 1),
  ('feature_jobs_enabled', '0', 'bool', 'feature', 'Jobs (government / private)', 1),
  ('feature_lawyers_enabled', '0', 'bool', 'feature', 'Lawyers (directory)', 1),
  ('feature_land_enabled', '0', 'bool', 'feature', 'Land for sale', 1),
  ('board_khad_days', '30', 'int', 'content', 'Fertiliser news: a post goes after (days)', 0),
  ('board_land_days', '0', 'int', 'content', 'Land: a post goes after (days, 0 = never)', 0),
  ('board_result_days', '30', 'int', 'content', 'Jobs: a post goes this many days after the result', 0),
  ('board_posts_per_day', '3', 'int', 'content', 'Fertiliser and land: posts per person per day', 0),
  ('board_report_limit', '3', 'int', 'content', 'Reports that hide a post and bring it to the admin', 0),
  ('board_land_accuracy_m', '100', 'int', 'content', 'Land: GPS must be right to within (metres)', 0),
  ('board_link_hosts', 'gov.in,nic.in,ac.in,edu.in,res.in,mygov.in,ibps.in,bank.in,sbi.co.in,licindia.in', 'string', 'content', 'Schemes / jobs: website endings allowed in links', 1),
  ('board_csc_docs_required', 'CSC_ID,AADHAAR', 'string', 'content', 'CSC centre: papers needed before approval', 0),
  ('board_other_docs_required', 'AADHAAR', 'string', 'content', 'Other posters: papers needed before approval', 0),
  ('board_lawyer_docs_required', 'BAR_ID', 'string', 'content', 'Lawyer: papers needed before approval', 0);

INSERT IGNORE INTO categories (parent_id, vertical, item_type, feature_key, join_role, name, name_hi, slug, icon, sort_order, is_active, image_url, image_url_sm) VALUES
  (NULL, 'SERVICE', 'SERVICE', 'farm_news', 'NONE', 'Fertiliser news', 'खाद-गोदाम',     'khad',   'plant-2',     11, 1, '/uploads/categories/seed/cat-khad-600.webp',   '/uploads/categories/seed/cat-khad-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'schemes',   'CSC',  'Govt schemes',    'सरकारी योजना', 'yojana', 'building', 12, 1, '/uploads/categories/seed/cat-yojana-600.webp', '/uploads/categories/seed/cat-yojana-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'jobs',      'CSC',  'Jobs',            'नौकरी',         'naukri', 'user-check',   13, 1, '/uploads/categories/seed/cat-naukri-600.webp', '/uploads/categories/seed/cat-naukri-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'land',      'NONE', 'Land',            'खेत-ज़मीन',      'zameen', 'map-2',       14, 1, '/uploads/categories/seed/cat-zameen-600.webp', '/uploads/categories/seed/cat-zameen-320.webp'),
  (NULL, 'SERVICE', 'SERVICE', 'lawyers',   'NONE', 'Lawyers',         'वकील',          'vakil',  'article',       15, 1, '/uploads/categories/seed/cat-vakil-600.webp',  '/uploads/categories/seed/cat-vakil-320.webp');
