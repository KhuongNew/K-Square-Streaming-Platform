const FILE_TYPES = ['AUDIO', 'COVER_IMAGE', 'VIDEO'];

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function positiveId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError(`${field} must be a positive integer`);
  }
  return id;
}

function validateFileType(value) {
  const fileType = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!FILE_TYPES.includes(fileType)) {
    throw createValidationError(`fileType must be one of: ${FILE_TYPES.join(', ')}`);
  }
  return fileType;
}

module.exports = {
  validateMediaId: (value) => positiveId(value, 'Media id'),
  validateFileId: (value) => positiveId(value, 'File id'),
  validateFileType
};
