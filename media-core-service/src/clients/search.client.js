function isSyncEnabled() {
  return String(process.env.SEARCH_SYNC_ENABLED || 'true').toLowerCase() === 'true';
}

function getConfig() {
  const baseUrl = String(
    process.env.SEARCH_SERVICE_URL || 'http://localhost:4004'
  ).replace(/\/+$/, '');
  const timeoutMs = Number(process.env.SEARCH_SYNC_TIMEOUT_MS || 5000);

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('SEARCH_SYNC_TIMEOUT_MS must be a positive number');
  }

  return { baseUrl, timeoutMs };
}

async function request(path, options) {
  const { baseUrl, timeoutMs } = getConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        ...options.headers,
        'x-search-internal-secret': process.env.SEARCH_INTERNAL_SECRET
          || 'dev_search_internal_secret'
      },
      signal: controller.signal
    });
    const contentType = response.headers.get('content-type') || '';
    const body = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const message = body?.error?.message || `Search service returned ${response.status}`;
      const error = new Error(message);
      error.code = body?.error?.code || 'SEARCH_SYNC_REQUEST_FAILED';
      error.statusCode = response.status;
      throw error;
    }

    return body;
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error('Search service request timed out');
      timeoutError.code = 'SEARCH_SYNC_TIMEOUT';
      throw timeoutError;
    }
    if (error.code) {
      throw error;
    }

    const unavailableError = new Error('Search service is unavailable');
    unavailableError.code = 'SEARCH_SERVICE_UNAVAILABLE';
    unavailableError.cause = error;
    throw unavailableError;
  } finally {
    clearTimeout(timeout);
  }
}

async function indexMedia(mediaDocument) {
  return request('/api/search/index/media', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(mediaDocument)
  });
}

async function deleteMedia(mediaId) {
  return request(`/api/search/index/media/${encodeURIComponent(mediaId)}`, {
    method: 'DELETE'
  });
}

async function updatePopularityBatch(metrics) {
  return request('/api/search/index/media/popularity', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ metrics })
  });
}
async function indexCatalog(document) {
  return request('/api/search/index/catalog', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(document)
  });
}
async function deleteCatalog(entityType, id) {
  return request(`/api/search/index/catalog/${entityType}/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}
async function pruneCatalog(entityType, activeIds) {
  return request('/api/search/index/catalog/prune', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entityType, activeIds })
  });
}

module.exports = {
  isSyncEnabled,
  indexMedia,
  deleteMedia,
  updatePopularityBatch
  ,indexCatalog
  ,deleteCatalog
  ,pruneCatalog
};
