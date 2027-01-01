const { MOOD_LABELS } = require('../constants/smartMood.constants');

const MEDIA_TYPES = ['AUDIO', 'VIDEO', 'PODCAST'];
const VISIBILITIES = ['PUBLIC', 'PRIVATE', 'UNLISTED'];
const STATUSES = ['DRAFT', 'PROCESSING', 'ACTIVE', 'DISABLED', 'DELETED'];
const ACCESS_TIERS = ['FREE', 'PREMIUM'];

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw validationError('Request body must be a JSON object');
  }
}

function id(value, field = 'id', nullable = false) {
  if (nullable && (value === null || value === '')) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw validationError(`${field} must be a positive integer`);
  }
  return parsed;
}

function text(value, field, max, required = false) {
  if (value === undefined) return undefined;
  if (value === null || value === '') {
    if (required) throw validationError(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw validationError(`${field} must be a non-empty string up to ${max} characters`);
  }
  return value.trim();
}

function enumValue(value, field, allowed) {
  const normalized = String(value || '').trim().toUpperCase();
  if (!allowed.includes(normalized)) {
    throw validationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return normalized;
}

function date(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw validationError(`${field} must use YYYY-MM-DD format`);
  }
  return value;
}

function optionalPositiveNumber(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw validationError(`${field} must be a positive number`);
  }
  return Math.round(parsed);
}

function optionalPositiveInteger(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw validationError(`${field} must be a positive integer`);
  }
  return parsed;
}

function optionalNonNegativeInteger(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw validationError(`${field} must be a non-negative integer`);
  }
  return parsed;
}

function sortDirection(value) {
  if (value === undefined || value === null || value === '') return 'asc';
  const normalized = String(value).trim().toLowerCase();
  if (!['asc', 'desc'].includes(normalized)) {
    throw validationError('sortDir must be asc or desc');
  }
  return normalized;
}

function sortBy(value, field, allowed, defaultValue) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const normalized = String(value).trim();
  if (!allowed.includes(normalized)) {
    throw validationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return normalized;
}

function ids(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100) {
    throw validationError(`${field} must be an array with at most 100 ids`);
  }
  return [...new Set(value.map((item) => id(item, `${field} item`)))];
}

function pagination(query = {}) {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2000) {
    throw validationError('limit must be an integer between 1 and 2000');
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw validationError('offset must be a non-negative integer');
  }
  return {
    q: query.q ? String(query.q).trim().slice(0, 200) : null,
    limit,
    offset
  };
}

function validateMediaList(query) {
  return {
    ...pagination(query),
    status: query.status ? enumValue(query.status, 'status', STATUSES) : null,
    visibility: query.visibility
      ? enumValue(query.visibility, 'visibility', VISIBILITIES)
      : null,
    mediaType: query.mediaType
      ? enumValue(query.mediaType, 'mediaType', MEDIA_TYPES)
      : null,
    moodLabel: query.moodLabel
      ? enumValue(query.moodLabel, 'moodLabel', MOOD_LABELS)
      : null,
    accessTier: query.accessTier
      ? enumValue(query.accessTier, 'accessTier', ACCESS_TIERS)
      : null,
    albumId: query.albumId ? id(query.albumId, 'albumId') : null,
    artistId: query.artistId ? id(query.artistId, 'artistId') : null,
    sortBy: sortBy(query.sortBy, 'sortBy', ['title', 'createdAt', 'updatedAt', 'duration', 'playCount'], 'updatedAt'),
    sortDir: sortDirection(query.sortDir || 'desc')
  };
}

function validateAdminResourceList(query = {}, options = {}) {
  const filters = pagination(query);
  if (query.status !== undefined && query.status !== '' && options.statuses) {
    filters.status = enumValue(query.status, 'status', options.statuses);
  }
  if (query.artistId !== undefined && query.artistId !== '') {
    filters.artistId = id(query.artistId, 'artistId');
  }
  filters.sortBy = sortBy(query.sortBy, 'sortBy', options.sorts || [], options.defaultSort);
  filters.sortDir = sortDirection(query.sortDir || options.defaultSortDir || 'asc');
  for (const field of ['minTrackCount', 'maxTrackCount', 'minMediaCount', 'maxMediaCount', 'minAlbumCount', 'maxAlbumCount']) {
    if (query[field] !== undefined && query[field] !== '') {
      filters[field] = optionalNonNegativeInteger(query[field], field);
    }
  }
  return filters;
}

function validateMediaUpdate(payload) {
  object(payload);
  const result = {};
  const fields = {
    title: () => text(payload.title, 'title', 255, true),
    slug: () => text(payload.slug, 'slug', 180, true),
    description: () => text(payload.description, 'description', 2000),
    mediaType: () => enumValue(payload.mediaType, 'mediaType', MEDIA_TYPES),
    albumId: () => id(payload.albumId, 'albumId', true),
    coverUrl: () => text(payload.coverUrl, 'coverUrl', 2048),
    durationSeconds: () => optionalPositiveNumber(payload.durationSeconds, 'durationSeconds'),
    releaseDate: () => date(payload.releaseDate, 'releaseDate'),
    visibility: () => enumValue(payload.visibility, 'visibility', VISIBILITIES),
    status: () => enumValue(payload.status, 'status', STATUSES),
    accessTier: () => enumValue(payload.accessTier, 'accessTier', ACCESS_TIERS),
    trackNumber: () => optionalPositiveInteger(payload.trackNumber, 'trackNumber'),
    artistIds: () => ids(payload.artistIds, 'artistIds'),
    genreIds: () => ids(payload.genreIds, 'genreIds')
  };
  Object.keys(fields).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(payload, key)) result[key] = fields[key]();
  });
  if (!Object.keys(result).length) throw validationError('At least one updatable field is required');
  return result;
}

function validateStatePayload(payload, field, allowed) {
  object(payload);
  return enumValue(payload[field], field, allowed);
}

function validateArtistPayload(payload, partial = false) {
  object(payload);
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'name')) {
    result.name = text(payload.name, 'name', 255, true);
  }
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'slug')) {
    result.slug = text(payload.slug, 'slug', 180, true);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'biography')) {
    result.biography = text(payload.biography, 'biography', 5000);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'imageUrl')) {
    result.imageUrl = text(payload.imageUrl, 'imageUrl', 2048);
  }
  if (partial && !Object.keys(result).length) throw validationError('At least one updatable field is required');
  return result;
}

function validateAlbumPayload(payload, partial = false) {
  object(payload);
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'title')) {
    result.title = text(payload.title, 'title', 255, true);
  }
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'slug')) {
    result.slug = text(payload.slug, 'slug', 180, true);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'primaryArtistId')) {
    result.primaryArtistId = id(payload.primaryArtistId, 'primaryArtistId', true);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'description')) {
    result.description = text(payload.description, 'description', 5000);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'coverUrl')) {
    result.coverUrl = text(payload.coverUrl, 'coverUrl', 2048);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'releaseDate')) {
    result.releaseDate = date(payload.releaseDate, 'releaseDate');
  }
  if (partial && !Object.keys(result).length) throw validationError('At least one updatable field is required');
  return result;
}

function validateGenrePayload(payload, partial = false) {
  object(payload);
  const result = {};
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'name')) {
    result.name = text(payload.name, 'name', 100, true);
  }
  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'slug')) {
    result.slug = text(payload.slug, 'slug', 100, true);
  }
  if (partial && !Object.keys(result).length) throw validationError('At least one updatable field is required');
  return result;
}

module.exports = {
  STATUSES,
  VISIBILITIES,
  ACCESS_TIERS,
  validateId: id,
  validatePagination: pagination,
  validateMediaList,
  validateAdminResourceList,
  validateMediaUpdate,
  validateStatePayload,
  validateArtistPayload,
  validateAlbumPayload,
  validateGenrePayload
};
