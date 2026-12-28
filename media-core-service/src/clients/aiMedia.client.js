const { Readable } = require('stream');

function isIntegrationEnabled() {
  return String(process.env.AI_MEDIA_INTEGRATION_ENABLED || 'false').toLowerCase() === 'true';
}

function createClientError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}

function getConfig() {
  const baseUrl = (process.env.AI_MEDIA_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, '');
  const timeoutMs = Number(
    process.env.AI_MEDIA_TIMEOUT_MS
      || process.env.AI_MEDIA_SERVICE_TIMEOUT_MS
      || 10000
  );

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw createClientError(
      500,
      'AI media service timeout configuration is invalid',
      'AI_MEDIA_CONFIG_ERROR'
    );
  }

  return { baseUrl, timeoutMs };
}

const SMART_MOOD_UPSTREAM_CODES = new Set([
  'MODEL_NOT_LOADED',
  'SHA256_MISMATCH',
  'MODEL_DESERIALIZATION_FAILED',
  'INVALID_MODEL_CONTRACT',
  'INVALID_FEATURE_SCHEMA',
  'AUDIO_FEATURE_EXTRACTION_FAILED',
  'MISSING_AUDIO_FEATURE',
  'EMPTY_MODEL_FILE',
  'MODEL_TOO_LARGE',
  'INVALID_VERSION'
]);

function resolvePositiveTimeoutMs(envName, fallbackMs) {
  const raw = process.env[envName];
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallbackMs;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw createClientError(
      500,
      `${envName} timeout configuration is invalid`,
      'AI_MEDIA_CONFIG_ERROR'
    );
  }
  return value;
}

async function request(path, options = {}, { timeoutMsOverride } = {}) {
  if (!isIntegrationEnabled()) {
    throw createClientError(
      503,
      'AI media integration is disabled',
      'AI_MEDIA_INTEGRATION_DISABLED'
    );
  }

  const { baseUrl, timeoutMs } = getConfig();
  const effectiveTimeoutMs = timeoutMsOverride ?? timeoutMs;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), effectiveTimeoutMs);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      signal: controller.signal
    });
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const details = body && typeof body === 'object' ? body.detail || body : body;
      const upstreamCode = details && typeof details === 'object'
        && SMART_MOOD_UPSTREAM_CODES.has(details.code)
        ? details.code
        : 'AI_MEDIA_REQUEST_FAILED';
      const upstreamMessage = upstreamCode !== 'AI_MEDIA_REQUEST_FAILED'
        && details.message
        ? details.message
        : 'AI media service rejected the request';
      throw createClientError(
        response.status >= 500 ? 502 : response.status,
        upstreamMessage,
        upstreamCode,
        details
      );
    }

    return body;
  } catch (error) {
    if (error.code === 'AI_MEDIA_REQUEST_FAILED' || SMART_MOOD_UPSTREAM_CODES.has(error.code)) {
      throw error;
    }
    if (error.name === 'AbortError') {
      throw createClientError(504, 'AI media service request timed out', 'AI_MEDIA_TIMEOUT');
    }
    throw createClientError(
      502,
      'AI media service is unavailable',
      'AI_MEDIA_UNAVAILABLE',
      error.message
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function createLyricsJob(payload) {
  const form = new URLSearchParams();
  form.set('media_file_id', String(payload.mediaFileId));
  form.set('title', payload.title);
  if (payload.artist) {
    form.set('artist', String(payload.artist).trim());
  }
  form.set('requested_outputs', payload.outputFormats.join(','));
  form.set('profile', payload.sourcePreference);
  form.set('cache_hit', 'false');
  form.set('async_mode', 'true');

  return request('/api/ai-media/lyrics/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form
  });
}

async function getLyricsJobStatus(taskId) {
  return request(`/api/ai-media/lyrics/jobs/${encodeURIComponent(taskId)}`);
}

async function getLyricsJobResult(taskId) {
  return request(`/api/ai-media/lyrics/jobs/${encodeURIComponent(taskId)}/result`);
}

async function getLyricsJobPreview(taskId) {
  return request(`/api/ai-media/lyrics/jobs/${encodeURIComponent(taskId)}/preview`, {
    headers: {
      'x-ai-media-secret': process.env.AI_MEDIA_INTERNAL_SECRET || ''
    }
  });
}

async function getLyricsJobOutput(taskId, format) {
  if (!isIntegrationEnabled()) {
    throw createClientError(
      503,
      'AI media integration is disabled',
      'AI_MEDIA_INTEGRATION_DISABLED'
    );
  }

  const { baseUrl, timeoutMs } = getConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(
      `${baseUrl}/api/ai-media/lyrics/jobs/${encodeURIComponent(taskId)}/outputs/${encodeURIComponent(format)}`,
      { signal: controller.signal }
    );

    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const body = contentType.includes('application/json')
        ? await response.json()
        : await response.text();
      throw createClientError(
        response.status >= 500 ? 502 : response.status,
        'AI output artifact is unavailable',
        response.status === 404 ? 'AI_ARTIFACT_NOT_FOUND' : 'AI_OUTPUT_UNAVAILABLE',
        body && typeof body === 'object' ? body.detail || body : body
      );
    }

    return {
      stream: Readable.fromWeb(response.body),
      contentType: response.headers.get('content-type') || 'application/octet-stream',
      contentLength: response.headers.get('content-length'),
      contentDisposition: response.headers.get('content-disposition')
    };
  } catch (error) {
    if (error.code === 'AI_OUTPUT_UNAVAILABLE' || error.code === 'AI_ARTIFACT_NOT_FOUND') {
      throw error;
    }
    if (error.name === 'AbortError') {
      throw createClientError(504, 'AI output request timed out', 'AI_MEDIA_TIMEOUT');
    }
    throw createClientError(
      502,
      'AI media service is unavailable',
      'AI_MEDIA_UNAVAILABLE',
      error.message
    );
  } finally {
    clearTimeout(timeout);
  }
}

function internalAiHeaders(extra = {}) {
  return {
    'x-ai-media-secret': process.env.AI_MEDIA_INTERNAL_SECRET || '',
    ...extra
  };
}

async function getRemoteSessionStatus() {
  return request('/api/ai-media/remote-session', {
    headers: internalAiHeaders()
  });
}

async function updateRemoteSessionConfig(payload) {
  return request('/api/ai-media/remote-session', {
    method: 'PUT',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {})
  });
}

async function testRemoteSessionConnection(payload) {
  return request('/api/ai-media/remote-session/test', {
    method: 'POST',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {})
  });
}

async function clearRemoteSessionConfig() {
  return request('/api/ai-media/remote-session', {
    method: 'DELETE',
    headers: internalAiHeaders()
  });
}

function isModelNotLoadedError(error) {
  if (!error) return false;
  if (error.code === 'MODEL_NOT_LOADED') return true;
  if (error.statusCode === 409) return true;
  const detailText = typeof error.details === 'object' && error.details !== null
    ? JSON.stringify(error.details)
    : String(error.details || '');
  return detailText.includes('MODEL_NOT_LOADED') || String(error.message || '').includes('MODEL_NOT_LOADED');
}

async function loadMoodModel({
  modelBuffer,
  fileName,
  version,
  expectedSha256,
  featureSchemaJson
}) {
  const form = new FormData();
  const blob = new Blob([modelBuffer], { type: 'application/octet-stream' });
  form.append('model_file', blob, fileName || `${version}.sav`);
  form.append('version', String(version));
  form.append('expected_sha256', String(expectedSha256));
  form.append(
    'feature_schema_json',
    typeof featureSchemaJson === 'string'
      ? featureSchemaJson
      : JSON.stringify(featureSchemaJson)
  );

  return request('/internal/ai/models/load', {
    method: 'POST',
    headers: internalAiHeaders(),
    body: form
  }, {
    timeoutMsOverride: resolvePositiveTimeoutMs('AI_MOOD_PREDICT_TIMEOUT_MS', 30000)
  });
}

async function getActiveMoodModel() {
  return request('/internal/ai/models/active', {
    headers: internalAiHeaders()
  });
}

async function predictMoodFromFile({ mediaFileId }) {
  return request('/internal/ai/mood/predict-from-file', {
    method: 'POST',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ media_file_id: Number(mediaFileId) })
  }, {
    timeoutMsOverride: resolvePositiveTimeoutMs('AI_MOOD_PREDICT_TIMEOUT_MS', 30000)
  });
}

async function recommendMoodKnn(payload) {
  return request('/internal/ai/mood/recommend-knn', {
    method: 'POST',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {})
  }, {
    timeoutMsOverride: resolvePositiveTimeoutMs('AI_MOOD_KNN_TIMEOUT_MS', 1500)
  });
}

async function cleanupMoodMaintenance(payload = {}) {
  return request('/internal/ai/maintenance/cleanup', {
    method: 'POST',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      clean_temp_files: true,
      rotate_logs: true,
      ...payload
    })
  });
}

module.exports = {
  createLyricsJob,
  getLyricsJobStatus,
  getLyricsJobResult,
  getLyricsJobPreview,
  getLyricsJobOutput,
  getRemoteSessionStatus,
  updateRemoteSessionConfig,
  testRemoteSessionConnection,
  clearRemoteSessionConfig,
  loadMoodModel,
  getActiveMoodModel,
  predictMoodFromFile,
  recommendMoodKnn,
  cleanupMoodMaintenance,
  isModelNotLoadedError
};
