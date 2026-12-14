const pool = require('../config/db');

const mediaColumns = `
  id, title, slug, description, media_type, mood_label, mood_confidence,
  mood_model_version, mood_analyzed_at, album_id, cover_url,
  duration_seconds, release_date, visibility, status, access_tier,
  created_by_user_id, play_count, last_played_at, created_at, updated_at
`;

const mediaSelect = `
  ${mediaColumns},
  (SELECT GROUP_CONCAT(ar.name ORDER BY ma.display_order, ar.name SEPARATOR ', ')
   FROM media_artists ma
   JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = media_items.id) AS artist_names,
  (SELECT GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR ', ')
   FROM media_genres mg
   JOIN genres g ON g.id = mg.genre_id
   WHERE mg.media_item_id = media_items.id) AS genre_names
`;

async function list({ type, q, limit, offset }) {
  const conditions = ["status = 'ACTIVE'", "visibility = 'PUBLIC'"];
  const parameters = [];

  if (type) {
    conditions.push('media_type = ?');
    parameters.push(type);
  }

  if (q) {
    conditions.push('(title LIKE ? OR description LIKE ?)');
    const pattern = `%${q}%`;
    parameters.push(pattern, pattern);
  }

  const [rows] = await pool.execute(
    `SELECT ${mediaSelect}
     FROM media_items
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT ${limit} OFFSET ${offset}`,
    parameters
  );
  return rows;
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
