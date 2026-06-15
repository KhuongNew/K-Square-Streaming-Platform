const repository = require('../repositories/popularity.repository');
const searchSyncService = require('./searchSync.service');
const {
  SCORING_VERSION,
  WINDOWS,
  rawScore,
  trendingScore
} = require('../utils/popularityScoring');
const { validateCatalogQuery } = require('../validators/popularity.validator');
const artistAlbumService = require('./artistAlbum.service');

function emptyAggregate() {
  return {
    playbackStarts: 0,
    meaningfulProgress: 0,
    completions: 0,
    uniqueUsers: 0,
    mostRecentInteractionAt: null
  };
}

function normalizeAggregate(row) {
  if (!row) return emptyAggregate();
  return {
    playbackStarts: Number(row.playback_starts || 0),
    meaningfulProgress: Number(row.meaningful_progress || 0),
    completions: Number(row.completions || 0),
    uniqueUsers: Number(row.unique_users || 0),
    mostRecentInteractionAt: row.most_recent_interaction_at || null
  };
}

function byMedia(rows) {
  return new Map(rows.map((row) => [Number(row.media_item_id), normalizeAggregate(row)]));
}

function latestDate(values) {
  const valid = values
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((value) => Number.isFinite(value.getTime()));
  if (!valid.length) return null;
  return new Date(Math.max(...valid.map((value) => value.getTime())));
}

function buildMetricRows({ allTime, day, week, month, calculatedAt }) {
  const allTimeMap = byMedia(allTime);
  const dayMap = byMedia(day);
  const weekMap = byMedia(week);
  const monthMap = byMedia(month);
  const mediaIds = [...new Set([
    ...allTimeMap.keys(),
    ...dayMap.keys(),
    ...weekMap.keys(),
    ...monthMap.keys()
  ])].sort((left, right) => left - right);

  return mediaIds.map((mediaItemId) => {
    const all = allTimeMap.get(mediaItemId) || emptyAggregate();
    const windows = {
      '24h': dayMap.get(mediaItemId) || emptyAggregate(),
      '7d': weekMap.get(mediaItemId) || emptyAggregate(),
      '30d': monthMap.get(mediaItemId) || emptyAggregate()
    };
    return {
      mediaItemId,
      popularityScore: Number(rawScore(all).toFixed(6)),
      trendingScore24h: trendingScore(windows['24h'], calculatedAt, WINDOWS['24h']),
      trendingScore7d: trendingScore(windows['7d'], calculatedAt, WINDOWS['7d']),
      trendingScore30d: trendingScore(windows['30d'], calculatedAt, WINDOWS['30d']),
      windows,
      mostRecentInteractionAt: latestDate([
        all.mostRecentInteractionAt,
        windows['24h'].mostRecentInteractionAt,
        windows['7d'].mostRecentInteractionAt,
        windows['30d'].mostRecentInteractionAt
      ]),
      calculatedAt,
      scoringVersion: SCORING_VERSION
    };
  });
}

function cutoff(calculatedAt, durationMs) {
  return new Date(new Date(calculatedAt).getTime() - durationMs);
}

async function aggregate(options = {}) {
  const connection = await repository.pool.getConnection();
  let locked = false;
  try {
    locked = await repository.acquireLock(connection);
    if (!locked) {
      return {
        status: 'SKIPPED',
        reason: 'AGGREGATION_ALREADY_RUNNING'
      };
    }

    let calculatedAt = options.calculatedAt;
    if (!calculatedAt) {
      const [rows] = await connection.execute('SELECT UTC_TIMESTAMP(6) AS calculated_at');
      calculatedAt = rows[0].calculated_at;
    }
    calculatedAt = new Date(calculatedAt);

    const allTime = await repository.aggregateWindow(connection, calculatedAt);
    const day = await repository.aggregateWindow(
      connection,
      calculatedAt,
      cutoff(calculatedAt, WINDOWS['24h'])
    );
    const week = await repository.aggregateWindow(
      connection,
      calculatedAt,
      cutoff(calculatedAt, WINDOWS['7d'])
    );
    const month = await repository.aggregateWindow(
      connection,
      calculatedAt,
      cutoff(calculatedAt, WINDOWS['30d'])
    );
    const metrics = buildMetricRows({ allTime, day, week, month, calculatedAt });
    await repository.replaceMetrics(connection, metrics);

    const searchMetrics = await repository.allMetricsForSearch();
    const searchSync = await searchSyncService.syncPopularityMetrics(searchMetrics.map((metric) => ({
      mediaItemId: Number(metric.media_item_id),
      popularityScore: Number(metric.popularity_score || 0)
    })));
    const catalogSearchSync = await artistAlbumService.reindexCatalog();
    return {
      status: 'COMPLETED',
      calculatedAt: calculatedAt.toISOString(),
      mediaCount: metrics.length,
      scoringVersion: SCORING_VERSION,
      searchSync
      ,catalogSearchSync
    };
  } finally {
    if (locked) {
      try {
        await repository.releaseLock(connection);
      } catch (error) {
        console.warn(`[popularity] Failed to release aggregation lock: ${error.message}`);
      }
    }
    connection.release();
  }
}

function csvNumbers(value) {
  if (!value) return [];
  return String(value).split(',').map(Number).filter(Number.isSafeInteger);
}

function csvNames(value) {
  if (!value) return [];
  return String(value).split('||').filter(Boolean);
}

function catalogItem(row, rank, metricType, window, strategy) {
  const artistIds = csvNumbers(row.artist_ids);
  const artistNames = csvNames(row.artist_names);
  const genreIds = csvNumbers(row.genre_ids);
  const genreNames = csvNames(row.genre_names);
  const score = Number(row.metric_score || 0);
  return {
    id: Number(row.id),
    title: row.title,
    slug: row.slug,
    description: row.description,
    media_type: row.media_type,
    album_id: row.album_id === null ? null : Number(row.album_id),
    album_title: row.album_title,
    cover_url: row.cover_url,
    duration_seconds: row.duration_seconds,
    release_date: row.release_date,
    visibility: row.visibility,
    status: row.status,
    access_tier: row.access_tier,
    artists: artistIds.map((id, index) => ({ id, name: artistNames[index] || null })),
    genres: genreIds.map((id, index) => ({ id, name: genreNames[index] || null })),
    rank,
    score,
    metricType,
    ...(window ? { window } : {}),
    strategy,
    calculatedAt: row.calculated_at || null,
    reason: strategy === 'RECENT_CATALOG_FALLBACK'
      ? { code: 'RECENT_PUBLIC_CATALOG' }
      : {
          code: metricType === 'POPULARITY' ? 'SUSTAINED_ENGAGEMENT' : 'RECENT_ENGAGEMENT',
          playbackStarts: Number(row.playback_starts || 0),
          meaningfulProgress: Number(row.meaningful_progress || 0),
          completions: Number(row.completions || 0),
          uniqueUsers: Number(row.unique_users || 0)
        }
  };
}

async function catalog(query, type) {
  const isTrending = type === 'TRENDING';
  const filters = validateCatalogQuery(query, isTrending);
  const metric = isTrending ? filters.window : 'popular';
  let rows = await repository.rankedCatalog({ ...filters, metric });
  let strategy = isTrending ? 'TRENDING_SNAPSHOT' : 'POPULARITY_SNAPSHOT';
  if (!rows.length) {
    rows = await repository.recentCatalog(filters);
    strategy = 'RECENT_CATALOG_FALLBACK';
  }
  return {
    strategy,
    metricType: type,
    ...(isTrending ? { window: filters.window } : {}),
    items: rows.map((row, index) => (
      catalogItem(row, index + 1, type, isTrending ? filters.window : null, strategy)
    )),
    pagination: {
      limit: filters.limit,
      count: rows.length
    }
  };
}

module.exports = {
  aggregate,
  popular: (query) => catalog(query, 'POPULARITY'),
  trending: (query) => catalog(query, 'TRENDING'),
  internals: {
    buildMetricRows,
    catalogItem
  }
};
