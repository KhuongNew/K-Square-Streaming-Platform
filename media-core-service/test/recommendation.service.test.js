const assert = require('node:assert/strict');
const test = require('node:test');

const entitlementClient = require('../src/clients/entitlement.client');
const mediaRepository = require('../src/repositories/media.repository');
const repository = require('../src/repositories/recommendation.repository');
const service = require('../src/services/recommendation.service');

const originals = {
  recentHistory: repository.recentHistory,
  candidates: repository.candidates,
  upsertInteraction: repository.upsertInteraction,
  findPublicById: mediaRepository.findPublicById,
  entitlements: entitlementClient.getCurrentUserEntitlements
};

function headers(userId = 7, roles = 'USER') {
  return {
    'x-user-id': String(userId),
    'x-user-email': `user${userId}@example.test`,
    'x-user-roles': roles,
    'x-gateway-auth': 'true',
    'x-auth-context-secret': 'dev_gateway_internal_secret'
  };
}

function history(overrides = {}) {
  return {
    id: 1,
    media_item_id: 10,
    played_at: new Date().toISOString(),
    progress_seconds: 90,
    duration_seconds: 100,
    completed: 1,
    media_type: 'AUDIO',
    artist_ids: '2',
    genre_ids: '3',
    ...overrides
  };
}

function candidate(id, overrides = {}) {
  return {
    id,
    title: `Media ${id}`,
    slug: `media-${id}`,
    description: null,
    media_type: 'AUDIO',
    album_id: null,
    album_title: null,
    cover_url: null,
    duration_seconds: 100,
    release_date: '2026-01-01',
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    access_tier: 'FREE',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    artist_ids: null,
    artist_names: null,
    genre_ids: null,
    genre_names: null,
    ...overrides
  };
}

function restore() {
  repository.recentHistory = originals.recentHistory;
  repository.candidates = originals.candidates;
  repository.upsertInteraction = originals.upsertInteraction;
  mediaRepository.findPublicById = originals.findPublicById;
  entitlementClient.getCurrentUserEntitlements = originals.entitlements;
}

test.afterEach(restore);

test('returns authenticated personalized recommendations with explainable scores', async () => {
  repository.recentHistory = async () => [history()];
  repository.candidates = async () => [
    candidate(20, { artist_ids: '2', artist_names: 'Preferred Artist' }),
    candidate(21, { genre_ids: '3', genre_names: 'Preferred Genre' })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const result = await service.recommendations({ limit: 2 }, headers());

  assert.equal(result.strategy, 'PERSONALIZED');
  assert.deepEqual(result.items.map((item) => item.id), [20, 21]);
  assert.ok(result.items[0].recommendationScore > result.items[1].recommendationScore);
  assert.deepEqual(result.items[0].reasons, ['PREFERRED_ARTIST', 'PREFERRED_MEDIA_TYPE']);
});

test('uses deterministic cold-start catalog order and supports an empty catalog', async () => {
  repository.recentHistory = async () => [];
  repository.candidates = async () => [candidate(30), candidate(29)];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const result = await service.recommendations({}, headers());
  assert.equal(result.strategy, 'COLD_START');
  assert.deepEqual(result.items.map((item) => item.id), [30, 29]);
  assert.deepEqual(result.items[0].reasons, ['COLD_START_RECENT_CATALOG']);

  repository.candidates = async () => [];
  const empty = await service.recommendations({}, headers());
  assert.deepEqual(empty.items, []);
  assert.equal(empty.pagination.count, 0);
});

test('genre and artist preferences influence ranking', async () => {
  repository.recentHistory = async () => [history()];
  repository.candidates = async () => [
    candidate(40, { genre_ids: '3', genre_names: 'Pop' }),
    candidate(41, { artist_ids: '2', artist_names: 'Artist' }),
    candidate(42, { media_type: 'VIDEO' })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const result = await service.recommendations({}, headers());
  assert.deepEqual(result.items.map((item) => item.id), [41, 40, 42]);
  assert.ok(result.items[0].reasons.includes('PREFERRED_ARTIST'));
  assert.ok(result.items[1].reasons.includes('PREFERRED_GENRE'));
});

test('recent activity has more profile influence than old activity', () => {
  const now = Date.parse('2026-06-14T00:00:00.000Z');
  const profile = service.buildProfile([
    history({
      media_item_id: 1,
      genre_ids: '10',
      played_at: '2026-06-13T00:00:00.000Z'
    }),
    history({
      media_item_id: 2,
      genre_ids: '11',
      played_at: '2025-06-14T00:00:00.000Z'
    })
  ], now);

  assert.equal(profile.genres.get('10'), 1);
  assert.ok(profile.genres.get('11') < 0.001);
});

test('ranking uses stable catalog date and id tie-breakers', async () => {
  repository.recentHistory = async () => [history()];
  repository.candidates = async () => [
    candidate(50, { release_date: '2026-02-01' }),
    candidate(52, { release_date: '2026-03-01' }),
    candidate(51, { release_date: '2026-03-01' })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const first = await service.recommendations({}, headers());
  const second = await service.recommendations({}, headers());
  assert.deepEqual(first.items.map((item) => item.id), [52, 51, 50]);
  assert.deepEqual(second.items.map((item) => item.id), [52, 51, 50]);
});

test('excludes inactive, private, and inaccessible premium candidates', async () => {
  repository.recentHistory = async () => [];
  repository.candidates = async () => [
    candidate(60),
    candidate(61, { status: 'DISABLED' }),
    candidate(62, { visibility: 'PRIVATE' }),
    candidate(63, { access_tier: 'PREMIUM' })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const result = await service.recommendations({}, headers());
  assert.deepEqual(result.items.map((item) => item.id), [60]);
});

test('caps limit and rejects unauthenticated requests', async () => {
  await assert.rejects(
    () => service.recommendations({ limit: 51 }, headers()),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => service.recommendations({}, {}),
    (error) => error.statusCode === 401 && error.code === 'UNAUTHORIZED'
  );
});

test('uses only the authenticated user id for history and interactions', async () => {
  let historyUserId;
  let interactionUserId;
  repository.recentHistory = async (userId) => {
    historyUserId = userId;
    return [];
  };
  repository.candidates = async () => [];
  repository.upsertInteraction = async (userId, mediaId, interaction) => {
    interactionUserId = userId;
    return {
      id: 1,
      user_id: userId,
      media_item_id: mediaId,
      progress_seconds: interaction.progressSeconds,
      duration_seconds: interaction.durationSeconds,
      completed: interaction.completed,
      session_id: interaction.sessionId,
      played_at: new Date()
    };
  };
  mediaRepository.findPublicById = async () => candidate(70);
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  await service.recommendations({ userId: 999 }, headers(7));
  await service.recordInteraction(70, {
    userId: 999,
    eventType: 'PLAYBACK_COMPLETED',
    progressSeconds: 100,
    durationSeconds: 100,
    sessionId: 'session-1'
  }, headers(7));

  assert.equal(historyUserId, 7);
  assert.equal(interactionUserId, 7);
});

test('rejects interaction signals for premium media without entitlement', async () => {
  mediaRepository.findPublicById = async () => candidate(80, {
    access_tier: 'PREMIUM'
  });
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  await assert.rejects(
    () => service.recordInteraction(80, {
      eventType: 'MEDIA_OPENED',
      sessionId: 'premium-session'
    }, headers()),
    (error) => error.statusCode === 403 && error.code === 'PREMIUM_ACCESS_REQUIRED'
  );
});
