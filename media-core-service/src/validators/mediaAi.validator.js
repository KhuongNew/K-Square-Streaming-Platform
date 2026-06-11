const OUTPUT_FORMATS = ['lrc', 'srt', 'vtt', 'json'];

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function validateMediaId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError('Media id must be a positive integer');
  }
  return id;
}

function validateJobId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError('Job id must be a positive integer');
  }
  return id;
}

function optionalString(value, field, maxLength) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw createValidationError(`${field} must be a non-empty string up to ${maxLength} characters`);
  }
  return value.trim();
}

function validateGenerateLyricsPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }

  let mediaFileId = null;
  if (payload.mediaFileId !== undefined && payload.mediaFileId !== null) {
    mediaFileId = Number(payload.mediaFileId);
    if (!Number.isSafeInteger(mediaFileId) || mediaFileId <= 0) {
      throw createValidationError('mediaFileId must be a positive integer');
    }
  }

  const sourcePreference = optionalString(
    payload.sourcePreference,
    'sourcePreference',
    50
  ) || 'quality';
  const outputFormats = payload.outputFormats === undefined
    ? ['lrc', 'srt', 'vtt', 'json']
    : payload.outputFormats;

  if (!Array.isArray(outputFormats) || outputFormats.length === 0) {
    throw createValidationError('outputFormats must be a non-empty array');
  }

  const normalizedFormats = [...new Set(outputFormats.map((format) => String(format).toLowerCase()))];
  if (normalizedFormats.some((format) => !OUTPUT_FORMATS.includes(format))) {
    throw createValidationError(`outputFormats may contain only: ${OUTPUT_FORMATS.join(', ')}`);
  }

  if (payload.forceRegenerate !== undefined && typeof payload.forceRegenerate !== 'boolean') {
    throw createValidationError('forceRegenerate must be a boolean');
  }

  const audioPath = optionalString(payload.audioPath, 'audioPath', 2048);
  const audioUrl = optionalString(payload.audioUrl, 'audioUrl', 2048);
  if (audioPath && audioUrl) {
    throw createValidationError('Provide only one of audioPath or audioUrl');
  }

  return {
    mediaFileId,
    audioPath,
    audioUrl,
    sourcePreference,
    outputFormats: normalizedFormats,
    forceRegenerate: payload.forceRegenerate || false
  };
}

module.exports = {
  validateMediaId,
  validateJobId,
  validateGenerateLyricsPayload
};
