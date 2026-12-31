CREATE DATABASE IF NOT EXISTS search_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE search_db;

CREATE TABLE IF NOT EXISTS search_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source_type ENUM('MEDIA', 'ARTIST', 'ALBUM', 'PLAYLIST') NOT NULL,
  source_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical source-service ID; no cross-database foreign key',
  title VARCHAR(255) NOT NULL,
  slug VARCHAR(180) NOT NULL,
  description TEXT NULL,
  artist_names TEXT NULL,
  album_name VARCHAR(255) NULL,
  genre_names TEXT NULL,
  media_type ENUM('AUDIO', 'VIDEO', 'PODCAST') NULL,
  visibility ENUM('PUBLIC', 'PRIVATE', 'UNLISTED') NOT NULL DEFAULT 'PUBLIC',
  status ENUM('DRAFT', 'PROCESSING', 'ACTIVE', 'DISABLED', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
  access_tier ENUM('FREE', 'PREMIUM') NOT NULL DEFAULT 'FREE',
  cover_url VARCHAR(2048) NULL,
  searchable_text TEXT NOT NULL,
  popularity_score DECIMAL(12,4) NOT NULL DEFAULT 0,
  last_indexed_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_search_documents_source (source_type, source_id),
  KEY idx_search_documents_public (source_type, visibility, status, popularity_score),
  KEY idx_search_documents_title (title),
  KEY idx_search_documents_slug (slug),
  KEY idx_search_documents_media_type (media_type),
  KEY idx_search_documents_indexed (last_indexed_at),
  KEY idx_search_documents_filters (
    source_type, visibility, status, media_type, access_tier
  ),
  KEY idx_search_documents_newest (
    source_type, visibility, status, updated_at
  ),
  CONSTRAINT chk_search_documents_popularity CHECK (popularity_score >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS search_suggestions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  label VARCHAR(255) NOT NULL,
  normalized_label VARCHAR(255) NOT NULL,
  source_type ENUM('MEDIA', 'ARTIST', 'ALBUM', 'PLAYLIST') NOT NULL,
  source_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical source-service ID; no cross-database foreign key',
  slug VARCHAR(180) NOT NULL,
  popularity_score DECIMAL(12,4) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_search_suggestions_source (source_type, source_id, normalized_label),
  KEY idx_search_suggestions_label (normalized_label),
  KEY idx_search_suggestions_active (is_active, popularity_score),
  CONSTRAINT chk_search_suggestions_popularity CHECK (popularity_score >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS search_index_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source_type ENUM('MEDIA', 'ARTIST', 'ALBUM', 'PLAYLIST') NOT NULL,
  source_id BIGINT UNSIGNED NOT NULL COMMENT 'Logical source-service ID; no cross-database foreign key',
  event_type ENUM('UPSERT', 'DELETE', 'REBUILD') NOT NULL,
  processing_status ENUM('PENDING', 'PROCESSED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  error_summary VARCHAR(1000) NULL,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_search_index_events_source (source_type, source_id, received_at),
  KEY idx_search_index_events_status (processing_status, received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
