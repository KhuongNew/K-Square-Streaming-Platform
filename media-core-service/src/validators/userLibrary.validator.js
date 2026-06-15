const MEDIA_TYPES = ['AUDIO', 'VIDEO', 'PODCAST'];
const VISIBILITIES = ['PRIVATE', 'PUBLIC'];

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function positiveId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw validationError(`${field} must be a positive integer`);
  }
  return id;
}

function pagination(query = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isSafeInteger(page) || page < 1) {
    throw validationError('page must be a positive integer');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw validationError('limit must be an integer between 1 and 50');
  }
  return { page, limit, offset: (page - 1) * limit };
}

function favoriteQuery(query = {}) {
  const result = pagination(query);
  if (query.mediaType !== undefined) {
    const mediaType = String(query.mediaType).trim().toUpperCase();
    if (!MEDIA_TYPES.includes(mediaType)) {
      throw validationError(`mediaType must be one of: ${MEDIA_TYPES.join(', ')}`);
    }
    result.mediaType = mediaType;
  } else {
    result.mediaType = null;
  }
  return result;
}

function requiredName(value) {
  if (typeof value !== 'string') {
    throw validationError('name is required');
  }
  const name = value.trim();
  if (name.length < 1 || name.length > 100) {
    throw validationError('name must be between 1 and 100 characters');
  }
  return name;
}

function description(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > 500) {
    throw validationError('description must be 500 characters or fewer');
  }
  return value.trim();
}

function visibility(value, defaultValue) {
  if (value === undefined) return defaultValue;
  const normalized = String(value).trim().toUpperCase();
  if (!VISIBILITIES.includes(normalized)) {
    throw validationError(`visibility must be one of: ${VISIBILITIES.join(', ')}`);
  }
  return normalized;
}

function createPlaylist(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  return {
    name: requiredName(payload.name),
    description: description(payload.description) ?? null,
    visibility: visibility(payload.visibility, 'PRIVATE')
  };
}

function updatePlaylist(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  const values = {};
  if (Object.prototype.hasOwnProperty.call(payload, 'name')) {
    values.name = requiredName(payload.name);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'description')) {
    values.description = description(payload.description);
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'visibility')) {
    values.visibility = visibility(payload.visibility);
  }
  if (!Object.keys(values).length) {
    throw validationError('At least one updatable field is required');
  }
  return values;
}

function addItem(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  return { mediaId: positiveId(payload.mediaId, 'mediaId') };
}

function reorder(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  if (!Array.isArray(payload.mediaIds)) {
    throw validationError('mediaIds must be an array');
  }
  const mediaIds = payload.mediaIds.map((id) => positiveId(id, 'mediaId'));
  if (new Set(mediaIds).size !== mediaIds.length) {
    throw validationError('mediaIds must not contain duplicates');
  }
  return { mediaIds };
}

module.exports = {
  positiveId,
  pagination,
  favoriteQuery,
  createPlaylist,
  updatePlaylist,
  addItem,
  reorder
};
