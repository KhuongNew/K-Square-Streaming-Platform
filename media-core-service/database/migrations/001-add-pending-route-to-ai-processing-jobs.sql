USE media_core_db;

ALTER TABLE ai_processing_jobs
  MODIFY route_type ENUM(
    'PENDING_ROUTE',
    'DIRECT_LRC',
    'ALIGN_EXTERNAL_LYRICS',
    'AI_ONLY'
  ) NOT NULL DEFAULT 'PENDING_ROUTE';
