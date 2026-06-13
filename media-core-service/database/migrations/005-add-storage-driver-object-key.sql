USE media_core_db;

ALTER TABLE media_files
  ADD COLUMN storage_driver VARCHAR(32) NULL
    COMMENT 'local, minio, or a future S3-compatible provider identifier'
    AFTER storage_type,
  ADD COLUMN object_key VARCHAR(1024) NULL
    COMMENT 'Provider-owned relative path or object key; never an absolute Windows path'
    AFTER storage_driver,
  ADD KEY idx_media_files_storage (storage_driver, object_key(191));

UPDATE media_files
SET storage_driver = 'local'
WHERE storage_type = 'LOCAL'
  AND (storage_driver IS NULL OR storage_driver = '');
