const pool = require('../config/db');

const HISTORY_LIMIT = 200;
const MAX_EXCLUDED_MEDIA = 50;

async function recentHistory(userId) {
  const [rows] = await pool.execute(
    `SELECT
       ph.id, ph.media_item_id, ph.played_at, ph.progress_seconds,
       ph.duration_seconds, ph.completed, m.media_type,
       GROUP_CONCAT(DISTINCT ma.artist_id ORDER BY ma.artist_id) AS artist_ids,
       GROUP_CONCAT(DISTINCT mg.genre_id ORDER BY mg.genre_id) AS genre_ids
     FROM (
       SELECT id, media_item_id, played_at, progress_seconds,
              duration_seconds, completed
       FROM play_history
       WHERE user_id = ?
       ORDER BY played_at DESC, id DESC
       LIMIT ${HISTORY_LIMIT}
     ) ph
     JOIN media_items m ON m.id = ph.media_item_id
     LEFT JOIN media_artists ma ON ma.media_item_id = m.id
     LEFT JOIN media_genres mg ON mg.media_item_id = m.id
     GROUP BY ph.id, ph.media_item_id, ph.played_at, ph.progress_seconds,
              ph.duration_seconds, ph.completed, m.media_type
     ORDER BY ph.played_at DESC, ph.id DESC`,
    [userId]
  );
  return rows;
}

async function candidates({ limit, premiumAllowed, excludeMediaIds = [] }) {
  const conditions = ["m.status = 'ACTIVE'", "m.visibility = 'PUBLIC'"];
  const parameters = [];
  if (!premiumAllowed) conditions.push("m.access_tier = 'FREE'");

  const excluded = excludeMediaIds.slice(0, MAX_EXCLUDED_MEDIA);
  if (excluded.length) {
    conditions.push(`m.id NOT IN (${excluded.map(() => '?').join(', ')})`);
    parameters.push(...excluded);
  }

  const [rows] = await pool.execute(
    `SELECT
       m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
       m.cover_url, m.duration_seconds, m.release_date, m.visibility,
       m.status, m.access_tier, m.created_at, m.updated_at,
       al.title AS album_title,
       GROUP_CONCAT(DISTINCT ar.id ORDER BY ar.id) AS artist_ids,
       GROUP_CONCAT(DISTINCT ar.name ORDER BY ar.id SEPARATOR '||') AS artist_names,
       GROUP_CONCAT(DISTINCT g.id ORDER BY g.id) AS genre_ids,
       GROUP_CONCAT(DISTINCT g.name ORDER BY g.id SEPARATOR '||') AS genre_names
     FROM media_items m
     LEFT JOIN albums al ON al.id = m.album_id
     LEFT JOIN media_artists ma ON ma.media_item_id = m.id
     LEFT JOIN artists ar ON ar.id = ma.artist_id
     LEFT JOIN media_genres mg ON mg.media_item_id = m.id
     LEFT JOIN genres g ON g.id = mg.genre_id
     WHERE ${conditions.join(' AND ')}
     GROUP BY m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
              m.cover_url, m.duration_seconds, m.release_date, m.visibility,
              m.status, m.access_tier, m.created_at, m.updated_at, al.title
     ORDER BY COALESCE(m.release_date, DATE(m.created_at)) DESC,
              m.created_at DESC, m.id DESC
     LIMIT ${limit}`,
    parameters
  );
  return rows;
}

async function upsertInteraction(userId, mediaId, interaction) {
  await pool.execute(
    `INSERT INTO play_history (
       user_id, media_item_id, played_at, progress_seconds,
       duration_seconds, completed, session_id
     ) VALUES (?, ?, UTC_TIMESTAMP(), ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       played_at = UTC_TIMESTAMP(),
       progress_seconds = GREATEST(
         COALESCE(progress_seconds, 0),
         COALESCE(VALUES(progress_seconds), 0)
       ),
       duration_seconds = COALESCE(VALUES(duration_seconds), duration_seconds),
       completed = GREATEST(completed, VALUES(completed))`,
    [
      userId,
      mediaId,
      interaction.progressSeconds,
      interaction.durationSeconds,
      interaction.completed,
      interaction.sessionId
    ]
  );

  const [rows] = await pool.execute(
    `SELECT id, user_id, media_item_id, played_at, progress_seconds,
            duration_seconds, completed, session_id
     FROM play_history
     WHERE user_id = ? AND media_item_id = ? AND session_id = ?
     LIMIT 1`,
    [userId, mediaId, interaction.sessionId]
  );
  return rows[0];
}

module.exports = {
  recentHistory,
  candidates,
  upsertInteraction,
  constants: {
    HISTORY_LIMIT,
    MAX_EXCLUDED_MEDIA
  }
};
