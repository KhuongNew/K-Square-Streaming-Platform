const pool = require('../config/db');
const { USER_CAPS } = require('../utils/popularityScoring');

const UPSERT_BATCH_SIZE = 200;
const LOCK_NAME = 'ksquare_media_popularity_aggregation';

function aggregateSql(hasCutoff) {
  return `SELECT
      media_item_id,
      SUM(playback_starts) AS playback_starts,
      SUM(meaningful_progress) AS meaningful_progress,
      SUM(completions) AS completions,
      COUNT(*) AS unique_users,
      MAX(most_recent_interaction_at) AS most_recent_interaction_at
    FROM (
      SELECT
        media_item_id,
        user_id,
        LEAST(
          COUNT(DISTINCT COALESCE(NULLIF(session_id, ''), CONCAT('legacy-', id))),
          ${USER_CAPS.playbackStarts}
        ) AS playback_starts,
        LEAST(
          SUM(CASE
            WHEN completed = 1 THEN 1
            WHEN duration_seconds > 0
              AND progress_seconds / duration_seconds >= 0.5 THEN 1
            ELSE 0
          END),
          ${USER_CAPS.meaningfulProgress}
        ) AS meaningful_progress,
        LEAST(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), ${USER_CAPS.completions})
          AS completions,
        MAX(played_at) AS most_recent_interaction_at
      FROM play_history
      ${hasCutoff ? 'WHERE played_at >= ? AND played_at <= ?' : 'WHERE played_at <= ?'}
      GROUP BY media_item_id, user_id
    ) user_metrics
    GROUP BY media_item_id`;
}

async function acquireLock(connection) {
  const [rows] = await connection.execute('SELECT GET_LOCK(?, 0) AS acquired', [LOCK_NAME]);
  return Number(rows[0].acquired) === 1;
}

async function releaseLock(connection) {
  await connection.execute('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
}

async function aggregateWindow(connection, calculatedAt, cutoff = null) {
  const parameters = cutoff ? [cutoff, calculatedAt] : [calculatedAt];
  const [rows] = await connection.execute(aggregateSql(Boolean(cutoff)), parameters);
  return rows;
}

function upsertSql(rowCount) {
  const values = new Array(rowCount).fill(`(
    ?, ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?
  )`).join(', ');
  return `INSERT INTO media_popularity_metrics (
      media_item_id, popularity_score,
      trending_score_24h, trending_score_7d, trending_score_30d,
      playback_starts_24h, meaningful_progress_24h, completions_24h, unique_users_24h,
      playback_starts_7d, meaningful_progress_7d, completions_7d, unique_users_7d,
      playback_starts_30d, meaningful_progress_30d, completions_30d, unique_users_30d,
      most_recent_interaction_at, calculated_at, scoring_version
    ) VALUES ${values}
    ON DUPLICATE KEY UPDATE
      popularity_score = VALUES(popularity_score),
      trending_score_24h = VALUES(trending_score_24h),
      trending_score_7d = VALUES(trending_score_7d),
      trending_score_30d = VALUES(trending_score_30d),
      playback_starts_24h = VALUES(playback_starts_24h),
      meaningful_progress_24h = VALUES(meaningful_progress_24h),
      completions_24h = VALUES(completions_24h),
      unique_users_24h = VALUES(unique_users_24h),
      playback_starts_7d = VALUES(playback_starts_7d),
      meaningful_progress_7d = VALUES(meaningful_progress_7d),
      completions_7d = VALUES(completions_7d),
      unique_users_7d = VALUES(unique_users_7d),
      playback_starts_30d = VALUES(playback_starts_30d),
      meaningful_progress_30d = VALUES(meaningful_progress_30d),
      completions_30d = VALUES(completions_30d),
      unique_users_30d = VALUES(unique_users_30d),
      most_recent_interaction_at = VALUES(most_recent_interaction_at),
      calculated_at = VALUES(calculated_at),
      scoring_version = VALUES(scoring_version)`;
}

function rowParameters(row) {
  return [
    row.mediaItemId,
    row.popularityScore,
    row.trendingScore24h,
    row.trendingScore7d,
    row.trendingScore30d,
    row.windows['24h'].playbackStarts,
    row.windows['24h'].meaningfulProgress,
    row.windows['24h'].completions,
    row.windows['24h'].uniqueUsers,
    row.windows['7d'].playbackStarts,
    row.windows['7d'].meaningfulProgress,
    row.windows['7d'].completions,
    row.windows['7d'].uniqueUsers,
    row.windows['30d'].playbackStarts,
    row.windows['30d'].meaningfulProgress,
    row.windows['30d'].completions,
    row.windows['30d'].uniqueUsers,
    row.mostRecentInteractionAt,
    row.calculatedAt,
    row.scoringVersion
  ];
}

async function replaceMetrics(connection, rows) {
  await connection.beginTransaction();
  try {
    for (let offset = 0; offset < rows.length; offset += UPSERT_BATCH_SIZE) {
      const batch = rows.slice(offset, offset + UPSERT_BATCH_SIZE);
      await connection.execute(
        upsertSql(batch.length),
        batch.flatMap(rowParameters)
      );
    }
    await connection.execute(
      `DELETE metrics
       FROM media_popularity_metrics metrics
       LEFT JOIN play_history history ON history.media_item_id = metrics.media_item_id
       WHERE history.id IS NULL`
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

function catalogConditions(filters) {
  const conditions = ["m.status = 'ACTIVE'", "m.visibility = 'PUBLIC'"];
  const parameters = [];
  if (filters.mediaType) {
    conditions.push('m.media_type = ?');
    parameters.push(filters.mediaType);
  }
  if (filters.genre) {
    conditions.push(`EXISTS (
      SELECT 1
      FROM media_genres filter_mg
      JOIN genres filter_g ON filter_g.id = filter_mg.genre_id
      WHERE filter_mg.media_item_id = m.id
        AND (LOWER(filter_g.name) = LOWER(?) OR LOWER(filter_g.slug) = LOWER(?))
    )`);
    parameters.push(filters.genre, filters.genre);
  }
  return { conditions, parameters };
}

const catalogColumns = `
  m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
  m.cover_url, m.duration_seconds, m.release_date, m.visibility,
  m.status, m.access_tier, m.created_at, m.updated_at,
  al.title AS album_title,
  GROUP_CONCAT(DISTINCT ar.id ORDER BY ar.id) AS artist_ids,
  GROUP_CONCAT(DISTINCT ar.name ORDER BY ar.id SEPARATOR '||') AS artist_names,
  GROUP_CONCAT(DISTINCT g.id ORDER BY g.id) AS genre_ids,
  GROUP_CONCAT(DISTINCT g.name ORDER BY g.id SEPARATOR '||') AS genre_names`;

async function rankedCatalog(filters) {
  const scoreColumns = {
    popular: 'metrics.popularity_score',
    '24h': 'metrics.trending_score_24h',
    '7d': 'metrics.trending_score_7d',
    '30d': 'metrics.trending_score_30d'
  };
  const scoreColumn = scoreColumns[filters.metric];
  const { conditions, parameters } = catalogConditions(filters);
  conditions.push(`${scoreColumn} > 0`);
  const [rows] = await pool.execute(
    `SELECT ${catalogColumns},
       ${scoreColumn} AS metric_score,
       metrics.calculated_at,
       metrics.most_recent_interaction_at,
       metrics.playback_starts_${filters.metric === 'popular' ? '30d' : filters.metric}
         AS playback_starts,
       metrics.meaningful_progress_${filters.metric === 'popular' ? '30d' : filters.metric}
         AS meaningful_progress,
       metrics.completions_${filters.metric === 'popular' ? '30d' : filters.metric}
         AS completions,
       metrics.unique_users_${filters.metric === 'popular' ? '30d' : filters.metric}
         AS unique_users
     FROM media_popularity_metrics metrics
     JOIN media_items m ON m.id = metrics.media_item_id
     LEFT JOIN albums al ON al.id = m.album_id
     LEFT JOIN media_artists ma ON ma.media_item_id = m.id
     LEFT JOIN artists ar ON ar.id = ma.artist_id
     LEFT JOIN media_genres mg ON mg.media_item_id = m.id
     LEFT JOIN genres g ON g.id = mg.genre_id
     WHERE ${conditions.join(' AND ')}
     GROUP BY m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
       m.cover_url, m.duration_seconds, m.release_date, m.visibility,
       m.status, m.access_tier, m.created_at, m.updated_at, al.title,
       metric_score, metrics.calculated_at, metrics.most_recent_interaction_at,
       playback_starts, meaningful_progress, completions, unique_users
     ORDER BY metric_score DESC, m.updated_at DESC, m.id DESC
     LIMIT ${filters.limit}`,
    parameters
  );
  return rows;
}

async function recentCatalog(filters) {
  const { conditions, parameters } = catalogConditions(filters);
  const [rows] = await pool.execute(
    `SELECT ${catalogColumns}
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
     LIMIT ${filters.limit}`,
    parameters
  );
  return rows;
}

async function allMetricsForSearch() {
  const [rows] = await pool.execute(
    `SELECT media.id AS media_item_id,
            COALESCE(metrics.popularity_score, 0) AS popularity_score
     FROM media_items media
     LEFT JOIN media_popularity_metrics metrics ON metrics.media_item_id = media.id
     WHERE media.status = 'ACTIVE' AND media.visibility = 'PUBLIC'
     ORDER BY media.id ASC`
  );
  return rows;
}

module.exports = {
  pool,
  acquireLock,
  releaseLock,
  aggregateWindow,
  replaceMetrics,
  rankedCatalog,
  recentCatalog,
  allMetricsForSearch,
  constants: {
    LOCK_NAME,
    UPSERT_BATCH_SIZE
  },
  internals: {
    aggregateSql,
    catalogConditions
  }
};
