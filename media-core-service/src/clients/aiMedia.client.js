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

async function request(path, options = {}) {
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
      throw createClientError(
        response.status >= 500 ? 502 : response.status,
        'AI media service rejected the request',
        'AI_MEDIA_REQUEST_FAILED',
        details
      );
    }

    return body;
  } catch (error) {
    if (error.code === 'AI_MEDIA_REQUEST_FAILED') {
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
  });
}

async function recommendMoodKnn(payload) {
  return request('/internal/ai/mood/recommend-knn', {
    method: 'POST',
    headers: internalAiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload || {})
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
