USE media_core_db;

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

ALTER TABLE play_history
  ADD KEY idx_play_history_media_time_user (media_item_id, played_at, user_id);
