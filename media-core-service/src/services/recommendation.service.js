const mediaRepository = require('../repositories/media.repository');
const recommendationRepository = require('../repositories/recommendation.repository');
const entitlementClient = require('../clients/entitlement.client');
const {
  validateLimit,
  validateInteraction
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

function trustedUser(headers) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const id = Number(headers['x-user-id']);
  const trusted = headers['x-gateway-auth'] === 'true'
    && headers['x-auth-context-secret'] === expected;
  if (!trusted || !Number.isSafeInteger(id) || id <= 0) {
    throw httpError(401, 'Authentication required', 'UNAUTHORIZED');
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

function csvNumbers(value) {
  if (!value) return [];
  return String(value).split(',').map(Number).filter(Number.isSafeInteger);
}

function csvNames(value) {
  if (!value) return [];
  return String(value).split('||').filter(Boolean);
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

function publicItem(row, score, reasons) {
  const artistIds = csvNumbers(row.artist_ids);
  const artistNames = csvNames(row.artist_names);
  const genreIds = csvNumbers(row.genre_ids);
  const genreNames = csvNames(row.genre_names);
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
    recommendationScore: score,
    reasons
  };
}

async function premiumAllowed(user) {
  if (user.roles.includes('ADMIN') || user.roles.includes('PREMIUM')) return true;
  try {
    const entitlement = await entitlementClient.getCurrentUserEntitlements(user);
    return Boolean(entitlement.premium);
  } catch (error) {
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

async function recommendations(query, headers) {
  const user = trustedUser(headers);
  const limit = validateLimit(query.limit);
  const history = await recommendationRepository.recentHistory(user.id);
  const hasHistory = history.length > 0;
  const candidateLimit = Math.min(
    MAX_CANDIDATE_POOL,
    Math.max(MIN_CANDIDATE_POOL, limit * CANDIDATE_MULTIPLIER)
  );
  const access = await premiumAllowed(user);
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

  if (!hasHistory) {
    return {
      strategy: 'COLD_START',
      items: eligibleCandidates.slice(0, limit).map((item) => (
        publicItem(item, 0, ['COLD_START_RECENT_CATALOG'])
      )),
      pagination: { limit, count: Math.min(eligibleCandidates.length, limit) }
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
    strategy: 'PERSONALIZED',
    items: ranked.slice(0, limit).map(({ item, score, reasons }) => (
      publicItem(item, score, reasons)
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

module.exports = {
  recommendations,
  recordInteraction,
  buildProfile,
  scoreCandidate
};
