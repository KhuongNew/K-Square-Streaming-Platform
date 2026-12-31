const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const aiMediaClient = require('../clients/aiMedia.client');
const aiModelRepository = require('../repositories/aiModel.repository');
const mediaRepository = require('../repositories/media.repository');
const mediaFileRepository = require('../repositories/mediaFile.repository');
const { temporaryDirectory } = require('../config/storage');
const { MOOD_LABELS } = require('../constants/smartMood.constants');
const {
  validateModelId,
  validateUploadModel,
  validateExportFormat
} = require('../validators/aiModel.validator');

const ORPHAN_TEMP_MAX_AGE_MS = 15 * 60 * 1000;

function httpError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function parseJsonColumn(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

function formatModelMetadata(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    version: row.version,
    file_name: row.file_name,
    algorithm_name: row.algorithm_name,
    sklearn_version: row.sklearn_version,
    accuracy: Number(row.accuracy),
    f1_macro: row.f1_macro === null || row.f1_macro === undefined ? null : Number(row.f1_macro),
    feature_schema: parseJsonColumn(row.feature_schema_json),
    confusion_matrix: parseJsonColumn(row.confusion_matrix_json),
    model_sha256: row.model_sha256,
    file_size_bytes: Number(row.file_size_bytes),
    is_active: Boolean(row.is_active),
    notes: row.notes || null,
    created_by: row.created_by === null ? null : Number(row.created_by),
    created_at: row.created_at,
    activated_at: row.activated_at
  };
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function anonymizeUserId(userId) {
  const secret = process.env.FEEDBACK_EXPORT_SALT
    || process.env.AUTH_CONTEXT_HEADER_SECRET
    || 'ksquare_feedback_anonymize';
  return crypto.createHmac('sha256', secret).update(String(userId)).digest('hex').slice(0, 16);
}

function extractAdminUserId(headers = {}) {
  const id = Number(headers['x-user-id']);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function listModels() {
  const [rows, runtime] = await Promise.all([
    aiModelRepository.listModels(),
    aiMediaClient.getActiveMoodModel()
      .then((res) => ({ reachable: true, ...(res || {}) }))
      .catch((error) => ({
        reachable: false,
        loaded: false,
        error_code: error.code || 'AI_MEDIA_UNAVAILABLE'
      }))
  ]);
  return {
    models: rows.map(formatModelMetadata),
    runtime
  };
}

async function uploadModel(payload, file, headers = {}) {
  try {
    const validated = validateUploadModel(payload, file);
    const modelBuffer = await fs.promises.readFile(file.path);
    const modelSha256 = sha256Hex(modelBuffer);

    const created = await aiModelRepository.createModel({
      ...validated,
      modelSha256,
      fileSizeBytes: modelBuffer.length,
      modelBlob: modelBuffer,
      createdBy: extractAdminUserId(headers)
    });

    return { model: formatModelMetadata(created) };
  } finally {
    if (file?.path) {
      await fs.promises.unlink(file.path).catch(() => {});
    }
  }
}

async function pushModelRowToRuntime(row) {
  const blobBuffer = Buffer.isBuffer(row.model_blob)
    ? row.model_blob
    : Buffer.from(row.model_blob || []);
  if (!blobBuffer.length) {
    throw httpError(500, 'Stored model_blob is empty', 'AI_MODEL_BLOB_CORRUPTED');
  }
  const actualSha256 = sha256Hex(blobBuffer);
  if (actualSha256 !== row.model_sha256) {
    throw httpError(500, 'Stored model_blob SHA-256 mismatch', 'AI_MODEL_SHA256_MISMATCH');
  }
  return aiMediaClient.loadMoodModel({
    modelBuffer: blobBuffer,
    fileName: row.file_name,
    version: row.version,
    expectedSha256: row.model_sha256,
    featureSchemaJson: row.feature_schema_json
  });
}

async function activateModel(idValue) {
  const id = validateModelId(idValue);
  const existing = await aiModelRepository.findById(id, { includeBlob: true });
  if (!existing) {
    throw httpError(404, 'AI model version not found', 'AI_MODEL_NOT_FOUND');
  }

  const runtimeResult = await pushModelRowToRuntime(existing);
  const updated = await aiModelRepository.activateModelTransaction(id);
  return {
    model: formatModelMetadata(updated),
    runtime: runtimeResult
  };
}

async function ensureActiveModelLoaded() {
  const active = await aiModelRepository.findActiveModel({ includeBlob: true });
  if (!active) {
    return { loaded: false, reason: 'NO_ACTIVE_MODEL_VERSION' };
  }
  const runtimeResult = await pushModelRowToRuntime(active);
  return { loaded: true, version: active.version, runtime: runtimeResult };
}

async function syncActiveModelOnBoot() {
  try {
    return await ensureActiveModelLoaded();
  } catch (error) {
    console.warn(`[ai-models] Boot-time model sync skipped: ${error.code || error.message}`);
    return { loaded: false, reason: error.code || 'BOOT_SYNC_SKIPPED' };
  }
}

async function predictWithAutoReload(mediaFileId) {
  try {
    return await aiMediaClient.predictMoodFromFile({ mediaFileId });
  } catch (error) {
    if (!aiMediaClient.isModelNotLoadedError(error)) {
      throw error;
    }
    const reloaded = await ensureActiveModelLoaded();
    if (!reloaded.loaded) {
      throw error;
    }
    return aiMediaClient.predictMoodFromFile({ mediaFileId });
  }
}

async function analyzeMediaFileMood(mediaId, mediaFileId, { bestEffort = false } = {}) {
  try {
    const prediction = await predictWithAutoReload(mediaFileId);
    const moodLabel = String(prediction?.mood_label || '').trim().toUpperCase();
    if (!MOOD_LABELS.includes(moodLabel)) {
      throw httpError(502, 'AI service returned an invalid mood label', 'AI_MEDIA_INVALID_RESPONSE');
    }
    const confidence = Number(prediction.mood_confidence);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
      throw httpError(502, 'AI service returned an invalid mood confidence', 'AI_MEDIA_INVALID_RESPONSE');
    }

    const updatedMedia = await mediaRepository.updateMoodAnalysis(mediaId, {
      moodLabel,
      moodConfidence: Number(confidence.toFixed(4)),
      moodModelVersion: prediction.model_version ? String(prediction.model_version).slice(0, 64) : null,
      audioFeaturesJson: prediction.audio_features ?? null
    });

    return {
      status: 'COMPLETED',
      media_id: Number(mediaId),
      media_file_id: Number(mediaFileId),
      mood_label: updatedMedia.mood_label,
      mood_confidence: Number(updatedMedia.mood_confidence),
      mood_model_version: updatedMedia.mood_model_version,
      mood_analyzed_at: updatedMedia.mood_analyzed_at || null,
      audio_features_count: Array.isArray(prediction.audio_features)
        ? prediction.audio_features.length
        : null
    };
  } catch (error) {
    if (bestEffort) {
      console.warn(`[ai-models] Auto-tagging skipped for media ${mediaId}: ${error.code || error.message}`);
      return {
        status: 'SKIPPED',
        reason: error.code || 'AI_MEDIA_UNAVAILABLE'
      };
    }
    throw error;
  }
}

async function analyzeMediaItemMood(mediaIdValue) {
  const mediaId = validateModelId(mediaIdValue);
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  if (mediaItem.media_type !== 'AUDIO') {
    throw httpError(409, 'Mood analysis is only supported for AUDIO media items', 'AUDIO_MEDIA_REQUIRED');
  }
  const audioFile = await mediaFileRepository.findPrimaryPlayableByMediaId(mediaId, 'AUDIO');
  if (!audioFile) {
    throw httpError(409, 'Media item has no active AUDIO file to analyze', 'AI_AUDIO_INPUT_REQUIRED');
  }
  return analyzeMediaFileMood(mediaId, audioFile.id, { bestEffort: false });
}

async function getSegmentStats() {
  return aiModelRepository.getSegmentStats();
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

async function exportCleanFeedback(query = {}) {
  const format = validateExportFormat(query.format);
  const rows = await aiModelRepository.listCleanFeedbackForExport();
  const items = rows.map((row) => ({
    feedback_id: Number(row.feedback_id),
    user_hash: anonymizeUserId(row.user_id),
    media_item_id: Number(row.media_item_id),
    media_title: row.media_title,
    mood_context: row.mood_context,
    predicted_mood_label: row.predicted_mood_label,
    mood_confidence: row.mood_confidence === null ? null : Number(row.mood_confidence),
    prompt_text: row.prompt_text,
    strategy_used: row.strategy_used,
    feedback_type: row.feedback_type,
    audio_features: parseJsonColumn(row.audio_features_json),
    created_at: row.created_at
  }));

  if (format === 'json') {
    return { format: 'json', items, count: items.length };
  }

  const headers = [
    'feedback_id', 'user_hash', 'media_item_id', 'media_title', 'mood_context',
    'predicted_mood_label', 'mood_confidence', 'prompt_text', 'strategy_used',
    'feedback_type', 'audio_features_json', 'created_at'
  ];
  const lines = [headers.join(',')];
  for (const item of items) {
    lines.push([
      item.feedback_id,
      item.user_hash,
      item.media_item_id,
      item.media_title,
      item.mood_context,
      item.predicted_mood_label,
      item.mood_confidence,
      item.prompt_text,
      item.strategy_used,
      item.feedback_type,
      item.audio_features ? JSON.stringify(item.audio_features) : '',
      item.created_at instanceof Date ? item.created_at.toISOString() : item.created_at
    ].map(escapeCsvCell).join(','));
  }

  return {
    format: 'csv',
    count: items.length,
    csv: `${lines.join('\n')}\n`
  };
}

async function cleanupOrphanTempFiles(nowMs = Date.now()) {
  let removed = 0;
  try {
    const entries = await fs.promises.readdir(temporaryDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(temporaryDirectory, entry.name);
      const stat = await fs.promises.stat(fullPath).catch(() => null);
      if (!stat) continue;
      if (nowMs - stat.mtimeMs >= ORPHAN_TEMP_MAX_AGE_MS) {
        await fs.promises.unlink(fullPath).catch(() => {});
        removed += 1;
      }
    }
  } catch {
    // Ignore missing temporary directory during maintenance
  }
  return removed;
}

async function runMaintenance() {
  const [removedTempFiles, analyzedTables, aiCleanup] = await Promise.all([
    cleanupOrphanTempFiles(),
    aiModelRepository.optimizeSmartTables(),
    aiMediaClient.cleanupMoodMaintenance()
      .then((res) => ({ status: 'COMPLETED', ...(res || {}) }))
      .catch((error) => ({ status: 'SKIPPED', reason: error.code || 'AI_MEDIA_UNAVAILABLE' }))
  ]);

  return {
    executed_at: new Date().toISOString(),
    media_core_temp_files_removed: removedTempFiles,
    analyzed_tables: analyzedTables,
    ai_service_cleanup: aiCleanup
  };
}

module.exports = {
  listModels,
  uploadModel,
  activateModel,
  ensureActiveModelLoaded,
  syncActiveModelOnBoot,
  analyzeMediaFileMood,
  analyzeMediaItemMood,
  getSegmentStats,
  exportCleanFeedback,
  runMaintenance
};
