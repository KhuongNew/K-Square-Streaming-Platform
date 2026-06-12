const pool = require('../config/db');

const documentColumns = `
  id, source_type, source_id, title, slug, description, artist_names,
  album_name, genre_names, media_type, visibility, status, access_tier,
  cover_url, popularity_score, last_indexed_at, created_at, updated_at
`;

async function searchDocuments({ q, type, limit, offset }) {
  const conditions = [
    'source_type = ?',
    "visibility = 'PUBLIC'",
    "status = 'ACTIVE'"
  ];
  const parameters = [type];

  if (q) {
    const pattern = `%${q}%`;
    conditions.push(`(
      searchable_text LIKE ?
      OR title LIKE ?
      OR artist_names LIKE ?
      OR album_name LIKE ?
      OR genre_names LIKE ?
    )`);
    parameters.push(pattern, pattern, pattern, pattern, pattern);
  }

  const [rows] = await pool.execute(
    `SELECT ${documentColumns}
     FROM search_documents
     WHERE ${conditions.join(' AND ')}
     ORDER BY
       CASE WHEN title = ? THEN 0 WHEN title LIKE ? THEN 1 ELSE 2 END,
       popularity_score DESC,
       last_indexed_at DESC
     LIMIT ${limit} OFFSET ${offset}`,
    [...parameters, q || '', q ? `${q}%` : '']
  );
  return rows;
}

async function listSuggestions({ q, limit }) {
  const pattern = `%${q}%`;
  const prefix = `${q}%`;
  const [rows] = await pool.execute(
    `SELECT title AS label, source_type, source_id, slug
     FROM search_documents
     WHERE visibility = 'PUBLIC'
       AND status = 'ACTIVE'
       AND (title LIKE ? OR artist_names LIKE ? OR album_name LIKE ?)
     ORDER BY
       CASE WHEN title LIKE ? THEN 0 ELSE 1 END,
       popularity_score DESC,
       title ASC
     LIMIT ${limit}`,
    [pattern, pattern, pattern, prefix]
  );
  return rows;
}

async function upsertMediaDocument(document) {
  const [result] = await pool.execute(
    `INSERT INTO search_documents (
       source_type, source_id, title, slug, description, artist_names,
       album_name, genre_names, media_type, visibility, status, access_tier,
       cover_url, searchable_text, popularity_score, last_indexed_at
     ) VALUES (
       'MEDIA', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP()
     )
     ON DUPLICATE KEY UPDATE
       id = LAST_INSERT_ID(id),
       title = VALUES(title),
       slug = VALUES(slug),
       description = VALUES(description),
       artist_names = VALUES(artist_names),
       album_name = VALUES(album_name),
       genre_names = VALUES(genre_names),
       media_type = VALUES(media_type),
       visibility = VALUES(visibility),
       status = VALUES(status),
       access_tier = VALUES(access_tier),
       cover_url = VALUES(cover_url),
       searchable_text = VALUES(searchable_text),
       popularity_score = VALUES(popularity_score),
       last_indexed_at = UTC_TIMESTAMP()`,
    [
      document.mediaItemId,
      document.title,
      document.slug,
      document.description,
      document.artistNames.join(', '),
      document.albumName,
      document.genreNames.join(', '),
      document.mediaType,
      document.visibility,
      document.status,
      document.accessTier,
      document.coverUrl,
      document.searchableText,
      document.popularityScore
    ]
  );

  return result.insertId;
}

async function findMediaDocument(mediaItemId) {
  const [rows] = await pool.execute(
    `SELECT ${documentColumns}
     FROM search_documents
     WHERE source_type = 'MEDIA' AND source_id = ?
     LIMIT 1`,
    [mediaItemId]
  );
  return rows[0] || null;
}

async function deleteMediaDocument(mediaItemId) {
  const [result] = await pool.execute(
    `DELETE FROM search_documents
     WHERE source_type = 'MEDIA' AND source_id = ?`,
    [mediaItemId]
  );
  return result.affectedRows > 0;
}

async function recordIndexEvent({ sourceType, sourceId, eventType, status }) {
  await pool.execute(
    `INSERT INTO search_index_events (
       source_type, source_id, event_type, processing_status, processed_at
     ) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())`,
    [sourceType, sourceId, eventType, status]
  );
}

module.exports = {
  searchDocuments,
  listSuggestions,
  upsertMediaDocument,
  findMediaDocument,
  deleteMediaDocument,
  recordIndexEvent
};
