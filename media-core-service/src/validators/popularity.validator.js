const MEDIA_TYPES = ['AUDIO', 'VIDEO', 'PODCAST'];
const WINDOWS = ['24h', '7d', '30d'];

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function validateLimit(value) {
  const limit = value === undefined ? 20 : Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw validationError('limit must be an integer between 1 and 50');
  }
  return limit;
}

function validateMediaType(value) {
  if (value === undefined || value === null || value === '') return null;
  const mediaType = String(value).trim().toUpperCase();
  if (!MEDIA_TYPES.includes(mediaType)) {
    throw validationError(`mediaType must be one of: ${MEDIA_TYPES.join(', ')}`);
  }
  return mediaType;
}

function validateGenre(value) {
  if (value === undefined || value === null || value === '') return null;
  const genre = String(value).trim();
  if (!genre || genre.length > 100) {
    throw validationError('genre must be 100 characters or fewer');
  }
  return genre;
}

function validateWindow(value) {
  const window = value === undefined ? '7d' : String(value).trim().toLowerCase();
  if (!WINDOWS.includes(window)) {
    throw validationError(`window must be one of: ${WINDOWS.join(', ')}`);
  }
  return window;
}

function validateCatalogQuery(query = {}, includeWindow = false) {
  return {
    limit: validateLimit(query.limit),
    mediaType: validateMediaType(query.mediaType),
    genre: validateGenre(query.genre),
    ...(includeWindow ? { window: validateWindow(query.window) } : {})
  };
}

module.exports = {
  validateCatalogQuery,
  validateWindow
};
