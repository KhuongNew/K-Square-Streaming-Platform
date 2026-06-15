const SOURCE_TYPES = ['MEDIA', 'ARTIST', 'ALBUM', 'PLAYLIST'];
const MEDIA_TYPES = ['AUDIO', 'VIDEO', 'PODCAST'];
const VISIBILITIES = ['PUBLIC', 'PRIVATE', 'UNLISTED'];
const STATUSES = ['DRAFT', 'PROCESSING', 'ACTIVE', 'DISABLED', 'DELETED'];
const ACCESS_TIERS = ['FREE', 'PREMIUM'];
const SEARCH_SORTS = ['relevance', 'popular', 'newest'];
const MAX_QUERY_LENGTH = 120;
const { normalizeSearchText } = require('../utils/searchText');

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function positiveInteger(value, field) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw createValidationError(`${field} must be a positive integer`);
  }
  return number;
}

function enumValue(value, field, allowed) {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : value;
  if (!allowed.includes(normalized)) {
    throw createValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return normalized;
}

function requiredString(value, field, maxLength) {
  if (typeof value !== 'string' || !value.trim()) {
    throw createValidationError(`${field} is required`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw createValidationError(`${field} must be ${maxLength} characters or fewer`);
  }
  return normalized;
}

function optionalString(value, field, maxLength) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw createValidationError(`${field} must be a string`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw createValidationError(`${field} must be ${maxLength} characters or fewer`);
  }
  return normalized || null;
}

function normalizeQueryText(value, field, maxLength) {
  const normalized = optionalString(value, field, maxLength);
  if (!normalized) {
    return null;
  }
  return normalized.replace(/\s+/g, ' ');
}

function stringArray(value, field, maxItems, maxItemLength) {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.length > maxItems) {
    throw createValidationError(`${field} must be an array with at most ${maxItems} items`);
  }

  const normalized = value.map((item) => {
    if (typeof item !== 'string' || !item.trim() || item.trim().length > maxItemLength) {
      throw createValidationError(
        `${field} items must be non-empty strings up to ${maxItemLength} characters`
      );
    }
    return item.trim();
  });

  return [...new Set(normalized)];
}

function validateSearchQuery(query = {}) {
  const q = normalizeQueryText(query.q, 'q', MAX_QUERY_LENGTH);
  const requestedTypes = query.types === undefined
    ? [query.type === undefined ? 'MEDIA' : enumValue(query.type, 'type', SOURCE_TYPES)]
    : String(query.types).split(',').map((value) => enumValue(value, 'types', SOURCE_TYPES));
  const types = [...new Set(requestedTypes)];
  const mediaType = query.mediaType === undefined
    ? null
    : enumValue(query.mediaType, 'mediaType', MEDIA_TYPES);
  const accessTier = query.accessTier === undefined
    ? null
    : enumValue(query.accessTier, 'accessTier', ACCESS_TIERS);
  const artist = normalizeQueryText(query.artist, 'artist', 255);
  const album = normalizeQueryText(query.album, 'album', 255);
  const genre = normalizeQueryText(query.genre, 'genre', 100);
  const sort = query.sort === undefined
    ? 'relevance'
    : String(query.sort).trim().toLowerCase();
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);

  if (!SEARCH_SORTS.includes(sort)) {
    throw createValidationError(`sort must be one of: ${SEARCH_SORTS.join(', ')}`);
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw createValidationError('limit must be an integer between 1 and 100');
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw createValidationError('offset must be a non-negative integer');
  }

  return {
    q,
    normalizedQuery: q ? normalizeSearchText(q) : null,
    type: types[0],
    types,
    mediaType,
    accessTier,
    artist,
    album,
    genre,
    sort,
    limit,
    offset
  };
}

function validateCatalogDocument(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }
  const entityType = enumValue(payload.entityType, 'entityType', ['ARTIST', 'ALBUM']);
  const popularityScore = Number(payload.popularityScore || 0);
  if (!Number.isFinite(popularityScore) || popularityScore < 0) {
    throw createValidationError('popularityScore must be a non-negative number');
  }
  return {
    entityType,
    id: positiveInteger(payload.id, 'id'),
    title: requiredString(payload.title, 'title', 255),
    slug: requiredString(payload.slug, 'slug', 180).toLowerCase(),
    description: optionalString(payload.description, 'description', 5000),
    artistNames: stringArray(payload.artistNames, 'artistNames', 50, 255),
    albumName: optionalString(payload.albumName, 'albumName', 255),
    coverUrl: optionalString(payload.coverUrl, 'coverUrl', 2048),
    status: enumValue(payload.status || 'ACTIVE', 'status', ['ACTIVE', 'DRAFT', 'INACTIVE']),
    popularityScore
  };
}
function validateCatalogPrune(payload) {
  if (!payload || !Array.isArray(payload.activeIds) || payload.activeIds.length > 5000) {
    throw createValidationError('activeIds must be an array with at most 5000 ids');
  }
  const entityType = enumValue(payload.entityType, 'entityType', ['ARTIST', 'ALBUM']);
  const activeIds = payload.activeIds.map((value) => positiveInteger(value, 'activeId'));
  if (new Set(activeIds).size !== activeIds.length) {
    throw createValidationError('activeIds must not contain duplicates');
  }
  return { entityType, activeIds };
}

function validateSuggestionsQuery(query = {}) {
  const q = normalizeQueryText(query.q, 'q', MAX_QUERY_LENGTH);
  const limit = query.limit === undefined ? 10 : Number(query.limit);

  if (!q) {
    throw createValidationError('q must contain at least 1 character');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) {
    throw createValidationError('limit must be an integer between 1 and 20');
  }

  return { q, normalizedQuery: normalizeSearchText(q), limit };
}

function validateIndexMediaPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }

  const popularityScore = payload.popularityScore === undefined
    ? 0
    : Number(payload.popularityScore);
  if (!Number.isFinite(popularityScore) || popularityScore < 0) {
    throw createValidationError('popularityScore must be a non-negative number');
  }

  return {
    mediaItemId: positiveInteger(payload.mediaItemId, 'mediaItemId'),
    title: requiredString(payload.title, 'title', 255),
    slug: requiredString(payload.slug, 'slug', 180).toLowerCase(),
    description: optionalString(payload.description, 'description', 5000),
    artistNames: stringArray(payload.artistNames, 'artistNames', 50, 255),
    albumName: optionalString(payload.albumName, 'albumName', 255),
    genreNames: stringArray(payload.genreNames, 'genreNames', 50, 100),
    mediaType: enumValue(payload.mediaType, 'mediaType', MEDIA_TYPES),
    visibility: enumValue(payload.visibility || 'PUBLIC', 'visibility', VISIBILITIES),
    status: enumValue(payload.status || 'ACTIVE', 'status', STATUSES),
    accessTier: enumValue(payload.accessTier || 'FREE', 'accessTier', ACCESS_TIERS),
    coverUrl: optionalString(payload.coverUrl, 'coverUrl', 2048),
    popularityScore
  };
}

function validatePopularityBatch(payload) {
  if (!payload || !Array.isArray(payload.metrics)) {
    throw createValidationError('metrics must be an array');
  }
  if (payload.metrics.length > 500) {
    throw createValidationError('metrics must contain at most 500 items');
  }
  const seen = new Set();
  return payload.metrics.map((metric) => {
    const mediaItemId = positiveInteger(metric?.mediaItemId, 'mediaItemId');
    const popularityScore = Number(metric?.popularityScore);
    if (!Number.isFinite(popularityScore) || popularityScore < 0) {
      throw createValidationError('popularityScore must be a non-negative number');
    }
    if (seen.has(mediaItemId)) {
      throw createValidationError('metrics must not contain duplicate mediaItemId values');
    }
    seen.add(mediaItemId);
    return {
      mediaItemId,
      popularityScore: Number(popularityScore.toFixed(6))
    };
  });
}

module.exports = {
  validateMediaId: (value) => positiveInteger(value, 'mediaId'),
  validateSearchQuery,
  validateSuggestionsQuery,
  validateIndexMediaPayload,
  validateCatalogDocument,
  validateCatalogPrune,
  validatePopularityBatch
};
