const MEDIA_TYPES = ['AUDIO', 'VIDEO', 'PODCAST'];
const VISIBILITIES = ['PUBLIC', 'PRIVATE', 'UNLISTED'];
const STATUSES = ['DRAFT', 'PROCESSING', 'ACTIVE', 'DISABLED'];
const ACCESS_TIERS = ['FREE', 'PREMIUM'];

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function assertObject(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }
}

function normalizeEnum(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function optionalString(value, field, maxLength) {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw createValidationError(`${field} must be ${maxLength} characters or fewer`);
  }
  return value.trim();
}

function optionalPositiveNumber(value, field) {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === '') {
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw createValidationError(`${field} must be a non-negative number`);
  }
  return number;
}

function optionalPositiveId(value, field) {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === '') {
    return null;
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError(`${field} must be a positive integer`);
  }
  return id;
}

function optionalDate(value, field) {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw createValidationError(`${field} must use YYYY-MM-DD format`);
  }
  return value;
}

function enumValue(value, field, allowed) {
  const normalized = normalizeEnum(value);
  if (!allowed.includes(normalized)) {
    throw createValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return normalized;
}

function validateId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError('Media id must be a positive integer');
  }
  return id;
}

function validateListQuery(query = {}) {
  const type = query.type ? enumValue(query.type, 'type', MEDIA_TYPES) : null;
  const normalizedQuery = query.q === undefined ? '' : String(query.q).trim();
  const q = normalizedQuery ? normalizedQuery.slice(0, 200) : null;
  const normalizedGenre = query.genre === undefined ? '' : String(query.genre).trim();
  const genre = normalizedGenre ? normalizedGenre.slice(0, 100) : null;
  const accessTier = query.accessTier ? enumValue(query.accessTier, 'accessTier', ACCESS_TIERS) : null;
  const rawSort = query.sort === undefined ? '' : String(query.sort).trim().toLowerCase();
  const sort = ['newest', 'popular', 'trending'].includes(rawSort) ? rawSort : null;
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);

  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw createValidationError('limit must be an integer between 1 and 100');
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw createValidationError('offset must be a non-negative integer');
  }

  return { type, q, genre, accessTier, sort, limit, offset };
}

function validateCreatePayload(payload) {
  assertObject(payload);

  const title = optionalString(payload.title, 'title', 255);
  if (!title) {
    throw createValidationError('title is required');
  }

  if (!payload.mediaType) {
    throw createValidationError('mediaType is required');
  }

  return {
    title,
    slug: optionalString(payload.slug, 'slug', 180),
    description: optionalString(payload.description, 'description', 2000) ?? null,
    mediaType: enumValue(payload.mediaType, 'mediaType', MEDIA_TYPES),
    albumId: optionalPositiveId(payload.albumId, 'albumId') ?? null,
    coverUrl: optionalString(payload.coverUrl, 'coverUrl', 2048) ?? null,
    durationSeconds: optionalPositiveNumber(payload.durationSeconds, 'durationSeconds') ?? null,
    releaseDate: optionalDate(payload.releaseDate, 'releaseDate') ?? null,
    visibility: payload.visibility
      ? enumValue(payload.visibility, 'visibility', VISIBILITIES)
      : 'PUBLIC',
    status: payload.status ? enumValue(payload.status, 'status', STATUSES) : 'ACTIVE',
    accessTier: payload.accessTier
      ? enumValue(payload.accessTier, 'accessTier', ACCESS_TIERS)
      : 'FREE',
    createdByUserId: optionalPositiveId(payload.createdByUserId, 'createdByUserId') ?? null
  };
}

function validateUpdatePayload(payload) {
  assertObject(payload);

  const value = {};
  const setters = {
    title: () => {
      const title = optionalString(payload.title, 'title', 255);
      if (!title) {
        throw createValidationError('title cannot be empty');
      }
      return title;
    },
    slug: () => {
      const slug = optionalString(payload.slug, 'slug', 180);
      if (!slug) {
        throw createValidationError('slug cannot be empty');
      }
      return slug.toLowerCase();
    },
    description: () => optionalString(payload.description, 'description', 2000),
    mediaType: () => enumValue(payload.mediaType, 'mediaType', MEDIA_TYPES),
    albumId: () => optionalPositiveId(payload.albumId, 'albumId'),
    coverUrl: () => optionalString(payload.coverUrl, 'coverUrl', 2048),
    durationSeconds: () => optionalPositiveNumber(payload.durationSeconds, 'durationSeconds'),
    releaseDate: () => optionalDate(payload.releaseDate, 'releaseDate'),
    visibility: () => enumValue(payload.visibility, 'visibility', VISIBILITIES),
    status: () => enumValue(payload.status, 'status', STATUSES),
    accessTier: () => enumValue(payload.accessTier, 'accessTier', ACCESS_TIERS)
  };

  Object.keys(setters).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      value[key] = setters[key]();
    }
  });

  if (Object.keys(value).length === 0) {
    throw createValidationError('At least one updatable field is required');
  }

  return value;
}

module.exports = {
  validateId,
  validateListQuery,
  validateCreatePayload,
  validateUpdatePayload
};
