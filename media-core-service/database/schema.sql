CREATE DATABASE IF NOT EXISTS media_core_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE media_core_db;

CREATE TABLE IF NOT EXISTS artists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  biography VARCHAR(2000) NULL,
  image_url VARCHAR(2048) NULL,
  avatar_object_key VARCHAR(1024) NULL COMMENT 'Provider-owned object key for uploaded artist avatar',
  avatar_mime_type VARCHAR(100) NULL,
  avatar_size_bytes BIGINT UNSIGNED NULL,
  cover_url VARCHAR(2048) NULL,
  cover_object_key VARCHAR(1024) NULL COMMENT 'Provider-owned object key for uploaded artist cover',
  cover_mime_type VARCHAR(100) NULL,
  cover_size_bytes BIGINT UNSIGNED NULL,
  status ENUM('DRAFT', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_artists_slug (slug),
  KEY idx_artists_avatar_object (avatar_object_key(191)),
  KEY idx_artists_cover_object (cover_object_key(191)),
  KEY idx_artists_status_name (status, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS albums (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  primary_artist_id BIGINT UNSIGNED NULL,
  description VARCHAR(2000) NULL,
  cover_url VARCHAR(2048) NULL,
  cover_object_key VARCHAR(1024) NULL COMMENT 'Provider-owned object key for uploaded album cover',
  cover_mime_type VARCHAR(100) NULL,
  cover_size_bytes BIGINT UNSIGNED NULL,
  release_date DATE NULL,
  album_type ENUM('SINGLE', 'EP', 'ALBUM', 'COMPILATION') NOT NULL DEFAULT 'ALBUM',
  status ENUM('DRAFT', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_albums_slug (slug),
  KEY idx_albums_title (title),
  KEY idx_albums_cover_object (cover_object_key(191)),
  KEY idx_albums_primary_artist (primary_artist_id),
  KEY idx_albums_status_release (status, release_date),
  CONSTRAINT fk_albums_primary_artist
    FOREIGN KEY (primary_artist_id) REFERENCES artists (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS genres (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_genres_name (name),
  UNIQUE KEY uq_genres_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(255) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  description TEXT NULL,
  media_type ENUM('AUDIO', 'VIDEO', 'PODCAST') NOT NULL,
  mood_label ENUM('ENERGETIC', 'HAPPY_CHILL', 'SAD_BALLAD', 'FOCUS_ACOUSTIC') NULL,
  mood_confidence DECIMAL(5,4) NULL,
  mood_model_version VARCHAR(64) NULL,
  audio_features_json JSON NULL,
  mood_analyzed_at DATETIME NULL,
  album_id BIGINT UNSIGNED NULL,
  cover_url VARCHAR(2048) NULL,
  duration_seconds DECIMAL(12,3) NULL,
  release_date DATE NULL,
  visibility ENUM('PUBLIC', 'PRIVATE', 'UNLISTED') NOT NULL DEFAULT 'PUBLIC',
  status ENUM('DRAFT', 'PROCESSING', 'ACTIVE', 'DISABLED', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
  access_tier ENUM('FREE', 'PREMIUM') NOT NULL DEFAULT 'FREE',
  created_by_user_id BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  play_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  last_played_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_media_items_slug (slug),
  KEY idx_media_items_public_list (status, visibility, media_type, created_at),
  KEY idx_media_items_mood_label (mood_label, status, visibility),
  KEY idx_media_items_title (title),
  KEY idx_media_items_album (album_id),
  KEY idx_media_items_creator (created_by_user_id),
  CONSTRAINT fk_media_items_album
    FOREIGN KEY (album_id) REFERENCES albums (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_item_id BIGINT UNSIGNED NOT NULL,
  file_type ENUM('AUDIO', 'COVER_IMAGE', 'VIDEO') NOT NULL DEFAULT 'AUDIO',
  quality ENUM('LOW_96', 'NORMAL_128', 'HIGH_320', 'ORIGINAL') NULL,
  bitrate INT UNSIGNED NULL,
  codec VARCHAR(50) NULL,
  mime_type VARCHAR(100) NOT NULL,
  storage_type ENUM('LOCAL', 'OBJECT_STORAGE', 'EXTERNAL') NOT NULL DEFAULT 'LOCAL',
  storage_driver VARCHAR(32) NULL
    COMMENT 'local, minio, or a future S3-compatible provider identifier',
  object_key VARCHAR(1024) NULL
    COMMENT 'Provider-owned relative path or object key; never an absolute Windows path',
  storage_path VARCHAR(1024) NULL COMMENT 'Path relative to the owning storage root',
  storage_url VARCHAR(2048) NOT NULL,
  file_size BIGINT UNSIGNED NULL,
  duration_seconds DECIMAL(12,3) NULL,
  checksum VARCHAR(128) NULL,
  original_name VARCHAR(255) NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('ACTIVE', 'DELETED', 'MISSING') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_media_files_variant (media_item_id, file_type, quality),
  KEY idx_media_files_default (media_item_id, is_default),
  KEY idx_media_files_status (media_item_id, status, created_at),
  KEY idx_media_files_storage (storage_driver, object_key(191)),
  CONSTRAINT fk_media_files_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_artists (
  media_item_id BIGINT UNSIGNED NOT NULL,
  artist_id BIGINT UNSIGNED NOT NULL,
  credit_role ENUM('PRIMARY', 'FEATURED', 'COMPOSER') NOT NULL DEFAULT 'PRIMARY',
  display_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (media_item_id, artist_id, credit_role),
  KEY idx_media_artists_artist (artist_id),
  KEY idx_media_artists_artist_position (artist_id, display_order),
  CONSTRAINT fk_media_artists_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_media_artists_artist
    FOREIGN KEY (artist_id) REFERENCES artists (id)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS album_artists (
  album_id BIGINT UNSIGNED NOT NULL,
  artist_id BIGINT UNSIGNED NOT NULL,
  role ENUM('PRIMARY', 'FEATURED', 'COMPOSER') NOT NULL DEFAULT 'PRIMARY',
  position SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (album_id, artist_id, role),
  KEY idx_album_artists_artist_position (artist_id, position),
  CONSTRAINT fk_album_artists_album FOREIGN KEY (album_id) REFERENCES albums (id) ON DELETE CASCADE,
  CONSTRAINT fk_album_artists_artist FOREIGN KEY (artist_id) REFERENCES artists (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS album_tracks (
  album_id BIGINT UNSIGNED NOT NULL,
  media_item_id BIGINT UNSIGNED NOT NULL,
  disc_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  track_number SMALLINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (album_id, media_item_id),
  UNIQUE KEY uq_album_tracks_position (album_id, disc_number, track_number),
  KEY idx_album_tracks_order (album_id, disc_number, track_number),
  CONSTRAINT fk_album_tracks_album FOREIGN KEY (album_id) REFERENCES albums (id) ON DELETE CASCADE,
  CONSTRAINT fk_album_tracks_media FOREIGN KEY (media_item_id) REFERENCES media_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_genres (
  media_item_id BIGINT UNSIGNED NOT NULL,
  genre_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (media_item_id, genre_id),
  KEY idx_media_genres_genre (genre_id),
  CONSTRAINT fk_media_genres_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_media_genres_genre
    FOREIGN KEY (genre_id) REFERENCES genres (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS playlists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NULL,
  visibility ENUM('PRIVATE', 'PUBLIC') NOT NULL DEFAULT 'PRIVATE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_playlists_user_created (user_id, created_at),
  KEY idx_playlists_public (visibility, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS playlist_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  playlist_id BIGINT UNSIGNED NOT NULL,
  media_item_id BIGINT UNSIGNED NOT NULL,
  position INT UNSIGNED NOT NULL,
  added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_playlist_items_media (playlist_id, media_item_id),
  UNIQUE KEY uq_playlist_items_position (playlist_id, position),
  KEY idx_playlist_items_position (playlist_id, position),
  KEY idx_playlist_items_media (media_item_id),
  CONSTRAINT fk_playlist_items_playlist
    FOREIGN KEY (playlist_id) REFERENCES playlists (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_playlist_items_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_favorites (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  media_item_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_favorites_user_media (user_id, media_item_id),
  KEY idx_user_favorites_user_created (user_id, created_at),
  KEY idx_user_favorites_media (media_item_id),
  CONSTRAINT fk_user_favorites_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS album_favorites (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  album_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_album_favorites_user_album (user_id, album_id),
  KEY idx_album_favorites_album (album_id),
  KEY idx_album_favorites_user_created (user_id, created_at),
  CONSTRAINT fk_album_favorites_album
    FOREIGN KEY (album_id) REFERENCES albums (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_artist_follows (
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  artist_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, artist_id),
  KEY idx_uaf_artist_id (artist_id),
  KEY idx_uaf_user_created (user_id, created_at),
  CONSTRAINT fk_uaf_artist
    FOREIGN KEY (artist_id) REFERENCES artists (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS play_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  media_item_id BIGINT UNSIGNED NOT NULL,
  played_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  progress_seconds DECIMAL(12,3) NULL,
  duration_seconds DECIMAL(12,3) NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  device_info VARCHAR(255) NULL,
  session_id VARCHAR(100) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_play_history_session (user_id, media_item_id, session_id),
  KEY idx_play_history_user_time (user_id, played_at),
  KEY idx_play_history_media (media_item_id),
  KEY idx_play_history_media_time_user (media_item_id, played_at, user_id),
  CONSTRAINT fk_play_history_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS media_popularity_metrics (
  media_item_id BIGINT UNSIGNED NOT NULL,
  popularity_score DECIMAL(18,6) NOT NULL DEFAULT 0,
  trending_score_24h DECIMAL(18,6) NOT NULL DEFAULT 0,
  trending_score_7d DECIMAL(18,6) NOT NULL DEFAULT 0,
  trending_score_30d DECIMAL(18,6) NOT NULL DEFAULT 0,
  playback_starts_24h INT UNSIGNED NOT NULL DEFAULT 0,
  meaningful_progress_24h INT UNSIGNED NOT NULL DEFAULT 0,
  completions_24h INT UNSIGNED NOT NULL DEFAULT 0,
  unique_users_24h INT UNSIGNED NOT NULL DEFAULT 0,
  playback_starts_7d INT UNSIGNED NOT NULL DEFAULT 0,
  meaningful_progress_7d INT UNSIGNED NOT NULL DEFAULT 0,
  completions_7d INT UNSIGNED NOT NULL DEFAULT 0,
  unique_users_7d INT UNSIGNED NOT NULL DEFAULT 0,
  playback_starts_30d INT UNSIGNED NOT NULL DEFAULT 0,
  meaningful_progress_30d INT UNSIGNED NOT NULL DEFAULT 0,
  completions_30d INT UNSIGNED NOT NULL DEFAULT 0,
  unique_users_30d INT UNSIGNED NOT NULL DEFAULT 0,
  most_recent_interaction_at DATETIME NULL,
  calculated_at DATETIME NOT NULL,
  scoring_version VARCHAR(32) NOT NULL,
  PRIMARY KEY (media_item_id),
  KEY idx_popularity_score (popularity_score, media_item_id),
  KEY idx_trending_24h (trending_score_24h, media_item_id),
  KEY idx_trending_7d (trending_score_7d, media_item_id),
  KEY idx_trending_30d (trending_score_30d, media_item_id),
  CONSTRAINT fk_popularity_metrics_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_saved_playlists (
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  playlist_id BIGINT UNSIGNED NOT NULL,
  saved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, playlist_id),
  KEY idx_saved_playlists_playlist (playlist_id),
  CONSTRAINT fk_saved_playlists_playlist
    FOREIGN KEY (playlist_id) REFERENCES playlists (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lyrics_tracks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_item_id BIGINT UNSIGNED NOT NULL,
  language_code VARCHAR(16) NOT NULL,
  format ENUM('LRC', 'SRT', 'VTT', 'JSON') NOT NULL,
  source ENUM('MANUAL', 'EXTERNAL', 'AI') NOT NULL DEFAULT 'MANUAL',
  storage_url VARCHAR(2048) NOT NULL COMMENT 'Path or object URL; full lyrics content is stored outside MySQL',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT', 'ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lyrics_media (media_item_id, status),
  CONSTRAINT fk_lyrics_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subtitle_tracks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_item_id BIGINT UNSIGNED NOT NULL,
  language_code VARCHAR(16) NOT NULL,
  format ENUM('SRT', 'VTT', 'JSON') NOT NULL,
  source ENUM('MANUAL', 'EXTERNAL', 'AI') NOT NULL DEFAULT 'MANUAL',
  storage_url VARCHAR(2048) NOT NULL COMMENT 'Path or object URL; full subtitle content is stored outside MySQL',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT', 'ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_subtitles_media (media_item_id, status),
  CONSTRAINT fk_subtitles_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_processing_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  media_item_id BIGINT UNSIGNED NOT NULL,
  ai_task_id VARCHAR(100) NULL COMMENT 'Logical ai-media-service task ID; no cross-database foreign key',
  route_type ENUM('PENDING_ROUTE', 'DIRECT_LRC', 'ALIGN_EXTERNAL_LYRICS', 'AI_ONLY') NOT NULL DEFAULT 'PENDING_ROUTE',
  status ENUM('PENDING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  progress_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  requested_outputs JSON NULL,
  requested_by_user_id BIGINT UNSIGNED NULL COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  input_storage_url VARCHAR(2048) NULL,
  output_lrc_url VARCHAR(2048) NULL,
  output_srt_url VARCHAR(2048) NULL,
  output_vtt_url VARCHAR(2048) NULL,
  output_json_url VARCHAR(2048) NULL,
  error_summary VARCHAR(1000) NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ai_processing_jobs_task (ai_task_id),
  KEY idx_ai_jobs_media_status (media_item_id, status),
  CONSTRAINT fk_ai_jobs_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
