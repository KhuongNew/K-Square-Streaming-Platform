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
