USE media_core_db;

ALTER TABLE media_files
  MODIFY file_type ENUM('AUDIO', 'COVER_IMAGE', 'VIDEO') NOT NULL DEFAULT 'AUDIO';
