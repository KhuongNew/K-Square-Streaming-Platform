const pool = require('../config/db');

async function findMediaFileById(mediaId, mediaFileId) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, file_type, storage_type, storage_driver,
            object_key, storage_path, storage_url, mime_type, file_size,
            original_name, is_default, status
     FROM media_files
     WHERE id = ? AND media_item_id = ?
       AND file_type = 'AUDIO' AND status = 'ACTIVE'
     LIMIT 1`,
    [mediaFileId, mediaId]
  );
  return rows[0] || null;
}

async function findDefaultMediaFile(mediaId) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, file_type, storage_type, storage_driver,
            object_key, storage_path, storage_url, mime_type, file_size,
            original_name, is_default, status
     FROM media_files
     WHERE media_item_id = ?
       AND file_type = 'AUDIO' AND status = 'ACTIVE'
     ORDER BY is_default DESC, quality = 'ORIGINAL' DESC, id ASC
     LIMIT 1`,
    [mediaId]
  );
  return rows[0] || null;
}

async function createPendingJob({
  mediaId,
  inputStorageUrl,
  requestedOutputs,
  requestedByUserId = null
}) {
  const [result] = await pool.execute(
    `INSERT INTO ai_processing_jobs (
       media_item_id, route_type, status, progress_percent, input_storage_url,
       requested_outputs, requested_by_user_id
     ) VALUES (?, 'PENDING_ROUTE', 'PENDING', 0, ?, ?, ?)`,
    [mediaId, inputStorageUrl, JSON.stringify(requestedOutputs), requestedByUserId]
  );
  return result.insertId;
}

async function updateJob(id, values) {
  await pool.execute(
    `UPDATE ai_processing_jobs
     SET ai_task_id = COALESCE(?, ai_task_id),
         route_type = ?,
         status = ?,
         progress_percent = ?,
         output_lrc_url = COALESCE(?, output_lrc_url),
         output_srt_url = COALESCE(?, output_srt_url),
         output_vtt_url = COALESCE(?, output_vtt_url),
         output_json_url = COALESCE(?, output_json_url),
         error_summary = ?,
         started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
         completed_at = CASE WHEN ? IN ('COMPLETED', 'FAILED', 'CANCELLED')
           THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE completed_at END
     WHERE id = ?`,
    [
      values.aiTaskId,
      values.routeType,
      values.status,
      values.progressPercent,
      values.outputLrcUrl,
      values.outputSrtUrl,
      values.outputVttUrl,
      values.outputJsonUrl,
      values.errorSummary,
      values.status,
      id
    ]
  );
}

async function markJobFailed(id, errorSummary) {
  await pool.execute(
    `UPDATE ai_processing_jobs
     SET status = 'FAILED',
         progress_percent = 100,
         error_summary = ?,
         completed_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [String(errorSummary || 'AI request failed').slice(0, 1000), id]
  );
}

async function findJobById(id) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, ai_task_id, route_type, status, progress_percent,
            requested_outputs,
            requested_by_user_id,
            input_storage_url, output_lrc_url, output_srt_url, output_vtt_url,
            output_json_url, error_summary, started_at, completed_at,
            created_at, updated_at
     FROM ai_processing_jobs
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function listJobsByMediaId(mediaId) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, ai_task_id, route_type, status, progress_percent,
            requested_outputs,
            requested_by_user_id,
            input_storage_url, output_lrc_url, output_srt_url, output_vtt_url,
            output_json_url, error_summary, started_at, completed_at,
            created_at, updated_at
     FROM ai_processing_jobs
     WHERE media_item_id = ?
     ORDER BY created_at DESC`,
    [mediaId]
  );
  return rows;
}

async function upsertTrack(table, { mediaId, format, storageUrl }) {
  const [existingRows] = await pool.execute(
    `SELECT id
     FROM ${table}
     WHERE media_item_id = ?
       AND format = ?
       AND source = 'AI'
       AND storage_url = ?
     LIMIT 1`,
    [mediaId, format, storageUrl]
  );

  if (existingRows[0]) {
    await pool.execute(
      `UPDATE ${table}
       SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [existingRows[0].id]
    );
    return existingRows[0].id;
  }

  const [rows] = await pool.execute(
    `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
     FROM ${table}
     WHERE media_item_id = ? AND format = ?`,
    [mediaId, format]
  );
  const [result] = await pool.execute(
    `INSERT INTO ${table} (
       media_item_id, language_code, format, source, storage_url, version, status
     ) VALUES (?, 'und', ?, 'AI', ?, ?, 'ACTIVE')`,
    [mediaId, format, storageUrl, rows[0].next_version]
  );
  return result.insertId;
}

async function upsertLyricsTrack(values) {
  return upsertTrack('lyrics_tracks', values);
}

async function upsertSubtitleTrack(values) {
  return upsertTrack('subtitle_tracks', values);
}

async function listLyricsByMediaId(mediaId) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, language_code, format, source, storage_url,
            version, status, created_at, updated_at
     FROM lyrics_tracks
     WHERE media_item_id = ? AND status = 'ACTIVE'
     ORDER BY language_code, version DESC`,
    [mediaId]
  );
  return rows;
}

async function listSubtitlesByMediaId(mediaId) {
  const [rows] = await pool.execute(
    `SELECT id, media_item_id, language_code, format, source, storage_url,
            version, status, created_at, updated_at
     FROM subtitle_tracks
     WHERE media_item_id = ? AND status = 'ACTIVE'
     ORDER BY language_code, version DESC`,
    [mediaId]
  );
  return rows;
}

module.exports = {
  findMediaFileById,
  findDefaultMediaFile,
  createPendingJob,
  updateJob,
  markJobFailed,
  findJobById,
  listJobsByMediaId,
  upsertLyricsTrack,
  upsertSubtitleTrack,
  listLyricsByMediaId,
  listSubtitlesByMediaId
};
