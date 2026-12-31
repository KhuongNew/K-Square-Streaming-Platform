const pool = require('../config/db');

const documentColumns = `
  id, source_type, source_id, title, slug, description, artist_names,
  album_name, genre_names, media_type, visibility, status, access_tier,
  cover_url, popularity_score, last_indexed_at, created_at, updated_at
`;

function buildSearchConditions(filters, includeQuery = true) {
  const conditions = [
    `source_type IN (${filters.types.map(() => '?').join(',')})`,
    "visibility = 'PUBLIC'",
    "status = 'ACTIVE'"
  ];
  const parameters = [...filters.types];

  if (includeQuery && filters.q) {
    const pattern = `%${filters.q}%`;
    conditions.push(`(
      searchable_text LIKE ?
      OR title LIKE ?
      OR artist_names LIKE ?
      OR album_name LIKE ?
      OR genre_names LIKE ?
    )`);
    parameters.push(pattern, pattern, pattern, pattern, pattern);
  }

  if (filters.mediaType) {
    conditions.push('media_type = ?');
    parameters.push(filters.mediaType);
  }
  if (filters.accessTier) {
    conditions.push('access_tier = ?');
    parameters.push(filters.accessTier);
  }
  if (filters.artist) {
    conditions.push('artist_names LIKE ?');
    parameters.push(`%${filters.artist}%`);
  }
  if (filters.album) {
    conditions.push('album_name LIKE ?');
    parameters.push(`%${filters.album}%`);
  }
  if (filters.genre) {
    conditions.push('genre_names LIKE ?');
    parameters.push(`%${filters.genre}%`);
  }

  return { conditions, parameters };
}

function buildAnchorCondition(anchors, parameters) {
  if (!anchors.length) return null;
  const fields = ['title', 'artist_names', 'album_name', 'genre_names', 'searchable_text'];
  const clauses = [];
  for (const anchor of anchors) {
    for (const field of fields) {
      clauses.push(`${field} LIKE ?`);
      parameters.push(`%${anchor}%`);
    }
  }
  return `(${clauses.join(' OR ')})`;
}

function relevanceExpression(q) {
  if (!q) {
    return { sql: '0', parameters: [] };
  }

  const contains = `%${q}%`;
  return {
    sql: `CASE
      WHEN LOWER(TRIM(title)) = LOWER(?) THEN 120
      WHEN title LIKE ? THEN 100
      WHEN title LIKE ? THEN 80
      WHEN artist_names LIKE ? THEN 60
      WHEN album_name LIKE ? THEN 50
      WHEN genre_names LIKE ? THEN 40
      WHEN description LIKE ? THEN 20
      WHEN searchable_text LIKE ? THEN 10
      ELSE 0
    END`,
    parameters: [
      q,
      `${q}%`,
      contains,
      contains,
      contains,
      contains,
      contains,
      contains
    ]
  };
}

function orderBy(sort, hasQuery) {
  if (sort === 'popular') {
    return 'popularity_score DESC, updated_at DESC, id DESC';
  }
  if (sort === 'newest') {
    return 'updated_at DESC, id DESC';
  }
  if (!hasQuery) {
    return 'popularity_score DESC, updated_at DESC, id DESC';
  }
  return 'relevance_score DESC, popularity_score DESC, updated_at DESC, id DESC';
}

async function searchDocuments(filters) {
  const { conditions, parameters } = buildSearchConditions(filters);
  const relevance = relevanceExpression(filters.q);
  const [rows] = await pool.execute(
    `SELECT ${documentColumns}, ${relevance.sql} AS relevance_score
     FROM search_documents
     WHERE ${conditions.join(' AND ')}
     ORDER BY ${orderBy(filters.sort, Boolean(filters.q))}
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    [...relevance.parameters, ...parameters]
  );
  return rows;
}

async function countDocuments(filters) {
  const { conditions, parameters } = buildSearchConditions(filters);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM search_documents
     WHERE ${conditions.join(' AND ')}`,
    parameters
  );
  return Number(rows[0].total);
}

async function fuzzyCandidates(filters, anchors, limit) {
  const { conditions, parameters } = buildSearchConditions(filters, false);
  const anchorCondition = buildAnchorCondition(anchors, parameters);
  if (!anchorCondition) return [];
  conditions.push(anchorCondition);

  const [rows] = await pool.execute(
    `SELECT ${documentColumns}, searchable_text
     FROM search_documents
     WHERE ${conditions.join(' AND ')}
     ORDER BY updated_at DESC, id DESC
     LIMIT ${limit}`,
    parameters
  );
  return rows;
}

async function listSuggestions({ q, limit }) {
  const pattern = `%${q}%`;
  const prefix = `${q}%`;
  const [rows] = await pool.execute(
    `WITH suggestion_candidates AS (
       SELECT title AS label, source_type AS suggestion_type, source_type, source_id,
              slug, popularity_score,
              CASE
                WHEN LOWER(TRIM(title)) = LOWER(?) THEN 120
                WHEN title LIKE ? THEN 100
                ELSE 80
              END AS relevance_score
       FROM search_documents
       WHERE visibility = 'PUBLIC' AND status = 'ACTIVE' AND title LIKE ?
       UNION ALL
       SELECT artist_names, 'ARTIST', source_type, source_id, slug, popularity_score, 60
       FROM search_documents
       WHERE visibility = 'PUBLIC' AND status = 'ACTIVE'
         AND artist_names IS NOT NULL AND artist_names LIKE ?
       UNION ALL
       SELECT album_name, 'ALBUM', source_type, source_id, slug, popularity_score, 50
       FROM search_documents
       WHERE visibility = 'PUBLIC' AND status = 'ACTIVE'
         AND album_name IS NOT NULL AND album_name LIKE ?
       UNION ALL
       SELECT genre_names, 'GENRE', source_type, source_id, slug, popularity_score, 40
       FROM search_documents
       WHERE visibility = 'PUBLIC' AND status = 'ACTIVE'
         AND genre_names IS NOT NULL AND genre_names LIKE ?
     ),
     ranked AS (
       SELECT label, suggestion_type, source_type, source_id, slug,
              ROW_NUMBER() OVER (
                PARTITION BY suggestion_type, LOWER(TRIM(label))
                ORDER BY relevance_score DESC, popularity_score DESC, source_id ASC
              ) AS duplicate_rank,
              relevance_score, popularity_score
       FROM suggestion_candidates
       WHERE label IS NOT NULL AND TRIM(label) <> ''
     )
     SELECT label, suggestion_type, source_type, source_id, slug
     FROM ranked
     WHERE duplicate_rank = 1
     ORDER BY relevance_score DESC, popularity_score DESC, label ASC
     LIMIT ${limit}`,
    [q, prefix, pattern, pattern, pattern, pattern]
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

async function upsertCatalogDocument(document) {
  const [result] = await pool.execute(
    `INSERT INTO search_documents (
       source_type, source_id, title, slug, description, artist_names,
       album_name, visibility, status, access_tier, cover_url, searchable_text,
       popularity_score, last_indexed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PUBLIC', 'ACTIVE', 'FREE', ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id), title=VALUES(title), slug=VALUES(slug),
       description=VALUES(description), artist_names=VALUES(artist_names),
       album_name=VALUES(album_name), visibility='PUBLIC', status='ACTIVE',
       cover_url=VALUES(cover_url), searchable_text=VALUES(searchable_text),
       popularity_score=VALUES(popularity_score), last_indexed_at=UTC_TIMESTAMP()`,
    [document.entityType, document.id, document.title, document.slug,
      document.description, document.artistNames.join(', '), document.albumName,
      document.coverUrl, document.searchableText, document.popularityScore]
  );
  return result.insertId;
}

async function findCatalogDocument(entityType, id) {
  const [rows] = await pool.execute(
    `SELECT ${documentColumns} FROM search_documents WHERE source_type=? AND source_id=? LIMIT 1`,
    [entityType, id]
  );
  return rows[0] || null;
}

async function deleteCatalogDocument(entityType, id) {
  const [result] = await pool.execute(
    'DELETE FROM search_documents WHERE source_type=? AND source_id=?',
    [entityType, id]
  );
  return result.affectedRows > 0;
}
async function pruneCatalogDocuments(entityType, activeIds) {
  const parameters = [entityType];
  const keep = activeIds.length
    ? `AND source_id NOT IN (${activeIds.map(() => '?').join(',')})`
    : '';
  parameters.push(...activeIds);
  const [result] = await pool.execute(
    `DELETE FROM search_documents WHERE source_type=? ${keep}`,
    parameters
  );
  return result.affectedRows;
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

async function updatePopularityBatch(metrics) {
  if (!metrics.length) return 0;
  const cases = metrics.map(() => 'WHEN ? THEN ?').join(' ');
  const ids = metrics.map(() => '?').join(', ');
  const parameters = metrics.flatMap((metric) => [
    metric.mediaItemId,
    metric.popularityScore
  ]);
  parameters.push(...metrics.map((metric) => metric.mediaItemId));
  const [result] = await pool.execute(
    `UPDATE search_documents
     SET popularity_score = CASE source_id ${cases} ELSE popularity_score END,
         last_indexed_at = UTC_TIMESTAMP()
     WHERE source_type = 'MEDIA' AND source_id IN (${ids})`,
    parameters
  );
  return result.affectedRows;
}

async function listTrendingKeywords(limit = 8) {
  const safeLimit = Math.min(Math.max(Number(limit) || 8, 1), 20);
  const [rows] = await pool.execute(
    `SELECT MAX(query_text) AS keyword, COUNT(*) AS search_count
     FROM search_history
     WHERE searched_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
     GROUP BY normalized_query
     ORDER BY search_count DESC, MAX(searched_at) DESC
     LIMIT ${safeLimit}`
  );
  return rows.map((r) => ({ keyword: r.keyword, count: Number(r.search_count || 0) }));
}

async function listUserSearchHistory(userId, limit = 10) {
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const [rows] = await pool.execute(
    `SELECT MAX(id) AS id, MAX(query_text) AS keyword, MAX(searched_at) AS searched_at
     FROM search_history
     WHERE user_id = ?
     GROUP BY normalized_query
     ORDER BY searched_at DESC
     LIMIT ${safeLimit}`,
    [userId]
  );
  return rows.map((r) => ({ id: Number(r.id), keyword: r.keyword, searchedAt: r.searched_at }));
}

async function recordSearchHistory(userId, queryText, normalizedQuery) {
  await pool.execute(
    `INSERT INTO search_history (user_id, query_text, normalized_query)
     VALUES (?, ?, ?)`,
    [userId || null, queryText.slice(0, 200), normalizedQuery.slice(0, 200)]
  );
}

async function clearUserSearchHistory(userId) {
  const [res] = await pool.execute('DELETE FROM search_history WHERE user_id = ?', [userId]);
  return res.affectedRows;
}

async function deleteUserSearchHistoryItem(userId, historyId) {
  const [rows] = await pool.execute(
    'SELECT normalized_query FROM search_history WHERE id = ? AND user_id = ? LIMIT 1',
    [historyId, userId]
  );
  if (!rows[0]) return 0;
  const [res] = await pool.execute(
    'DELETE FROM search_history WHERE user_id = ? AND normalized_query = ?',
    [userId, rows[0].normalized_query]
  );
  return res.affectedRows;
}

module.exports = {
  searchDocuments,
  countDocuments,
  fuzzyCandidates,
  listSuggestions,
  upsertMediaDocument,
  findMediaDocument,
  deleteMediaDocument,
  recordIndexEvent,
  updatePopularityBatch
  ,upsertCatalogDocument
  ,findCatalogDocument
  ,deleteCatalogDocument
  ,pruneCatalogDocuments
  ,listTrendingKeywords
  ,listUserSearchHistory
  ,recordSearchHistory
  ,clearUserSearchHistory
  ,deleteUserSearchHistoryItem
};
