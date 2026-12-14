const { MOOD_LABELS } = require('../constants/smartMood.constants');

const INTERACTION_TYPES = [
  'MEDIA_OPENED',
  'PLAYBACK_STARTED',
  'PLAYBACK_PROGRESS',
  'PLAYBACK_COMPLETED'
];

const FEEDBACK_TYPES = ['LIKE', 'DISLIKE'];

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

function validateRecommendationQuery(query = {}) {
  const limit = validateLimit(query.limit);

  let mood = null;
  if (query.mood !== undefined && query.mood !== null && String(query.mood).trim() !== '') {
    mood = String(query.mood).trim().toUpperCase();
    if (!MOOD_LABELS.includes(mood)) {
      throw validationError(`mood must be one of: ${MOOD_LABELS.join(', ')}`);
    }
  }

  let seedMediaId = null;
  const rawSeed = query.seedMediaId ?? query.seed_media_id;
  if (rawSeed !== undefined && rawSeed !== null && String(rawSeed).trim() !== '') {
    const parsedSeed = Number(rawSeed);
    if (!Number.isSafeInteger(parsedSeed) || parsedSeed <= 0) {
      throw validationError('seedMediaId must be a positive integer');
    }
    seedMediaId = parsedSeed;
  }

  let prompt = null;
  if (query.prompt !== undefined && query.prompt !== null && String(query.prompt).trim() !== '') {
    prompt = String(query.prompt).trim();
    if (prompt.length > 255) {
      throw validationError('prompt must be 255 characters or fewer');
    }
  }

  return { limit, mood, seedMediaId, prompt };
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

function validateFeedback(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }

  const feedbackType = String(payload.feedbackType || payload.feedback_type || '').trim().toUpperCase();
  if (!FEEDBACK_TYPES.includes(feedbackType)) {
    throw validationError(`feedback_type must be one of: ${FEEDBACK_TYPES.join(', ')}`);
  }

  const rawMood = payload.moodContext ?? payload.mood_context;
  let moodContext = null;
  if (rawMood !== undefined && rawMood !== null && String(rawMood).trim() !== '') {
    moodContext = String(rawMood).trim().toUpperCase();
    if (!MOOD_LABELS.includes(moodContext)) {
      throw validationError(`mood_context must be one of: ${MOOD_LABELS.join(', ')}`);
    }
  }

  const rawPrompt = payload.promptText ?? payload.prompt_text;
  const promptText = rawPrompt === undefined || rawPrompt === null
    ? null
    : String(rawPrompt).trim().slice(0, 255) || null;

  const rawStrategy = payload.strategyUsed ?? payload.strategy_used;
  const strategyUsed = rawStrategy === undefined || rawStrategy === null || String(rawStrategy).trim() === ''
    ? 'AI_PROACTIVE_KNN'
    : String(rawStrategy).trim().slice(0, 64);

  return {
    feedbackType,
    moodContext,
    promptText,
    strategyUsed
  };
}

module.exports = {
  validateLimit,
  validateRecommendationQuery,
  validateInteraction,
  validateFeedback
};
