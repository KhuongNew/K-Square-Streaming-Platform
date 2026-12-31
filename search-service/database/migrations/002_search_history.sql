USE search_db;

CREATE TABLE IF NOT EXISTS search_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; NULL for anonymous search',
  query_text VARCHAR(200) NOT NULL,
  normalized_query VARCHAR(200) NOT NULL,
  searched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sh_user_time (user_id, searched_at),
  KEY idx_sh_norm_time (normalized_query, searched_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
