USE media_core_db;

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
