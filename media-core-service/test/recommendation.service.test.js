const assert = require('node:assert/strict');
const test = require('node:test');

const aiMediaClient = require('../src/clients/aiMedia.client');
const aiModelService = require('../src/services/aiModel.service');
const entitlementClient = require('../src/clients/entitlement.client');
const mediaRepository = require('../src/repositories/media.repository');
const repository = require('../src/repositories/recommendation.repository');
const service = require('../src/services/recommendation.service');

const originals = {
  recentHistory: repository.recentHistory,
  userFeedbackSignals: repository.userFeedbackSignals,
  candidates: repository.candidates,
  findSeedMediaById: repository.findSeedMediaById,
  upsertInteraction: repository.upsertInteraction,
  getRecentFeedbackActivity: repository.getRecentFeedbackActivity,
  insertFeedback: repository.insertFeedback,
  findPublicById: mediaRepository.findPublicById,
  entitlements: entitlementClient.getCurrentUserEntitlements,
  recommendMoodKnn: aiMediaClient.recommendMoodKnn,
  ensureActiveModelLoaded: aiModelService.ensureActiveModelLoaded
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
    mood_label: 'HAPPY_CHILL',
    mood_confidence: 0.88,
    mood_model_version: 'mood-v1',
    audio_features_json: JSON.stringify([0.5, 0.6, 0.4]),
    album_id: null,
    album_title: null,
    cover_url: null,
    duration_seconds: 100,
    release_date: '2026-01-01',
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    access_tier: 'FREE',
    play_count: 10,
    popularity_score: 10,
    trending_score_7d: 5,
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
  repository.userFeedbackSignals = originals.userFeedbackSignals;
  repository.candidates = originals.candidates;
  repository.findSeedMediaById = originals.findSeedMediaById;
  repository.upsertInteraction = originals.upsertInteraction;
  repository.getRecentFeedbackActivity = originals.getRecentFeedbackActivity;
  repository.insertFeedback = originals.insertFeedback;
  mediaRepository.findPublicById = originals.findPublicById;
  entitlementClient.getCurrentUserEntitlements = originals.entitlements;
  aiMediaClient.recommendMoodKnn = originals.recommendMoodKnn;
  aiModelService.ensureActiveModelLoaded = originals.ensureActiveModelLoaded;
}

test.afterEach(restore);

test('returns authenticated personalized recommendations with explainable scores', async () => {
  repository.recentHistory = async () => [history()];
  repository.userFeedbackSignals = async () => [];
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

test('personalized recommendations exclude disliked tracks and boost liked mood/artist feedback', async () => {
  repository.recentHistory = async () => [history()];
  repository.userFeedbackSignals = async () => [
    { media_item_id: 22, feedback_type: 'DISLIKE', mood_label: 'ENERGETIC', artist_ids: '9' },
    { media_item_id: 99, feedback_type: 'LIKE', mood_label: 'SAD_BALLAD', artist_ids: '5' }
  ];
  repository.candidates = async () => [
    candidate(22, { mood_label: 'ENERGETIC', artist_ids: '9' }),
    candidate(23, { mood_label: 'SAD_BALLAD', artist_ids: '5', artist_names: 'Liked Artist' }),
    candidate(24, { mood_label: 'HAPPY_CHILL', artist_ids: '8' })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const result = await service.recommendations({ limit: 3 }, headers());
  assert.equal(result.strategy, 'PERSONALIZED');
  assert.equal(result.items.some((item) => item.id === 22), false);
  assert.equal(result.items[0].id, 23);
  assert.ok(result.items[0].reasons.includes('LIKED_MOOD_FEEDBACK'));
  assert.ok(result.items[0].reasons.includes('LIKED_ARTIST_FEEDBACK'));
});

test('uses deterministic cold-start knowledge override for guests and users without history', async () => {
  repository.recentHistory = async () => [];
  repository.userFeedbackSignals = async () => [];
  repository.candidates = async () => [
    candidate(30, { popularity_score: 50 }),
    candidate(29, { popularity_score: 20 })
  ];
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const guestResult = await service.recommendations({}, {});
  assert.equal(guestResult.strategy, 'KNOWLEDGE_OVERRIDE_COLD_START');
  assert.equal(guestResult.overrideReason, 'GUEST_COLD_START');
  assert.deepEqual(guestResult.items.map((item) => item.id), [30, 29]);

  const userResult = await service.recommendations({}, headers());
  assert.equal(userResult.strategy, 'KNOWLEDGE_OVERRIDE_COLD_START');
  assert.equal(userResult.overrideReason, 'NO_PLAY_HISTORY');

  repository.candidates = async () => [];
  const empty = await service.recommendations({}, headers());
  assert.deepEqual(empty.items, []);
  assert.equal(empty.pagination.count, 0);
});

test('proactive mood, prompt, and seedMediaId use kNN and auto-reload when AI RAM is empty', async () => {
  repository.candidates = async () => [
    candidate(101, { mood_label: 'SAD_BALLAD', mood_confidence: 0.92, audio_features_json: JSON.stringify([0.2, 0.3, 0.8]) }),
    candidate(102, { mood_label: 'ENERGETIC', mood_confidence: 0.95, audio_features_json: JSON.stringify([0.9, 0.9, 0.2]) }),
    candidate(103, { mood_label: 'SAD_BALLAD', mood_confidence: 0.40, audio_features_json: JSON.stringify([0.2, 0.4, 0.7]) })
  ];
  repository.findSeedMediaById = async () => candidate(100, {
    mood_label: 'SAD_BALLAD',
    mood_confidence: 0.9,
    audio_features_json: JSON.stringify([0.22, 0.31, 0.79])
  });

  let knnCalls = 0;
  let reloadCalls = 0;
  aiModelService.ensureActiveModelLoaded = async () => {
    reloadCalls += 1;
    return { loaded: true, version: 'v1' };
  };
  aiMediaClient.recommendMoodKnn = async (payload) => {
    knnCalls += 1;
    if (knnCalls === 1) {
      const err = new Error('Model not loaded');
      err.statusCode = 409;
      err.details = { code: 'MODEL_NOT_LOADED' };
      throw err;
    }
    assert.equal(payload.target_mood, 'SAD_BALLAD');
    assert.equal(payload.candidates.some((c) => c.media_id === 103), false);
    return {
      items: [{ media_id: 101, similarity_score: 94.25 }]
    };
  };

  const result = await service.recommendations({
    prompt: 'nghe nhac buon troi mua',
    seedMediaId: 100,
    limit: 5
  }, {});

  assert.equal(reloadCalls, 1);
  assert.equal(knnCalls, 2);
  assert.equal(result.strategy, 'AI_PROACTIVE_KNN');
  assert.equal(result.targetMood, 'SAD_BALLAD');
  assert.equal(result.items[0].id, 101);
  assert.equal(result.items[0].similarity_score, 94.25);
  assert.match(result.items[0].explanation, /94\.25%/);
});

test('triggers Knowledge Override for unmatched prompt, low-confidence seed, and AI unavailable', async () => {
  repository.candidates = async () => [
    candidate(201, { title: 'Acoustic Demo', artist_ids: '9', genre_ids: '4', popularity_score: 30, trending_score_7d: 10 }),
    candidate(202, { title: 'Trending Hit', popularity_score: 10, trending_score_7d: 90 })
  ];

  const unmatchedPromptResult = await service.recommendations({ prompt: 'xyz unknown query' }, {});
  assert.equal(unmatchedPromptResult.strategy, 'KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE');
  assert.equal(unmatchedPromptResult.overrideReason, 'UNMATCHED_PROMPT');

  repository.findSeedMediaById = async () => candidate(199, {
    mood_confidence: 0.45,
    audio_features_json: null,
    artist_ids: '9',
    genre_ids: '4'
  });
  const lowSeedResult = await service.recommendations({ seedMediaId: 199 }, {});
  assert.equal(lowSeedResult.strategy, 'KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE');
  assert.equal(lowSeedResult.overrideReason, 'SEED_LOW_CONFIDENCE');
  assert.equal(lowSeedResult.items[0].id, 201);

  aiMediaClient.recommendMoodKnn = async () => {
    const err = new Error('AI unavailable');
    err.code = 'AI_MEDIA_UNAVAILABLE';
    throw err;
  };
  const aiDownResult = await service.recommendations({ mood: 'HAPPY_CHILL' }, {});
  assert.equal(aiDownResult.strategy, 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK');
  assert.equal(aiDownResult.overrideReason, 'AI_MEDIA_UNAVAILABLE');
  assert.equal(aiDownResult.items[0].id, 202);
});

test('returns MODEL_RELOAD_FAILED and AI_EMPTY_RANKING fallbacks and prefers trending_score_24h', async () => {
  repository.candidates = async () => [
    candidate(301, { title: 'Weekly Track', popularity_score: 10, trending_score_24h: 0, trending_score_7d: 50 }),
    candidate(302, { title: 'Daily Hot Track', popularity_score: 5, trending_score_24h: 80, trending_score_7d: 10 })
  ];

  aiMediaClient.recommendMoodKnn = async () => {
    const err = new Error('Model not loaded');
    err.statusCode = 409;
    err.code = 'MODEL_NOT_LOADED';
    throw err;
  };
  aiModelService.ensureActiveModelLoaded = async () => ({ loaded: false });

  const reloadFailed = await service.recommendations({ mood: 'HAPPY_CHILL' }, {});
  assert.equal(reloadFailed.strategy, 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK');
  assert.equal(reloadFailed.overrideReason, 'MODEL_RELOAD_FAILED');
  assert.deepEqual(reloadFailed.items.map((item) => item.id), [302, 301]);
  assert.equal(reloadFailed.items[0].recommendationScore, 80);

  aiModelService.ensureActiveModelLoaded = async () => {
    throw new Error('DB down');
  };
  const reloadThrew = await service.recommendations({ mood: 'HAPPY_CHILL' }, {});
  assert.equal(reloadThrew.strategy, 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK');
  assert.equal(reloadThrew.overrideReason, 'MODEL_RELOAD_FAILED');

  aiMediaClient.recommendMoodKnn = async () => ({ items: [] });
  const emptyRanking = await service.recommendations({ mood: 'HAPPY_CHILL' }, {});
  assert.equal(emptyRanking.strategy, 'KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK');
  assert.equal(emptyRanking.overrideReason, 'AI_EMPTY_RANKING');
  assert.equal(emptyRanking.items[0].id, 302);
});

test('caps limit and rejects spoofed gateway context headers', async () => {
  await assert.rejects(
    () => service.recommendations({ limit: 51 }, headers()),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => service.recommendations({}, { 'x-gateway-auth': 'true', 'x-user-id': '7', 'x-auth-context-secret': 'wrong' }),
    (error) => error.statusCode === 401 && error.code === 'UNAUTHORIZED'
  );
});

test('recordFeedback flags FLIP_SPAM, COOLDOWN_60S, and BURST_RATE anti-poisoning rules', async () => {
  mediaRepository.findPublicById = async () => candidate(70, { mood_label: 'ENERGETIC' });
  entitlementClient.getCurrentUserEntitlements = async () => ({ premium: false });

  const inserted = [];
  repository.insertFeedback = async (record) => {
    inserted.push(record);
    return {
      id: inserted.length,
      user_id: record.userId,
      media_item_id: record.mediaItemId,
      mood_context: record.moodContext,
      prompt_text: record.promptText,
      strategy_used: record.strategyUsed,
      feedback_type: record.feedbackType,
      is_poison_suspect: record.isPoisonSuspect,
      poison_reason: record.poisonReason,
      created_at: new Date().toISOString()
    };
  };

  const now = Date.parse('2026-12-14T12:00:00.000Z');
  repository.getRecentFeedbackActivity = async () => ({ lastSameMedia: null, lastMinuteCount: 0 });
  const clean = await service.recordFeedback(70, { feedback_type: 'LIKE', prompt_text: 'gym' }, headers(7), now);
  assert.equal(clean.feedback.isPoisonSuspect, false);
  assert.equal(clean.feedback.moodContext, 'ENERGETIC');

  repository.getRecentFeedbackActivity = async () => ({
    lastSameMedia: { feedback_type: 'LIKE', created_at: new Date(now - 1000).toISOString() },
    lastMinuteCount: 1
  });
  const flipSpam = await service.recordFeedback(70, { feedback_type: 'DISLIKE' }, headers(7), now);
  assert.equal(flipSpam.feedback.isPoisonSuspect, true);
  assert.equal(flipSpam.feedback.poisonReason, 'FLIP_SPAM');

  repository.getRecentFeedbackActivity = async () => ({
    lastSameMedia: { feedback_type: 'LIKE', created_at: new Date(now - 15000).toISOString() },
    lastMinuteCount: 1
  });
  const cooldown = await service.recordFeedback(70, { feedback_type: 'LIKE' }, headers(7), now);
  assert.equal(cooldown.feedback.isPoisonSuspect, true);
  assert.equal(cooldown.feedback.poisonReason, 'COOLDOWN_60S');

  repository.getRecentFeedbackActivity = async () => ({ lastSameMedia: null, lastMinuteCount: 15 });
  const burst = await service.recordFeedback(70, { feedback_type: 'LIKE' }, headers(7), now);
  assert.equal(burst.feedback.isPoisonSuspect, true);
  assert.equal(burst.feedback.poisonReason, 'BURST_RATE');
});

test('uses only the authenticated user id for history and interactions', async () => {
  let historyUserId;
  let interactionUserId;
  repository.recentHistory = async (userId) => {
    historyUserId = userId;
    return [];
  };
  repository.userFeedbackSignals = async () => [];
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
