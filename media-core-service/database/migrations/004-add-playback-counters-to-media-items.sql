USE media_core_db;

ALTER TABLE media_items
  ADD COLUMN play_count BIGINT UNSIGNED NOT NULL DEFAULT 0
    AFTER created_by_user_id,
  ADD COLUMN last_played_at DATETIME NULL
    AFTER play_count;
