USE media_core_db;

ALTER TABLE artists
  ADD COLUMN avatar_object_key VARCHAR(1024) NULL
    COMMENT 'Provider-owned object key for uploaded artist avatar'
    AFTER image_url,
  ADD COLUMN avatar_mime_type VARCHAR(100) NULL AFTER avatar_object_key,
  ADD COLUMN avatar_size_bytes BIGINT UNSIGNED NULL AFTER avatar_mime_type,
  ADD COLUMN cover_object_key VARCHAR(1024) NULL
    COMMENT 'Provider-owned object key for uploaded artist cover'
    AFTER cover_url,
  ADD COLUMN cover_mime_type VARCHAR(100) NULL AFTER cover_object_key,
  ADD COLUMN cover_size_bytes BIGINT UNSIGNED NULL AFTER cover_mime_type,
  ADD KEY idx_artists_avatar_object (avatar_object_key(191)),
  ADD KEY idx_artists_cover_object (cover_object_key(191));

ALTER TABLE albums
  ADD COLUMN cover_object_key VARCHAR(1024) NULL
    COMMENT 'Provider-owned object key for uploaded album cover'
    AFTER cover_url,
  ADD COLUMN cover_mime_type VARCHAR(100) NULL AFTER cover_object_key,
  ADD COLUMN cover_size_bytes BIGINT UNSIGNED NULL AFTER cover_mime_type,
  ADD KEY idx_albums_cover_object (cover_object_key(191));
