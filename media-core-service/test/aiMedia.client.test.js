const assert = require('node:assert/strict');
const test = require('node:test');

const aiMediaClient = require('../src/clients/aiMedia.client');

test('AI output download streams the existing task artifact endpoint', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';
  global.fetch = async (url) => {
    assert.equal(
      url,
      'http://ai-media.test/api/ai-media/lyrics/jobs/task-123/outputs/lrc'
    );
    return new Response('artifact-data', {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'content-length': '13',
        'content-disposition': 'attachment; filename="result.lrc"'
      }
    });
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
  });

  const artifact = await aiMediaClient.getLyricsJobOutput('task-123', 'lrc');
  const chunks = [];
  for await (const chunk of artifact.stream) {
    chunks.push(chunk);
  }

  assert.equal(Buffer.concat(chunks).toString(), 'artifact-data');
  assert.equal(artifact.contentType, 'text/plain; charset=utf-8');
  assert.equal(artifact.contentLength, '13');
  assert.equal(artifact.contentDisposition, 'attachment; filename="result.lrc"');
});

test('AI output download preserves a stable upstream not-found error', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  global.fetch = async () => new Response(
    JSON.stringify({ detail: 'Output file not found' }),
    {
      status: 404,
      headers: { 'content-type': 'application/json' }
    }
  );
  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
  });

  await assert.rejects(
    () => aiMediaClient.getLyricsJobOutput('task-123', 'json'),
    (error) => error.statusCode === 404 && error.code === 'AI_ARTIFACT_NOT_FOUND'
  );
});

test('AI preview request uses the dedicated preview endpoint', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;
  const originalSecret = process.env.AI_MEDIA_INTERNAL_SECRET;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';
  process.env.AI_MEDIA_INTERNAL_SECRET = 'preview-secret';
  global.fetch = async (url, options) => {
    assert.equal(
      url,
      'http://ai-media.test/api/ai-media/lyrics/jobs/task-123/preview'
    );
    assert.equal(options.headers['x-ai-media-secret'], 'preview-secret');
    return new Response(JSON.stringify({
      task_id: 'task-123',
      status: 'PROCESSING',
      progress: 50,
      preview_revision: 1,
      lines: [{ index: 0, startMs: 0, endMs: 1000, text: 'Xin chao' }]
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_MEDIA_INTERNAL_SECRET;
    else process.env.AI_MEDIA_INTERNAL_SECRET = originalSecret;
  });

  const preview = await aiMediaClient.getLyricsJobPreview('task-123');

  assert.equal(preview.preview_revision, 1);
  assert.equal(preview.lines[0].text, 'Xin chao');
});

test('createLyricsJob forwards artist and remote-session calls include internal secret', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;
  const originalSecret = process.env.AI_MEDIA_INTERNAL_SECRET;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';
  process.env.AI_MEDIA_INTERNAL_SECRET = 'internal-ai-secret';

  const seen = [];
  global.fetch = async (url, options = {}) => {
    seen.push({ url, method: options.method || 'GET', headers: options.headers || {}, body: options.body });
    return new Response(JSON.stringify({ configured: true, ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_MEDIA_INTERNAL_SECRET;
    else process.env.AI_MEDIA_INTERNAL_SECRET = originalSecret;
  });

  await aiMediaClient.createLyricsJob({
    mediaFileId: 9,
    title: 'Noi Nay Co Anh',
    artist: 'Son Tung M-TP',
    sourcePreference: 'quality',
    outputFormats: ['lrc', 'srt']
  });
  assert.equal(seen[0].url, 'http://ai-media.test/api/ai-media/lyrics/jobs');
  assert.equal(seen[0].body.get('artist'), 'Son Tung M-TP');

  await aiMediaClient.getRemoteSessionStatus();
  await aiMediaClient.updateRemoteSessionConfig({ session_url: 'https://demo.trycloudflare.com' });
  await aiMediaClient.testRemoteSessionConnection({});
  await aiMediaClient.clearRemoteSessionConfig();

  assert.equal(seen[1].url, 'http://ai-media.test/api/ai-media/remote-session');
  assert.equal(seen[1].headers['x-ai-media-secret'], 'internal-ai-secret');
  assert.equal(seen[2].method, 'PUT');
  assert.equal(seen[3].url, 'http://ai-media.test/api/ai-media/remote-session/test');
  assert.equal(seen[4].method, 'DELETE');
});

test('smart mood internal AI endpoints forward secret, JSON payloads, and multipart .sav upload', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;
  const originalSecret = process.env.AI_MEDIA_INTERNAL_SECRET;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';
  process.env.AI_MEDIA_INTERNAL_SECRET = 'mood-secret';

  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', headers: options.headers || {}, body: options.body });
    return new Response(JSON.stringify({ ok: true, loaded: true, items: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
    if (originalSecret === undefined) delete process.env.AI_MEDIA_INTERNAL_SECRET;
    else process.env.AI_MEDIA_INTERNAL_SECRET = originalSecret;
  });

  await aiMediaClient.loadMoodModel({
    modelBuffer: Buffer.from('sav-binary'),
    fileName: 'mood-v1.sav',
    version: 'v1.0',
    expectedSha256: 'abc123',
    featureSchemaJson: ['tempo', 'rms']
  });
  await aiMediaClient.getActiveMoodModel();
  await aiMediaClient.predictMoodFromFile({ mediaFileId: 55 });
  await aiMediaClient.recommendMoodKnn({ target_mood: 'SAD_BALLAD', candidates: [] });
  await aiMediaClient.cleanupMoodMaintenance();

  assert.equal(calls[0].url, 'http://ai-media.test/internal/ai/models/load');
  assert.equal(calls[0].headers['x-ai-media-secret'], 'mood-secret');
  assert.ok(calls[0].body instanceof FormData);
  assert.equal(calls[0].body.get('version'), 'v1.0');
  assert.equal(calls[0].body.get('expected_sha256'), 'abc123');
  assert.equal(calls[1].url, 'http://ai-media.test/internal/ai/models/active');
  assert.equal(calls[2].url, 'http://ai-media.test/internal/ai/mood/predict-from-file');
  assert.equal(JSON.parse(calls[2].body).media_file_id, 55);
  assert.equal(calls[3].url, 'http://ai-media.test/internal/ai/mood/recommend-knn');
  assert.equal(calls[4].url, 'http://ai-media.test/internal/ai/maintenance/cleanup');
  assert.equal(aiMediaClient.isModelNotLoadedError({ statusCode: 409 }), true);
  assert.equal(aiMediaClient.isModelNotLoadedError({ statusCode: 502, details: { code: 'MODEL_NOT_LOADED' } }), true);
});

test('recommendMoodKnn honors AI_MOOD_KNN_TIMEOUT_MS and aborts slow requests with AI_MEDIA_TIMEOUT', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;
  const originalKnnTimeout = process.env.AI_MOOD_KNN_TIMEOUT_MS;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';
  process.env.AI_MOOD_KNN_TIMEOUT_MS = '30';
  global.fetch = (url, options = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(new Response(JSON.stringify({ items: [] }), { status: 200 })), 250);
    if (options.signal) {
      options.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      }, { once: true });
    }
  });

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
    if (originalKnnTimeout === undefined) delete process.env.AI_MOOD_KNN_TIMEOUT_MS;
    else process.env.AI_MOOD_KNN_TIMEOUT_MS = originalKnnTimeout;
  });

  await assert.rejects(
    () => aiMediaClient.recommendMoodKnn({ target_mood: 'ENERGETIC', candidates: [] }),
    (error) => error.statusCode === 504 && error.code === 'AI_MEDIA_TIMEOUT'
  );
});

test('smart mood client preserves structured upstream error codes MODEL_NOT_LOADED and SHA256_MISMATCH', async (t) => {
  const originalFetch = global.fetch;
  const originalEnabled = process.env.AI_MEDIA_INTEGRATION_ENABLED;
  const originalUrl = process.env.AI_MEDIA_SERVICE_URL;

  process.env.AI_MEDIA_INTEGRATION_ENABLED = 'true';
  process.env.AI_MEDIA_SERVICE_URL = 'http://ai-media.test';

  let step = 0;
  global.fetch = async () => {
    step += 1;
    if (step === 1) {
      return new Response(
        JSON.stringify({ detail: { code: 'MODEL_NOT_LOADED', message: 'RAM is empty' } }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ detail: { code: 'SHA256_MISMATCH', message: 'Digest mismatch' } }),
      { status: 422, headers: { 'content-type': 'application/json' } }
    );
  };

  t.after(() => {
    global.fetch = originalFetch;
    if (originalEnabled === undefined) delete process.env.AI_MEDIA_INTEGRATION_ENABLED;
    else process.env.AI_MEDIA_INTEGRATION_ENABLED = originalEnabled;
    if (originalUrl === undefined) delete process.env.AI_MEDIA_SERVICE_URL;
    else process.env.AI_MEDIA_SERVICE_URL = originalUrl;
  });

  await assert.rejects(
    () => aiMediaClient.predictMoodFromFile({ mediaFileId: 1 }),
    (error) => error.statusCode === 409 && error.code === 'MODEL_NOT_LOADED' && error.message === 'RAM is empty'
  );
  await assert.rejects(
    () => aiMediaClient.loadMoodModel({
      modelBuffer: Buffer.from('bad'),
      fileName: 'bad.sav',
      version: 'v-bad',
      expectedSha256: 'deadbeef',
      featureSchemaJson: ['tempo']
    }),
    (error) => error.statusCode === 422 && error.code === 'SHA256_MISMATCH' && error.message === 'Digest mismatch'
  );
});
