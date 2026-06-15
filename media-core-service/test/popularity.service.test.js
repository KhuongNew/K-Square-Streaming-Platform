const assert = require('node:assert/strict');
const test = require('node:test');

const repository = require('../src/repositories/popularity.repository');
const searchSync = require('../src/services/searchSync.service');
const service = require('../src/services/popularity.service');
const artistAlbumService = require('../src/services/artistAlbum.service');

const originals = {
  getConnection: repository.pool.getConnection,
  acquireLock: repository.acquireLock,
  releaseLock: repository.releaseLock,
  aggregateWindow: repository.aggregateWindow,
  replaceMetrics: repository.replaceMetrics,
  allMetricsForSearch: repository.allMetricsForSearch,
  rankedCatalog: repository.rankedCatalog,
  recentCatalog: repository.recentCatalog,
  syncPopularityMetrics: searchSync.syncPopularityMetrics,
  reindexCatalog: artistAlbumService.reindexCatalog
};

function restore() {
  repository.pool.getConnection = originals.getConnection;
  repository.acquireLock = originals.acquireLock;
  repository.releaseLock = originals.releaseLock;
  repository.aggregateWindow = originals.aggregateWindow;
  repository.replaceMetrics = originals.replaceMetrics;
  repository.allMetricsForSearch = originals.allMetricsForSearch;
  repository.rankedCatalog = originals.rankedCatalog;
  repository.recentCatalog = originals.recentCatalog;
  searchSync.syncPopularityMetrics = originals.syncPopularityMetrics;
  artistAlbumService.reindexCatalog = originals.reindexCatalog;
}

test.afterEach(restore);

function aggregateRow(overrides = {}) {
  return {
    media_item_id: 1,
    playback_starts: 1,
    meaningful_progress: 1,
    completions: 1,
    unique_users: 1,
    most_recent_interaction_at: '2026-06-14T11:00:00.000Z',
    ...overrides
  };
}

function catalogRow(id, overrides = {}) {
  return {
    id,
    title: `Media ${id}`,
    slug: `media-${id}`,
    description: null,
    media_type: 'AUDIO',
    album_id: null,
    album_title: null,
    cover_url: null,
    duration_seconds: 60,
    release_date: '2026-06-14',
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    access_tier: 'FREE',
    created_at: '2026-06-14T00:00:00.000Z',
    updated_at: '2026-06-14T00:00:00.000Z',
    artist_ids: null,
    artist_names: null,
    genre_ids: null,
    genre_names: null,
    metric_score: 10,
    calculated_at: '2026-06-14T12:00:00.000Z',
    playback_starts: 1,
    meaningful_progress: 1,
    completions: 1,
    unique_users: 1,
    ...overrides
  };
}

test('builds deterministic metrics with unique-user contribution and stable media ordering', () => {
  const input = {
    allTime: [
      aggregateRow({ media_item_id: 2, unique_users: 1 }),
      aggregateRow({ media_item_id: 1, unique_users: 3 })
    ],
    day: [aggregateRow({ media_item_id: 1 })],
    week: [aggregateRow({ media_item_id: 1 })],
    month: [aggregateRow({ media_item_id: 1 })],
    calculatedAt: new Date('2026-06-14T12:00:00.000Z')
  };
  const first = service.internals.buildMetricRows(input);
  const second = service.internals.buildMetricRows(input);
  assert.deepEqual(first, second);
  assert.deepEqual(first.map((row) => row.mediaItemId), [1, 2]);
  assert.ok(first[0].popularityScore > first[1].popularityScore);
});

test('aggregation is idempotent and sends authoritative popularity values to search', async () => {
  const connection = {
    execute: async () => [[{ calculated_at: new Date('2026-06-14T12:00:00.000Z') }]],
    release() {}
  };
  repository.pool.getConnection = async () => connection;
  repository.acquireLock = async () => true;
  repository.releaseLock = async () => {};
  repository.aggregateWindow = async () => [aggregateRow()];
  const replacements = [];
  repository.replaceMetrics = async (unused, rows) => replacements.push(rows);
  repository.allMetricsForSearch = async () => [
    { media_item_id: 1, popularity_score: 10 },
    { media_item_id: 2, popularity_score: 0 }
  ];
  const syncCalls = [];
  searchSync.syncPopularityMetrics = async (metrics) => {
    syncCalls.push(metrics);
    return { status: 'SYNCED' };
  };
  artistAlbumService.reindexCatalog = async () => ({ artists: 2, albums: 1 });

  await service.aggregate({ calculatedAt: '2026-06-14T12:00:00.000Z' });
  await service.aggregate({ calculatedAt: '2026-06-14T12:00:00.000Z' });

  assert.deepEqual(replacements[0], replacements[1]);
  assert.deepEqual(syncCalls[0], [
    { mediaItemId: 1, popularityScore: 10 },
    { mediaItemId: 2, popularityScore: 0 }
  ]);
});

test('skips an overlapping aggregation when the database lock is held', async () => {
  const connection = { release() {} };
  repository.pool.getConnection = async () => connection;
  repository.acquireLock = async () => false;

  const result = await service.aggregate();
  assert.deepEqual(result, {
    status: 'SKIPPED',
    reason: 'AGGREGATION_ALREADY_RUNNING'
  });
});

test('popular and trending catalog use snapshots, filters, caps, and stable ranks', async () => {
  let filters;
  repository.rankedCatalog = async (value) => {
    filters = value;
    return [catalogRow(2, { metric_score: 20 }), catalogRow(1, { metric_score: 10 })];
  };
  repository.recentCatalog = async () => [];

  const result = await service.trending({
    window: '24h',
    mediaType: 'audio',
    genre: 'Pop',
    limit: 2
  });
  assert.equal(result.strategy, 'TRENDING_SNAPSHOT');
  assert.equal(filters.metric, '24h');
  assert.equal(filters.mediaType, 'AUDIO');
  assert.equal(filters.genre, 'Pop');
  assert.deepEqual(result.items.map((item) => item.rank), [1, 2]);
  assert.deepEqual(result.items.map((item) => item.id), [2, 1]);

  await assert.rejects(
    () => service.trending({ window: '1h' }),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => service.popular({ limit: 51 }),
    (error) => error.statusCode === 400
  );
});

test('falls back to recent public catalog for empty or stale-free snapshots', async () => {
  repository.rankedCatalog = async () => [];
  repository.recentCatalog = async () => [catalogRow(4, {
    metric_score: undefined,
    calculated_at: undefined
  })];

  const result = await service.popular({});
  assert.equal(result.strategy, 'RECENT_CATALOG_FALLBACK');
  assert.equal(result.items[0].score, 0);
  assert.equal(result.items[0].calculatedAt, null);

  repository.recentCatalog = async () => [];
  const empty = await service.popular({});
  assert.deepEqual(empty.items, []);
});

test('aggregation SQL deduplicates sessions and applies per-user caps', () => {
  const sql = repository.internals.aggregateSql(true);
  assert.match(sql, /COUNT\(DISTINCT COALESCE\(NULLIF\(session_id, ''\)/);
  assert.match(sql, /LEAST\(/);
  assert.match(sql, /GROUP BY media_item_id, user_id/);
});
