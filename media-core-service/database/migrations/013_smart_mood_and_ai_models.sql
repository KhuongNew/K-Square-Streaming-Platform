USE media_core_db;

-- 1. Extend media_items with AI mood classification, confidence, version & normalized [0, 1] audio features
ALTER TABLE media_items
  ADD COLUMN mood_label ENUM('ENERGETIC', 'HAPPY_CHILL', 'SAD_BALLAD', 'FOCUS_ACOUSTIC') NULL AFTER media_type,
  ADD COLUMN mood_confidence DECIMAL(5,4) NULL AFTER mood_label,
  ADD COLUMN mood_model_version VARCHAR(64) NULL AFTER mood_confidence,
  ADD COLUMN audio_features_json JSON NULL AFTER mood_model_version,
  ADD COLUMN mood_analyzed_at DATETIME NULL AFTER audio_features_json,
  ADD INDEX idx_media_items_mood_label (mood_label, status, visibility);

-- 2. Recommendation feedback telemetry (Context -> Action -> Outcome) with anti-poisoning flags
CREATE TABLE IF NOT EXISTS recommendation_feedback (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  media_item_id BIGINT UNSIGNED NOT NULL,
  mood_context ENUM('ENERGETIC', 'HAPPY_CHILL', 'SAD_BALLAD', 'FOCUS_ACOUSTIC') NULL,
  prompt_text VARCHAR(255) NULL,
  strategy_used VARCHAR(64) NOT NULL DEFAULT 'AI_PROACTIVE_KNN',
  feedback_type ENUM('LIKE', 'DISLIKE') NOT NULL,
  is_poison_suspect TINYINT(1) NOT NULL DEFAULT 0,
  poison_reason VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rec_feedback_user_media_time (user_id, media_item_id, created_at),
  KEY idx_rec_feedback_user_time (user_id, created_at),
  KEY idx_rec_feedback_segment (mood_context, feedback_type, is_poison_suspect),
  CONSTRAINT fk_rec_feedback_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Protected .sav ML model artifacts stored as LONGBLOB with SHA-256 integrity & hot activation
CREATE TABLE IF NOT EXISTS ai_model_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  version VARCHAR(64) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  algorithm_name VARCHAR(64) NOT NULL,
  sklearn_version VARCHAR(32) NOT NULL DEFAULT '1.5.2',
  accuracy DECIMAL(5,4) NOT NULL,
  f1_macro DECIMAL(5,4) NULL,
  feature_schema_json JSON NOT NULL,
  confusion_matrix_json JSON NULL,
  model_sha256 CHAR(64) NOT NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL,
  model_blob LONGBLOB NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_by BIGINT UNSIGNED NULL COMMENT 'Logical auth-service admin ID; no cross-database foreign key',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_models_version (version),
  KEY idx_ai_models_active (is_active, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
