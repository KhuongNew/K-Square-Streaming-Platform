USE media_core_db;

ALTER TABLE media_files
  DROP INDEX uq_media_files_variant,
  ADD COLUMN file_type ENUM('AUDIO', 'COVER_IMAGE') NOT NULL DEFAULT 'AUDIO'
    AFTER media_item_id,
  MODIFY quality ENUM('LOW_96', 'NORMAL_128', 'HIGH_320', 'ORIGINAL') NULL,
  ADD COLUMN storage_path VARCHAR(1024) NULL
    COMMENT 'Path relative to the owning storage root'
    AFTER storage_type,
  ADD COLUMN original_name VARCHAR(255) NULL
    AFTER checksum,
  ADD COLUMN status ENUM('ACTIVE', 'DELETED', 'MISSING') NOT NULL DEFAULT 'ACTIVE'
    AFTER is_default,
  ADD KEY idx_media_files_variant (media_item_id, file_type, quality),
  ADD KEY idx_media_files_status (media_item_id, status, created_at);
