USE media_core_db;

ALTER TABLE play_history
  ADD UNIQUE KEY uq_play_history_session (user_id, media_item_id, session_id);
