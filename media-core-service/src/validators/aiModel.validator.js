const path = require('path');
const { MAX_AI_MODEL_UPLOAD_BYTES } = require('../constants/smartMood.constants');

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function validateModelId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw validationError('AI model ID must be a positive integer');
  }
  return id;
}

function parseOptionalJson(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    throw validationError(`${fieldName} must be valid JSON`);
  }
}

function parseRequiredJson(value, fieldName) {
  const parsed = parseOptionalJson(value, fieldName);
  if (parsed === null || (Array.isArray(parsed) && parsed.length === 0)
    || (!Array.isArray(parsed) && typeof parsed === 'object' && Object.keys(parsed).length === 0)) {
    throw validationError(`${fieldName} is required and must be a non-empty JSON array or object`);
  }
  return parsed;
}

function validateUploadModel(payload, file) {
  if (!file) {
    throw validationError('Multipart field "model_file" (.sav) is required');
  }
  const originalName = path.basename(String(file.originalname || '')).trim();
  if (!originalName || path.extname(originalName).toLowerCase() !== '.sav') {
    throw validationError('Uploaded model file must have a .sav extension');
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw validationError('Uploaded .sav file must not be empty');
  }
  if (file.size > MAX_AI_MODEL_UPLOAD_BYTES) {
    const error = new Error('Uploaded .sav file exceeds the maximum allowed size');
    error.statusCode = 413;
    error.code = 'UPLOAD_TOO_LARGE';
    throw error;
  }

  const body = payload || {};
  const version = String(body.version || '').trim();
  if (!version || version.length > 64) {
    throw validationError('version is required and must be 64 characters or fewer');
  }

  const algorithmName = String(body.algorithm_name || body.algorithmName || '').trim();
  if (!algorithmName || algorithmName.length > 64) {
    throw validationError('algorithm_name is required and must be 64 characters or fewer');
  }

  const sklearnVersion = String(body.sklearn_version || body.sklearnVersion || '1.5.2').trim();
  if (!sklearnVersion || sklearnVersion.length > 32) {
    throw validationError('sklearn_version must be 32 characters or fewer');
  }

  const accuracy = Number(body.accuracy);
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 1) {
    throw validationError('accuracy must be a number in (0, 1]');
  }

  const rawF1 = body.f1_macro ?? body.f1Macro;
  let f1Macro = null;
  if (rawF1 !== undefined && rawF1 !== null && rawF1 !== '') {
    f1Macro = Number(rawF1);
    if (!Number.isFinite(f1Macro) || f1Macro < 0 || f1Macro > 1) {
      throw validationError('f1_macro must be a number in [0, 1]');
    }
  }

  const featureSchema = parseRequiredJson(
    body.feature_schema_json ?? body.featureSchemaJson,
    'feature_schema_json'
  );
  const confusionMatrix = parseOptionalJson(
    body.confusion_matrix_json ?? body.confusionMatrixJson,
    'confusion_matrix_json'
  );

  const notes = body.notes === undefined || body.notes === null
    ? null
    : String(body.notes).trim().slice(0, 2000) || null;

  return {
    version,
    fileName: originalName.slice(0, 255),
    algorithmName,
    sklearnVersion,
    accuracy: Number(accuracy.toFixed(4)),
    f1Macro: f1Macro === null ? null : Number(f1Macro.toFixed(4)),
    featureSchema,
    confusionMatrix,
    notes
  };
}

function validateExportFormat(value) {
  const format = String(value || 'csv').trim().toLowerCase();
  if (format !== 'csv' && format !== 'json') {
    throw validationError('format must be csv or json');
  }
  return format;
}

module.exports = {
  validateModelId,
  validateUploadModel,
  validateExportFormat
};
