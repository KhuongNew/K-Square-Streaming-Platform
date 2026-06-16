const STATUSES = ['DRAFT', 'APPROVED', 'PUBLISHED', 'REJECTED', 'UNPUBLISHED'];
const SOURCE_TYPES = ['AI', 'MANUAL', 'IMPORT'];
const MAX_LINES = 10000;
const MAX_TEXT_LENGTH = 2000;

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

function normalizeLanguage(value) {
  const language = value === undefined || value === null || value === ''
    ? 'und'
    : String(value).trim().toLowerCase();
  if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(language) || language.length > 16) {
    throw validationError('language must be a valid short language code');
  }
  return language;
}

function normalizeStatus(value) {
  if (value === undefined || value === null || value === '') return null;
  const status = String(value).trim().toUpperCase();
  if (!STATUSES.includes(status)) {
    throw validationError(`status must be one of: ${STATUSES.join(', ')}`);
  }
  return status;
}

function normalizeSourceType(value) {
  const sourceType = String(value || 'MANUAL').trim().toUpperCase();
  if (!SOURCE_TYPES.includes(sourceType)) {
    throw validationError(`sourceType must be one of: ${SOURCE_TYPES.join(', ')}`);
  }
  return sourceType;
}

function normalizeLine(raw, fallbackIndex) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw validationError('Each lyric line must be an object');
  }
  const index = raw.index === undefined ? fallbackIndex : Number(raw.index);
  const startMs = Number(raw.startMs);
  const endMs = Number(raw.endMs);
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  if (!Number.isSafeInteger(index) || index < 0) {
    throw validationError('Line index must be a non-negative integer');
  }
  if (!Number.isSafeInteger(startMs) || startMs < 0) {
    throw validationError('Line startMs must be a non-negative integer');
  }
  if (!Number.isSafeInteger(endMs) || endMs <= startMs) {
    throw validationError('Line endMs must be greater than startMs');
  }
  if (!text || text.length > MAX_TEXT_LENGTH) {
    throw validationError(`Line text must be 1-${MAX_TEXT_LENGTH} characters`);
  }
  return { index, startMs, endMs, text };
}

function normalizeLines(value) {
  if (!Array.isArray(value)) {
    throw validationError('lines must be an array');
  }
  if (value.length > MAX_LINES) {
    throw validationError(`lines cannot contain more than ${MAX_LINES} items`);
  }
  const lines = value.map((line, index) => normalizeLine(line, index));
  const seen = new Set();
  for (const line of lines) {
    if (seen.has(line.index)) {
      throw validationError('Line indexes must be unique');
    }
    seen.add(line.index);
  }
  return lines
    .sort((left, right) => left.index - right.index)
    .map((line, index) => ({ ...line, index }));
}

function validateListQuery(query) {
  return {
    language: query.language ? normalizeLanguage(query.language) : null,
    status: normalizeStatus(query.status)
  };
}

function validateCreateManualDraft(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  return {
    language: normalizeLanguage(payload.language),
    sourceType: normalizeSourceType(payload.sourceType),
    lines: normalizeLines(payload.lines === undefined ? [] : payload.lines)
  };
}

function validateSaveDraft(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  const expectedRevision = Number(payload.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision <= 0) {
    throw validationError('expectedRevision must be a positive integer');
  }
  return {
    expectedRevision,
    language: normalizeLanguage(payload.language),
    lines: normalizeLines(payload.lines)
  };
}

module.exports = {
  positiveId,
  normalizeLanguage,
  validateListQuery,
  validateCreateManualDraft,
  validateSaveDraft,
  normalizeLines
};
