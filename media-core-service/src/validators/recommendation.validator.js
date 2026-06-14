const INTERACTION_TYPES = [
  'MEDIA_OPENED',
  'PLAYBACK_STARTED',
  'PLAYBACK_PROGRESS',
  'PLAYBACK_COMPLETED'
];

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

function optionalSeconds(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw validationError(`${field} must be a non-negative number`);
  }
  return seconds;
}

function validateInteraction(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }

  const eventType = String(payload.eventType || '').trim().toUpperCase();
  if (!INTERACTION_TYPES.includes(eventType)) {
    throw validationError(`eventType must be one of: ${INTERACTION_TYPES.join(', ')}`);
  }

  const sessionId = String(payload.sessionId || '').trim();
  if (!sessionId || sessionId.length > 100) {
    throw validationError('sessionId is required and must be 100 characters or fewer');
  }

  const progressSeconds = optionalSeconds(payload.progressSeconds, 'progressSeconds');
  const durationSeconds = optionalSeconds(payload.durationSeconds, 'durationSeconds');
  if (progressSeconds !== null && durationSeconds !== null && progressSeconds > durationSeconds) {
    throw validationError('progressSeconds cannot exceed durationSeconds');
  }

  return {
    eventType,
    sessionId,
    progressSeconds,
    durationSeconds,
    completed: eventType === 'PLAYBACK_COMPLETED'
  };
}

module.exports = {
  validateLimit,
  validateInteraction
};
