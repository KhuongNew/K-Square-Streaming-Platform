USE media_core_db;

ALTER TABLE artists
  MODIFY name VARCHAR(150) NOT NULL,
  MODIFY biography VARCHAR(2000) NULL,
  ADD COLUMN cover_url VARCHAR(2048) NULL AFTER image_url,
  ADD COLUMN status ENUM('DRAFT', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE' AFTER cover_url,
  DROP KEY idx_artists_name,
  ADD KEY idx_artists_status_name (status, name);

ALTER TABLE albums
  MODIFY title VARCHAR(200) NOT NULL,
  MODIFY description VARCHAR(2000) NULL,
  ADD COLUMN album_type ENUM('SINGLE', 'EP', 'ALBUM', 'COMPILATION') NOT NULL DEFAULT 'ALBUM' AFTER release_date,
  ADD COLUMN status ENUM('DRAFT', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE' AFTER album_type,
  ADD KEY idx_albums_status_release (status, release_date);

ALTER TABLE media_artists
  DROP FOREIGN KEY fk_media_artists_artist,
  MODIFY credit_role ENUM('PRIMARY', 'FEATURED', 'COMPOSER') NOT NULL DEFAULT 'PRIMARY',
  ADD KEY idx_media_artists_artist_position (artist_id, display_order);

ALTER TABLE media_artists
  ADD CONSTRAINT fk_media_artists_artist
    FOREIGN KEY (artist_id) REFERENCES artists (id)
    ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS album_artists (
  album_id BIGINT UNSIGNED NOT NULL,
  artist_id BIGINT UNSIGNED NOT NULL,
  role ENUM('PRIMARY', 'FEATURED', 'COMPOSER') NOT NULL DEFAULT 'PRIMARY',
  position SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (album_id, artist_id, role),
  KEY idx_album_artists_artist_position (artist_id, position),
  CONSTRAINT fk_album_artists_album
    FOREIGN KEY (album_id) REFERENCES albums (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_album_artists_artist
    FOREIGN KEY (artist_id) REFERENCES artists (id)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO album_artists (album_id, artist_id, role, position)
SELECT id, primary_artist_id, 'PRIMARY', 0
FROM albums
WHERE primary_artist_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS album_tracks (
  album_id BIGINT UNSIGNED NOT NULL,
  media_item_id BIGINT UNSIGNED NOT NULL,
  disc_number SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  track_number SMALLINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (album_id, media_item_id),
  UNIQUE KEY uq_album_tracks_position (album_id, disc_number, track_number),
  KEY idx_album_tracks_order (album_id, disc_number, track_number),
  CONSTRAINT fk_album_tracks_album
    FOREIGN KEY (album_id) REFERENCES albums (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_album_tracks_media
    FOREIGN KEY (media_item_id) REFERENCES media_items (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
