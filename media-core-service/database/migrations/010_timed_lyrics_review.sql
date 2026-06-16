USE media_core_db;

CREATE TABLE IF NOT EXISTS lyrics_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_item_id BIGINT UNSIGNED NOT NULL,
  language VARCHAR(16) NOT NULL DEFAULT 'und',
  version_number INT UNSIGNED NOT NULL,
  status ENUM('DRAFT', 'APPROVED', 'PUBLISHED', 'REJECTED', 'UNPUBLISHED') NOT NULL DEFAULT 'DRAFT',
  source_type ENUM('AI', 'MANUAL', 'IMPORT') NOT NULL DEFAULT 'MANUAL',
  source_ai_job_id BIGINT UNSIGNED NULL,
  source_lyrics_track_id BIGINT UNSIGNED NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  approved_by BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  published_by BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  approved_at DATETIME NULL,
  published_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lyrics_versions_media_language_version (media_item_id, language, version_number),
  KEY idx_lyrics_versions_media_language_status (media_item_id, language, status),
  KEY idx_lyrics_versions_source_ai_job (source_ai_job_id),
  KEY idx_lyrics_versions_source_track (source_lyrics_track_id),
  CONSTRAINT fk_lyrics_versions_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_lyrics_versions_ai_job
    FOREIGN KEY (source_ai_job_id) REFERENCES ai_processing_jobs (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_lyrics_versions_track
    FOREIGN KEY (source_lyrics_track_id) REFERENCES lyrics_tracks (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lyrics_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lyrics_version_id BIGINT UNSIGNED NOT NULL,
  line_index INT UNSIGNED NOT NULL,
  start_ms INT UNSIGNED NOT NULL,
  end_ms INT UNSIGNED NOT NULL,
  text VARCHAR(2000) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lyrics_lines_version_index (lyrics_version_id, line_index),
  KEY idx_lyrics_lines_version_start (lyrics_version_id, start_ms),
  CONSTRAINT fk_lyrics_lines_version
    FOREIGN KEY (lyrics_version_id) REFERENCES lyrics_versions (id)
    ON DELETE CASCADE,
  CONSTRAINT chk_lyrics_lines_time_order CHECK (end_ms > start_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
