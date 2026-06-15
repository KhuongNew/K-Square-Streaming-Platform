USE media_core_db;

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

INSERT IGNORE INTO user_favorites (user_id, media_item_id, created_at)
SELECT user_id, media_item_id, created_at
FROM favorites;

ALTER TABLE playlists
  CHANGE COLUMN owner_user_id user_id BIGINT UNSIGNED NOT NULL
    COMMENT 'Logical auth-service user ID; no cross-database foreign key',
  MODIFY COLUMN name VARCHAR(100) NOT NULL,
  MODIFY COLUMN description VARCHAR(500) NULL,
  ADD KEY idx_playlists_user_created (user_id, created_at);

ALTER TABLE playlist_items
  ADD UNIQUE KEY uq_playlist_items_media (playlist_id, media_item_id),
  ADD KEY idx_playlist_items_position (playlist_id, position);
