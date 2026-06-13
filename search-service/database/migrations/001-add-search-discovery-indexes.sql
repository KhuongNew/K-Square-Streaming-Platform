USE search_db;

ALTER TABLE search_documents
  ADD INDEX idx_search_documents_filters (
    source_type, visibility, status, media_type, access_tier
  ),
  ADD INDEX idx_search_documents_newest (
    source_type, visibility, status, updated_at
  );
