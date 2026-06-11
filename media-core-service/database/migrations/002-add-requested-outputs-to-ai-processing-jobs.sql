USE media_core_db;

ALTER TABLE ai_processing_jobs
  ADD COLUMN requested_outputs JSON NULL
  AFTER progress_percent;
