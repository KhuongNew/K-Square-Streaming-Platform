const pool = require('../config/db');

const mediaColumns = `
  id, title, slug, description, media_type, mood_label, mood_confidence,
  mood_model_version, mood_analyzed_at, album_id, cover_url,
  duration_seconds, release_date, visibility, status, access_tier,
  created_by_user_id, play_count, last_played_at, created_at, updated_at
`;

const mediaSelect = `
  ${mediaColumns},
  (SELECT al.title FROM albums al WHERE al.id = media_items.album_id LIMIT 1) AS album_title,
  (SELECT GROUP_CONCAT(ar.id ORDER BY ma.display_order, ar.name SEPARATOR ',')
   FROM media_artists ma
   JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = media_items.id) AS artist_ids,
  (SELECT GROUP_CONCAT(ar.name ORDER BY ma.display_order, ar.name SEPARATOR '||')
   FROM media_artists ma
   JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = media_items.id) AS artist_names,
  (SELECT GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR ', ')
   FROM media_genres mg
   JOIN genres g ON g.id = mg.genre_id
   WHERE mg.media_item_id = media_items.id) AS genre_names,
  (SELECT COUNT(*) FROM user_favorites uf WHERE uf.media_item_id = media_items.id) AS favorite_count
`;

async function list({ type, q, genre, accessTier, sort, limit, offset }) {
  const conditions = ["status = 'ACTIVE'", "visibility = 'PUBLIC'"];
  const parameters = [];

  if (type) {
    conditions.push('media_type = ?');
    parameters.push(type);
  }

  if (accessTier) {
    conditions.push('access_tier = ?');
    parameters.push(accessTier);
  }

  if (genre) {
    conditions.push(`EXISTS (
      SELECT 1
      FROM media_genres mg_f
      JOIN genres g_f ON g_f.id = mg_f.genre_id
      WHERE mg_f.media_item_id = media_items.id
        AND (LOWER(g_f.name) = LOWER(?) OR LOWER(g_f.slug) = LOWER(?) OR LOWER(g_f.name) LIKE LOWER(?))
    )`);
    parameters.push(genre, genre, `%${genre}%`);
  }

  if (q) {
    conditions.push('(title LIKE ? OR description LIKE ?)');
    const pattern = `%${q}%`;
    parameters.push(pattern, pattern);
  }

  let orderBy = 'created_at DESC, id DESC';
  if (sort === 'newest') {
    orderBy = 'COALESCE(release_date, DATE(created_at)) DESC, id DESC';
  } else if (sort === 'popular' || sort === 'trending') {
    orderBy = 'play_count DESC, COALESCE(release_date, DATE(created_at)) DESC, id DESC';
  }

  const whereClause = conditions.join(' AND ');
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM media_items WHERE ${whereClause}`,
    parameters
  );
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect}
     FROM media_items
     WHERE ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ${limit} OFFSET ${offset}`,
    parameters
  );
  return { items: rows, total: Number(countRows[0]?.total || 0) };
}

async function findById(id) {
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect} FROM media_items WHERE id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function findPublicById(id) {
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect}
     FROM media_items
     WHERE id = ? AND status = 'ACTIVE' AND visibility = 'PUBLIC'
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function findBySlug(slug) {
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect} FROM media_items WHERE slug = ? LIMIT 1`,
    [slug]
  );
  return rows[0] || null;
}

async function create(media) {
  const [result] = await pool.execute(
    `INSERT INTO media_items (
       title, slug, description, media_type, album_id, cover_url,
       duration_seconds, release_date, visibility, status, access_tier,
       created_by_user_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      media.title,
      media.slug,
      media.description,
      media.mediaType,
      media.albumId,
      media.coverUrl,
      media.durationSeconds,
      media.releaseDate,
      media.visibility,
      media.status,
      media.accessTier,
      media.createdByUserId
    ]
  );
  return findById(result.insertId);
}

async function update(id, values) {
  const columnMap = {
    title: 'title',
    slug: 'slug',
    description: 'description',
    mediaType: 'media_type',
    albumId: 'album_id',
    coverUrl: 'cover_url',
    durationSeconds: 'duration_seconds',
    releaseDate: 'release_date',
    visibility: 'visibility',
    status: 'status',
    accessTier: 'access_tier'
  };
  const assignments = [];
  const parameters = [];

  Object.entries(values).forEach(([key, value]) => {
    if (columnMap[key]) {
      assignments.push(`${columnMap[key]} = ?`);
      parameters.push(value);
    }
  });

  parameters.push(id);
  await pool.execute(
    `UPDATE media_items SET ${assignments.join(', ')} WHERE id = ?`,
    parameters
  );
}

async function softDelete(id) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('DELETE FROM album_tracks WHERE media_item_id = ?', [id]);
    await connection.execute(
      `UPDATE media_items
       SET status = 'DELETED', visibility = 'PRIVATE', album_id = NULL
       WHERE id = ?`,
      [id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function incrementPlayCount(id) {
  await pool.execute(
    `UPDATE media_items
     SET play_count = play_count + 1, last_played_at = UTC_TIMESTAMP()
     WHERE id = ?`,
    [id]
  );
}

async function updateMoodAnalysis(id, analysis) {
  const serializedFeatures = analysis.audioFeaturesJson === undefined || analysis.audioFeaturesJson === null
    ? null
    : typeof analysis.audioFeaturesJson === 'string'
      ? analysis.audioFeaturesJson
      : JSON.stringify(analysis.audioFeaturesJson);

  await pool.execute(
    `UPDATE media_items
     SET mood_label = ?,
         mood_confidence = ?,
         mood_model_version = ?,
         audio_features_json = ?,
         mood_analyzed_at = COALESCE(?, UTC_TIMESTAMP())
     WHERE id = ?`,
    [
      analysis.moodLabel,
      analysis.moodConfidence,
      analysis.moodModelVersion,
      serializedFeatures,
      analysis.moodAnalyzedAt || null,
      id
    ]
  );
  return findById(id);
}

module.exports = {
  list,
  findById,
  findPublicById,
  findBySlug,
  create,
  update,
  softDelete,
  incrementPlayCount,
  updateMoodAnalysis
};
