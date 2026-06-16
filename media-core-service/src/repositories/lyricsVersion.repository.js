const pool = require('../config/db');

async function withTransaction(callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const versionColumns = `
  id, media_item_id, language, version_number, status, source_type,
  source_ai_job_id, source_lyrics_track_id, revision, created_by,
  approved_by, published_by, approved_at, published_at, created_at, updated_at
`;

const aliasedVersionColumns = [
  'id',
  'media_item_id',
  'language',
  'version_number',
  'status',
  'source_type',
  'source_ai_job_id',
  'source_lyrics_track_id',
  'revision',
  'created_by',
  'approved_by',
  'published_by',
  'approved_at',
  'published_at',
  'created_at',
  'updated_at'
].map((column) => `v.${column}`).join(', ');

async function listVersions(mediaId, filters = {}, executor = pool) {
  const conditions = ['media_item_id = ?'];
  const params = [mediaId];
  if (filters.language) {
    conditions.push('language = ?');
    params.push(filters.language);
  }
  if (filters.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  const [rows] = await executor.execute(
    `SELECT ${aliasedVersionColumns},
            COUNT(l.id) AS line_count,
            MIN(l.start_ms) AS starts_at_ms,
            MAX(l.end_ms) AS ends_at_ms
     FROM lyrics_versions v
     LEFT JOIN lyrics_lines l ON l.lyrics_version_id = v.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY ${aliasedVersionColumns}
     ORDER BY v.language, v.version_number DESC`,
    params
  );
  return rows;
}

async function findVersion(mediaId, versionId, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT ${versionColumns}
     FROM lyrics_versions
     WHERE id = ? AND media_item_id = ?
     LIMIT 1 ${forUpdate ? 'FOR UPDATE' : ''}`,
    [versionId, mediaId]
  );
  return rows[0] || null;
}

async function findVersionBySourceJob(mediaId, sourceAiJobId, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT ${versionColumns}
     FROM lyrics_versions
     WHERE media_item_id = ? AND source_ai_job_id = ?
     LIMIT 1`,
    [mediaId, sourceAiJobId]
  );
  return rows[0] || null;
}

async function linesForVersion(versionId, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT line_index, start_ms, end_ms, text
     FROM lyrics_lines
     WHERE lyrics_version_id = ?
     ORDER BY line_index ASC`,
    [versionId]
  );
  return rows;
}

async function nextVersionNumber(mediaId, language, executor) {
  const [rows] = await executor.execute(
    `SELECT version_number
     FROM lyrics_versions
     WHERE media_item_id = ? AND language = ?
     ORDER BY version_number DESC
     FOR UPDATE`,
    [mediaId, language]
  );
  return rows.length ? Number(rows[0].version_number) + 1 : 1;
}

async function createVersion({
  mediaId,
  language,
  sourceType,
  sourceAiJobId = null,
  sourceLyricsTrackId = null,
  createdBy = null,
  lines = []
}, executor) {
  const versionNumber = await nextVersionNumber(mediaId, language, executor);
  const [result] = await executor.execute(
    `INSERT INTO lyrics_versions (
       media_item_id, language, version_number, status, source_type,
       source_ai_job_id, source_lyrics_track_id, revision, created_by
     ) VALUES (?, ?, ?, 'DRAFT', ?, ?, ?, 1, ?)`,
    [mediaId, language, versionNumber, sourceType, sourceAiJobId, sourceLyricsTrackId, createdBy]
  );
  await replaceLines(result.insertId, lines, executor);
  return findVersion(mediaId, result.insertId, executor);
}

async function replaceLines(versionId, lines, executor) {
  await executor.execute('DELETE FROM lyrics_lines WHERE lyrics_version_id = ?', [versionId]);
  for (const line of lines) {
    await executor.execute(
      `INSERT INTO lyrics_lines (lyrics_version_id, line_index, start_ms, end_ms, text)
       VALUES (?, ?, ?, ?, ?)`,
      [versionId, line.index, line.startMs, line.endMs, line.text]
    );
  }
}

async function saveDraft(mediaId, versionId, expectedRevision, language, lines, executor) {
  const version = await findVersion(mediaId, versionId, executor, true);
  if (!version) return null;
  if (Number(version.revision) !== expectedRevision) return { stale: true, version };
  await replaceLines(versionId, lines, executor);
  await executor.execute(
    `UPDATE lyrics_versions
     SET language = ?, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [language, versionId]
  );
  return findVersion(mediaId, versionId, executor);
}

async function updateStatus(mediaId, versionId, values, executor) {
  const version = await findVersion(mediaId, versionId, executor, true);
  if (!version) return null;
  const fields = ['status = ?', 'updated_at = CURRENT_TIMESTAMP'];
  const params = [values.status];
  if (values.approvedBy !== undefined) {
    fields.push('approved_by = ?', 'approved_at = CURRENT_TIMESTAMP');
    params.push(values.approvedBy);
  }
  if (values.publishedBy !== undefined) {
    fields.push('published_by = ?', 'published_at = CURRENT_TIMESTAMP');
    params.push(values.publishedBy);
  }
  params.push(versionId);
  await executor.execute(
    `UPDATE lyrics_versions SET ${fields.join(', ')} WHERE id = ?`,
    params
  );
  return findVersion(mediaId, versionId, executor);
}

async function lockLanguageVersions(mediaId, language, executor) {
  const [rows] = await executor.execute(
    `SELECT id, status
     FROM lyrics_versions
     WHERE media_item_id = ? AND language = ?
     FOR UPDATE`,
    [mediaId, language]
  );
  return rows;
}

async function unpublishLanguage(mediaId, language, exceptVersionId, executor) {
  await executor.execute(
    `UPDATE lyrics_versions
     SET status = 'UNPUBLISHED', updated_at = CURRENT_TIMESTAMP
     WHERE media_item_id = ? AND language = ? AND status = 'PUBLISHED' AND id <> ?`,
    [mediaId, language, exceptVersionId]
  );
}

async function findPublished(mediaId, language, executor = pool) {
  const params = [mediaId];
  const languageFilter = language ? 'AND language = ?' : '';
  if (language) params.push(language);
  const [rows] = await executor.execute(
    `SELECT ${versionColumns}
     FROM lyrics_versions
     WHERE media_item_id = ? ${languageFilter} AND status = 'PUBLISHED'
     ORDER BY published_at DESC, version_number DESC
     LIMIT 1`,
    params
  );
  return rows[0] || null;
}

module.exports = {
  withTransaction,
  listVersions,
  findVersion,
  findVersionBySourceJob,
  linesForVersion,
  createVersion,
  saveDraft,
  updateStatus,
  lockLanguageVersions,
  unpublishLanguage,
  findPublished
};
