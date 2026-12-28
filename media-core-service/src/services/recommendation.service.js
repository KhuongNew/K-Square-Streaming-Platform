const mediaRepository = require('../repositories/media.repository');
const recommendationRepository = require('../repositories/recommendation.repository');
const entitlementClient = require('../clients/entitlement.client');
const aiMediaClient = require('../clients/aiMedia.client');
const aiModelService = require('./aiModel.service');
const {
  MOOD_CONFIDENCE_THRESHOLD,
  STRATEGIES,
  ANTI_POISONING,
  decodeMoodPrompt
} = require('../constants/smartMood.constants');
const {
  validateRecommendationQuery,
  validateInteraction,
  validateFeedback
} = require('../validators/recommendation.validator');
const { validateId } = require('../validators/media.validator');

const CANDIDATE_MULTIPLIER = 10;
const MIN_CANDIDATE_POOL = 50;
const MAX_CANDIDATE_POOL = 300;

function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function parseTrustedContext(headers = {}) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const id = Number(headers['x-user-id']);
  const trusted = headers['x-gateway-auth'] === 'true'
    && headers['x-auth-context-secret'] === expected;
  if (!trusted || !Number.isSafeInteger(id) || id <= 0) {
    return null;
  }
  return {
    id,
    email: String(headers['x-user-email'] || ''),
    roles: String(headers['x-user-roles'] || '')
      .split(',')
      .map((role) => role.trim().toUpperCase())
      .filter(Boolean)
  };
}

function trustedUser(headers) {
  const user = parseTrustedContext(headers);
  if (!user) {
    throw httpError(401, 'Authentication required', 'UNAUTHORIZED');
  }
  return user;
}

function optionalTrustedUser(headers = {}) {
  const hasAuthHeader = headers['x-gateway-auth'] !== undefined
    || headers['x-user-id'] !== undefined
    || headers['x-auth-context-secret'] !== undefined;
  if (!hasAuthHeader) {
    return null;
  }
  return trustedUser(headers);
}

function csvNumbers(value) {
  if (!value) return [];
  return String(value).split(',').map(Number).filter(Number.isSafeInteger);
}

function csvNames(value) {
  if (!value) return [];
  return String(value).split('||').filter(Boolean);
}

function parseFeaturesVector(value) {
  if (value === null || value === undefined) return null;
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (Array.isArray(parsed)) {
    const nums = parsed.map(Number);
    return nums.length > 0 && nums.every(Number.isFinite) ? nums : null;
  }
  if (parsed && typeof parsed === 'object') {
    const nums = Object.values(parsed).map(Number);
    return nums.length > 0 && nums.every(Number.isFinite) ? nums : null;
  }
  return null;
}

function addWeight(map, key, weight) {
  if (key === null || key === undefined || key === '') return;
  map.set(String(key), (map.get(String(key)) || 0) + weight);
}

function normalizedWeights(map) {
  const maximum = Math.max(0, ...map.values());
  if (!maximum) return new Map();
  return new Map([...map.entries()].map(([key, value]) => [key, value / maximum]));
}

function buildProfile(history, now = Date.now()) {
  const perMedia = new Map();
  for (const row of history) {
    const ageDays = Math.max(0, (now - new Date(row.played_at).getTime()) / 86400000);
    const recency = 0.5 ** (ageDays / 30);
    const duration = Number(row.duration_seconds || 0);
    const progress = Number(row.progress_seconds || 0);
    const ratio = duration > 0 ? Math.min(1, progress / duration) : 0;
    const engagement = 1 + (row.completed ? 2 : ratio >= 0.5 ? 1 : ratio >= 0.2 ? 0.5 : 0);
    const mediaId = Number(row.media_item_id);
    const existing = perMedia.get(mediaId) || {
      weight: 0,
      mediaType: row.media_type,
      artistIds: csvNumbers(row.artist_ids),
      genreIds: csvNumbers(row.genre_ids)
    };
    existing.weight = Math.min(5, existing.weight + (engagement * recency));
    perMedia.set(mediaId, existing);
  }

  const artists = new Map();
  const genres = new Map();
  const mediaTypes = new Map();
  for (const item of perMedia.values()) {
    addWeight(mediaTypes, item.mediaType, item.weight);
    item.artistIds.forEach((id) => addWeight(artists, id, item.weight));
    item.genreIds.forEach((id) => addWeight(genres, id, item.weight));
  }
  return {
    artists: normalizedWeights(artists),
    genres: normalizedWeights(genres),
    mediaTypes: normalizedWeights(mediaTypes)
  };
}

function catalogDate(item) {
  return new Date(item.release_date || item.created_at || 0).getTime();
}

function scoreCandidate(item, profile) {
  const artistScore = csvNumbers(item.artist_ids)
    .reduce((sum, id) => sum + (profile.artists.get(String(id)) || 0), 0);
  const genreScore = csvNumbers(item.genre_ids)
    .reduce((sum, id) => sum + (profile.genres.get(String(id)) || 0), 0);
  const typeScore = profile.mediaTypes.get(String(item.media_type)) || 0;
  const reasons = [];
  if (artistScore > 0) reasons.push('PREFERRED_ARTIST');
  if (genreScore > 0) reasons.push('PREFERRED_GENRE');
  if (typeScore > 0) reasons.push('PREFERRED_MEDIA_TYPE');
  return {
    score: Number(((artistScore * 18) + (genreScore * 14) + (typeScore * 5)).toFixed(4)),
    reasons: reasons.length ? reasons : ['PROFILE_DISCOVERY']
  };
}

function popularityValue(item) {
  const popularity = Number(item.popularity_score || 0);
  const trending = Number(item.trending_score_24h || item.trending_score_7d || 0);
  const plays = Number(item.play_count || 0);
  return { popularity, trending, plays };
}

function compareCatalogMetrics(left, right, { preferTrending = false } = {}) {
  const l = popularityValue(left);
  const r = popularityValue(right);
  const primary = preferTrending ? (r.trending - l.trending) : (r.popularity - l.popularity);
  const secondary = preferTrending ? (r.popularity - l.popularity) : (r.trending - l.trending);
  return primary
    || secondary
    || (r.plays - l.plays)
    || (catalogDate(right) - catalogDate(left))
    || (Number(right.id) - Number(left.id));
}

function publicItem(row, score, reasons, extras = {}) {
  const artistIds = csvNumbers(row.artist_ids);
  const artistNames = csvNames(row.artist_names);
  const genreIds = csvNumbers(row.genre_ids);
  const genreNames = csvNames(row.genre_names);
  const moodConfidence = row.mood_confidence === null || row.mood_confidence === undefined
    ? null
    : Number(row.mood_confidence);
  return {
    id: Number(row.id),
    title: row.title,
    slug: row.slug,
    description: row.description,
    media_type: row.media_type,
    mood_label: row.mood_label || null,
    mood_confidence: moodConfidence,
    mood_model_version: row.mood_model_version || null,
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
    recommendationScore: score,
    similarity_score: extras.similarityScore ?? null,
    explanation: extras.explanation || null,
    reasons
  };
}

async function premiumAllowed(user) {
  if (!user) return false;
  if (user.roles.includes('ADMIN') || user.roles.includes('PREMIUM')) return true;
  try {
    const entitlement = await entitlementClient.getCurrentUserEntitlements(user);
    return Boolean(entitlement.premium);
  } catch {
    return false;
  }
}

async function requireMediaAccess(mediaItem, user) {
  if (mediaItem.access_tier !== 'PREMIUM') return;
  if (user.roles.includes('ADMIN') || user.roles.includes('PREMIUM')) return;
  let entitlement;
  try {
    entitlement = await entitlementClient.getCurrentUserEntitlements(user);
  } catch (error) {
    throw httpError(
      503,
      'Premium entitlement could not be verified',
      error.code || 'ENTITLEMENT_CHECK_FAILED'
    );
  }
  if (!entitlement.premium) {
    throw httpError(403, 'Premium access required', 'PREMIUM_ACCESS_REQUIRED');
  }
}

function rankFallbackByAffinityAndPopularity(candidates, { seedMedia = null, prompt = null } = {}) {
  const seedArtists = new Set(csvNumbers(seedMedia?.artist_ids));
  const seedGenres = new Set(csvNumbers(seedMedia?.genre_ids));
  const promptTerms = prompt
    ? String(prompt).toLowerCase().split(/\s+/).filter((token) => token.length >= 2)
    : [];

  return [...candidates].map((item) => {
    let affinity = 0;
    if (seedMedia) {
      for (const id of csvNumbers(item.artist_ids)) {
        if (seedArtists.has(id)) affinity += 20;
      }
      for (const id of csvNumbers(item.genre_ids)) {
        if (seedGenres.has(id)) affinity += 15;
      }
    }
    if (promptTerms.length) {
      const haystack = [item.title, item.artist_names, item.genre_names]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      for (const term of promptTerms) {
        if (haystack.includes(term)) affinity += 10;
      }
    }
    return { item, affinity };
  }).sort((left, right) => (
    (right.affinity - left.affinity)
    || compareCatalogMetrics(left.item, right.item)
  )).map(({ item }) => item);
}

async function callKnnWithAutoReload(payload) {
  try {
    return await aiMediaClient.recommendMoodKnn(payload);
  } catch (error) {
    if (!aiMediaClient.isModelNotLoadedError(error)) {
      throw error;
    }
    let reloaded;
    try {
      reloaded = await aiModelService.ensureActiveModelLoaded();
    } catch (reloadError) {
      throw httpError(
        503,
        reloadError.message || 'Failed to auto-reload active AI model',
        'MODEL_RELOAD_FAILED'
      );
    }
    if (!reloaded?.loaded) {
      throw httpError(503, 'Active AI model could not be reloaded into RAM', 'MODEL_RELOAD_FAILED');
    }
    return aiMediaClient.recommendMoodKnn(payload);
  }
}

async function handleProactiveRecommendations({
  eligibleCandidates,
  limit,
  mood,
  seedMediaId,
  prompt
}) {
  const decodedPrompt = decodeMoodPrompt(prompt);
  let seedMedia = null;
  if (seedMediaId) {
    seedMedia = await recommendationRepository.findSeedMediaById(seedMediaId);
    if (!seedMedia) {
      throw httpError(404, 'Seed media item not found', 'MEDIA_NOT_FOUND');
    }
  }

  const candidatePool = seedMedia
    ? eligibleCandidates.filter((item) => Number(item.id) !== Number(seedMedia.id))
    : eligibleCandidates;

  const seedFeatures = parseFeaturesVector(seedMedia?.audio_features_json);
  const seedConfidence = seedMedia ? Number(seedMedia.mood_confidence || 0) : 0;
  const effectiveMood = mood
    || (decodedPrompt.matched ? decodedPrompt.targetMood : null)
    || (seedMedia && seedConfidence >= MOOD_CONFIDENCE_THRESHOLD ? seedMedia.mood_label : null);

  if (prompt && !mood && !seedMediaId && !decodedPrompt.matched) {
    const fallbackItems = rankFallbackByAffinityAndPopularity(candidatePool, { prompt }).slice(0, limit);
    return {
      strategy: STRATEGIES.KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE,
      targetMood: null,
      overrideReason: 'UNMATCHED_PROMPT',
      items: fallbackItems.map((item) => publicItem(
        item,
        Number(item.popularity_score || item.play_count || 0),
        ['KNOWLEDGE_OVERRIDE_UNMATCHED_PROMPT'],
        { explanation: 'Chưa khớp từ khóa tâm trạng; hiển thị bài phổ biến phù hợp nhất.' }
      )),
      pagination: { limit, count: fallbackItems.length }
    };
  }

  if (seedMedia && (!seedFeatures || seedConfidence < MOOD_CONFIDENCE_THRESHOLD)) {
    const fallbackItems = rankFallbackByAffinityAndPopularity(candidatePool, { seedMedia }).slice(0, limit);
    return {
      strategy: STRATEGIES.KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE,
      targetMood: effectiveMood,
      overrideReason: 'SEED_LOW_CONFIDENCE',
      items: fallbackItems.map((item) => publicItem(
        item,
        Number(item.popularity_score || item.play_count || 0),
        ['KNOWLEDGE_OVERRIDE_SAME_ARTIST_GENRE'],
        { explanation: 'Độ tin cậy AI của bài gốc thấp; gợi ý bài phổ biến cùng nghệ sĩ/thể loại.' }
      )),
      pagination: { limit, count: fallbackItems.length }
    };
  }

  const aiReadyCandidates = candidatePool.filter((item) => {
    const features = parseFeaturesVector(item.audio_features_json);
    const confidence = Number(item.mood_confidence || 0);
    if (!features || confidence < MOOD_CONFIDENCE_THRESHOLD) return false;
    if (effectiveMood && !seedMedia && item.mood_label !== effectiveMood) return false;
    return true;
  });

  if (!aiReadyCandidates.length) {
    const fallbackItems = rankFallbackByAffinityAndPopularity(candidatePool, { seedMedia, prompt }).slice(0, limit);
    return {
      strategy: STRATEGIES.KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE,
      targetMood: effectiveMood,
      overrideReason: 'NO_HIGH_CONFIDENCE_CANDIDATES',
      items: fallbackItems.map((item) => publicItem(
        item,
        Number(item.popularity_score || item.play_count || 0),
        ['KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE'],
        { explanation: 'Chưa đủ bài đạt ngưỡng tin cậy AI >= 0.60; hiển thị bài phổ biến cùng gu.' }
      )),
      pagination: { limit, count: fallbackItems.length }
    };
  }

  try {
    const knnPayload = {
      target_mood: effectiveMood,
      seed_features: seedFeatures,
      prompt: prompt || null,
      limit,
      candidates: aiReadyCandidates.map((item) => ({
        media_id: Number(item.id),
        mood_label: item.mood_label,
        mood_confidence: Number(item.mood_confidence),
        audio_features: parseFeaturesVector(item.audio_features_json)
      }))
    };
    const knnResponse = await callKnnWithAutoReload(knnPayload);
    const rankedRefs = Array.isArray(knnResponse?.items)
      ? knnResponse.items
      : Array.isArray(knnResponse?.recommendations)
        ? knnResponse.recommendations
        : [];
    const candidateById = new Map(aiReadyCandidates.map((item) => [Number(item.id), item]));
    const mappedItems = [];
    for (const ref of rankedRefs) {
      const row = candidateById.get(Number(ref.media_id ?? ref.id));
      if (!row) continue;
      const similarity = ref.similarity_score === undefined || ref.similarity_score === null
        ? null
        : Number(Number(ref.similarity_score).toFixed(2));
      const score = similarity ?? Number((Number(row.mood_confidence || 0) * 100).toFixed(2));
      const reasons = [
        effectiveMood ? `MOOD_${effectiveMood}` : 'AI_MOOD_MATCH',
        seedFeatures ? 'KNN_EUCLIDEAN_SIMILARITY' : 'PROMPT_OR_MOOD_FILTER'
      ];
      const explanation = seedMedia
        ? `Tương đồng âm thanh kNN (${similarity ?? '--'}%) với "${seedMedia.title}"`
        : `Phù hợp tâm trạng ${row.mood_label} (độ tin cậy ${Math.round(Number(row.mood_confidence) * 100)}%)`;
      mappedItems.push(publicItem(row, score, reasons, { similarityScore: similarity, explanation }));
      if (mappedItems.length >= limit) break;
    }

    if (!mappedItems.length) {
      throw httpError(502, 'AI service returned empty kNN ranking', 'AI_EMPTY_RANKING');
    }

    return {
      strategy: STRATEGIES.AI_PROACTIVE_KNN,
      targetMood: effectiveMood,
      overrideReason: null,
      items: mappedItems,
      pagination: { limit, count: mappedItems.length }
    };
  } catch (error) {
    const fallbackItems = [...candidatePool]
      .sort((left, right) => compareCatalogMetrics(left, right, { preferTrending: true }))
      .slice(0, limit);
    return {
      strategy: STRATEGIES.KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK,
      targetMood: effectiveMood,
      overrideReason: error.code || 'AI_MEDIA_UNAVAILABLE',
      items: fallbackItems.map((item) => publicItem(
        item,
        Number(item.trending_score_24h || item.trending_score_7d || item.popularity_score || item.play_count || 0),
        ['KNOWLEDGE_OVERRIDE_TRENDING_FALLBACK'],
        { explanation: 'Dịch vụ AI đang bận hoặc chưa nạp model; hiển thị danh sách thịnh hành.' }
      )),
      pagination: { limit, count: fallbackItems.length }
    };
  }
}

async function recommendations(query, headers) {
  const { limit, mood, seedMediaId, prompt } = validateRecommendationQuery(query);
  const user = optionalTrustedUser(headers);
  const access = await premiumAllowed(user);
  const candidateLimit = Math.min(
    MAX_CANDIDATE_POOL,
    Math.max(MIN_CANDIDATE_POOL, limit * CANDIDATE_MULTIPLIER)
  );

  const isProactive = Boolean(mood || seedMediaId || prompt);
  const history = user && !isProactive
    ? await recommendationRepository.recentHistory(user.id)
    : [];
  const hasHistory = history.length > 0;
  const excluded = hasHistory
    ? [...new Set(history.map((row) => Number(row.media_item_id)))].slice(0, 50)
    : [];

  const candidates = await recommendationRepository.candidates({
    limit: candidateLimit,
    premiumAllowed: access,
    excludeMediaIds: excluded
  });
  const eligibleCandidates = candidates.filter((item) => (
    item.status === 'ACTIVE'
    && item.visibility === 'PUBLIC'
    && (access || item.access_tier === 'FREE')
  ));

  if (isProactive) {
    return handleProactiveRecommendations({
      eligibleCandidates,
      limit,
      mood,
      seedMediaId,
      prompt
    });
  }

  if (!user || !hasHistory) {
    const coldStartItems = [...eligibleCandidates]
      .sort((left, right) => compareCatalogMetrics(left, right))
      .slice(0, limit);
    return {
      strategy: STRATEGIES.KNOWLEDGE_OVERRIDE_COLD_START,
      targetMood: null,
      overrideReason: user ? 'NO_PLAY_HISTORY' : 'GUEST_COLD_START',
      items: coldStartItems.map((item) => publicItem(
        item,
        Number(item.popularity_score || item.play_count || 0),
        ['COLD_START_POPULAR_CATALOG'],
        { explanation: 'Người dùng mới chưa có lịch sử; áp dụng Ghi đè tri thức danh sách phổ biến.' }
      )),
      pagination: { limit, count: coldStartItems.length }
    };
  }

  const profile = buildProfile(history);
  const ranked = eligibleCandidates.map((item) => ({
    item,
    ...scoreCandidate(item, profile)
  })).sort((left, right) => (
    right.score - left.score
    || catalogDate(right.item) - catalogDate(left.item)
    || Number(right.item.id) - Number(left.item.id)
  ));

  return {
    strategy: STRATEGIES.PERSONALIZED,
    targetMood: null,
    overrideReason: null,
    items: ranked.slice(0, limit).map(({ item, score, reasons }) => publicItem(
      item,
      score,
      reasons,
      { explanation: 'Gợi ý cá nhân hóa từ lịch sử nghe gần đây.' }
    )),
    pagination: { limit, count: Math.min(ranked.length, limit) }
  };
}

async function recordInteraction(mediaIdValue, payload, headers) {
  const user = trustedUser(headers);
  const mediaId = validateId(mediaIdValue);
  const mediaItem = await mediaRepository.findPublicById(mediaId);
  if (!mediaItem) {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  await requireMediaAccess(mediaItem, user);
  const interaction = validateInteraction(payload);
  const saved = await recommendationRepository.upsertInteraction(
    user.id,
    mediaId,
    interaction
  );
  return {
    interaction: {
      id: Number(saved.id),
      mediaId: Number(saved.media_item_id),
      eventType: interaction.eventType,
      progressSeconds: saved.progress_seconds,
      durationSeconds: saved.duration_seconds,
      completed: Boolean(saved.completed),
      sessionId: saved.session_id,
      playedAt: saved.played_at
    }
  };
}

function detectPoisonSuspect(activity, feedbackType, nowMs = Date.now()) {
  if (activity?.lastSameMedia) {
    const lastMs = new Date(activity.lastSameMedia.created_at).getTime();
    const diffMs = Number.isFinite(lastMs) ? Math.max(0, nowMs - lastMs) : Number.POSITIVE_INFINITY;
    if (
      activity.lastSameMedia.feedback_type !== feedbackType
      && diffMs < ANTI_POISONING.FLIP_SPAM_SECONDS * 1000
    ) {
      return { isPoisonSuspect: true, poisonReason: 'FLIP_SPAM' };
    }
    if (diffMs < ANTI_POISONING.COOLDOWN_SECONDS * 1000) {
      return { isPoisonSuspect: true, poisonReason: 'COOLDOWN_60S' };
    }
  }
  if (Number(activity?.lastMinuteCount || 0) >= ANTI_POISONING.BURST_MAX_PER_MINUTE) {
    return { isPoisonSuspect: true, poisonReason: 'BURST_RATE' };
  }
  return { isPoisonSuspect: false, poisonReason: null };
}

async function recordFeedback(mediaIdValue, payload, headers, nowMs = Date.now()) {
  const user = trustedUser(headers);
  const mediaId = validateId(mediaIdValue);
  const mediaItem = await mediaRepository.findPublicById(mediaId);
  if (!mediaItem) {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  await requireMediaAccess(mediaItem, user);
  const feedback = validateFeedback(payload);
  const activity = await recommendationRepository.getRecentFeedbackActivity(user.id, mediaId);
  const { isPoisonSuspect, poisonReason } = detectPoisonSuspect(activity, feedback.feedbackType, nowMs);

  const saved = await recommendationRepository.insertFeedback({
    userId: user.id,
    mediaItemId: mediaId,
    moodContext: feedback.moodContext || mediaItem.mood_label || null,
    promptText: feedback.promptText,
    strategyUsed: feedback.strategyUsed,
    feedbackType: feedback.feedbackType,
    isPoisonSuspect,
    poisonReason
  });

  return {
    feedback: {
      id: Number(saved.id),
      mediaId: Number(saved.media_item_id),
      moodContext: saved.mood_context,
      promptText: saved.prompt_text,
      strategyUsed: saved.strategy_used,
      feedbackType: saved.feedback_type,
      isPoisonSuspect: Boolean(saved.is_poison_suspect),
      poisonReason: saved.poison_reason || null,
      createdAt: saved.created_at
    }
  };
}

module.exports = {
  buildProfile,
  scoreCandidate,
  detectPoisonSuspect,
  recommendations,
  recordInteraction,
  recordFeedback
};
