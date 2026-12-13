const assert = require('node:assert/strict');
const test = require('node:test');
const { Readable } = require('node:stream');

const aiMediaClient = require('../src/clients/aiMedia.client');
const mediaRepository = require('../src/repositories/media.repository');
const repository = require('../src/repositories/lyricsVersion.repository');
const playbackService = require('../src/services/playback.service');
const service = require('../src/services/lyricsVersion.service');

const baseVersion = {
  id: 21,
  media_item_id: 12,
  language: 'und',
  version_number: 1,
  status: 'DRAFT',
  source_type: 'AI',
  source_ai_job_id: 10,
  source_lyrics_track_id: null,
  revision: 1,
  created_by: null,
  approved_by: null,
  published_by: null,
  approved_at: null,
  published_at: null,
  created_at: '2026-06-16T00:00:00.000Z',
  updated_at: '2026-06-16T00:00:00.000Z'
};

function restore(t, originals) {
  t.after(() => {
    Object.assign(repository, originals.repository);
    Object.assign(mediaRepository, originals.mediaRepository);
    Object.assign(playbackService, originals.playbackService);
    Object.assign(aiMediaClient, originals.aiMediaClient);
  });
}

function originals() {
  return {
    repository: { ...repository },
    mediaRepository: { ...mediaRepository },
    playbackService: { ...playbackService },
    aiMediaClient: { ...aiMediaClient }
  };
}

function stubMedia() {
  mediaRepository.findById = async () => ({
    id: 12,
    status: 'ACTIVE',
    visibility: 'PUBLIC',
    access_tier: 'FREE'
  });
}

test('completed AI sync creates one DRAFT version with timed lines and is idempotent', async (t) => {
  const saved = originals();
  restore(t, saved);
  let created = 0;
  let existing = null;
  repository.findVersionBySourceJob = async () => existing;
  repository.withTransaction = async (callback) => callback({});
  repository.createVersion = async (payload) => {
    created += 1;
    assert.equal(payload.mediaId, 12);
    assert.equal(payload.sourceType, 'AI');
    assert.equal(payload.sourceAiJobId, 10);
    assert.deepEqual(payload.lines, [
      { index: 0, startMs: 0, endMs: 1200, text: 'First line' },
      { index: 1, startMs: 1500, endMs: 2600, text: 'Second line' }
    ]);
    existing = { ...baseVersion };
    return existing;
  };

  const job = { id: 10, media_item_id: 12, status: 'COMPLETED' };
  const response = {
    outputs: {
      json: JSON.stringify([
        { start: 0, end: 1.2, text: 'First line' },
        { start: 1.5, end: 2.6, text: 'Second line' }
      ])
    }
  };

  await service.importDraftFromCompletedAiJob({ mediaId: 12, job, response });
  await service.importDraftFromCompletedAiJob({ mediaId: 12, job, response });

  assert.equal(created, 1);
});

test('AI draft import can read structured lines from JSON artifact when result payload omits outputs', async (t) => {
  const saved = originals();
  restore(t, saved);
  let artifactRequested = false;
  repository.findVersionBySourceJob = async () => null;
  repository.withTransaction = async (callback) => callback({});
  repository.createVersion = async (payload) => {
    assert.equal(payload.lines[0].text, 'Artifact line');
    return { ...baseVersion };
  };
  aiMediaClient.getLyricsJobOutput = async (taskId, format) => {
    artifactRequested = true;
    assert.equal(taskId, 'task-1');
    assert.equal(format, 'json');
    return {
      stream: Readable.from(['{"segments":[{"start":0,"end":2,"text":"Artifact line"}]}'])
    };
  };

  await service.importDraftFromCompletedAiJob({
    mediaId: 12,
    job: {
      id: 10,
      status: 'COMPLETED',
      ai_task_id: 'task-1',
      output_json_url: 'outputs/task-1/result.json'
    },
    response: { output_files: { json: 'outputs/task-1/result.json' } }
  });

  assert.equal(artifactRequested, true);
});

test('draft save replaces lines and rejects stale revision', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  repository.withTransaction = async (callback) => callback({});
  repository.findVersion = async () => ({ ...baseVersion, status: 'DRAFT', revision: 2 });
  repository.saveDraft = async () => ({
    stale: true,
    version: { ...baseVersion, revision: 2 }
  });

  await assert.rejects(
    () => service.saveDraft(12, 21, {
      expectedRevision: 1,
      language: 'vi',
      lines: [{ index: 0, startMs: 0, endMs: 1000, text: 'Edit' }]
    }),
    (error) => error.statusCode === 409 && error.code === 'LYRICS_REVISION_CONFLICT'
  );
});

test('invalid timestamps and blank text are rejected before persistence', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  repository.withTransaction = async (callback) => callback({});
  repository.findVersion = async () => ({ ...baseVersion, status: 'DRAFT' });

  await assert.rejects(
    () => service.saveDraft(12, 21, {
      expectedRevision: 1,
      language: 'vi',
      lines: [{ index: 0, startMs: 2000, endMs: 1000, text: 'Bad' }]
    }),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => service.saveDraft(12, 21, {
      expectedRevision: 1,
      language: 'vi',
      lines: [{ index: 0, startMs: 0, endMs: 1000, text: '   ' }]
    }),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
});

test('invalid state transitions are rejected', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  repository.withTransaction = async (callback) => callback({});
  repository.findVersion = async () => ({ ...baseVersion, status: 'PUBLISHED' });

  await assert.rejects(
    () => service.transition(12, 21, 'approve', { 'x-user-id': '99' }),
    (error) => error.statusCode === 409 && error.code === 'INVALID_LYRICS_STATE'
  );
});

test('publish unpublishes other versions for the same media and language', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  const calls = [];
  repository.withTransaction = async (callback) => callback({});
  repository.findVersion = async () => ({ ...baseVersion, status: 'APPROVED', language: 'vi' });
  repository.lockLanguageVersions = async (mediaId, language) => calls.push(['lock', mediaId, language]);
  repository.unpublishLanguage = async (mediaId, language, versionId) => {
    calls.push(['unpublish', mediaId, language, versionId]);
  };
  repository.updateStatus = async (mediaId, versionId, values) => {
    calls.push(['update', mediaId, versionId, values.status, values.publishedBy]);
    return { ...baseVersion, status: 'PUBLISHED', language: 'vi', published_by: values.publishedBy };
  };

  const result = await service.transition(12, 21, 'publish', { 'x-user-id': '99' });

  assert.equal(result.version.status, 'PUBLISHED');
  assert.deepEqual(calls, [
    ['lock', 12, 'vi'],
    ['unpublish', 12, 'vi', 21],
    ['update', 12, 21, 'PUBLISHED', 99]
  ]);
});

test('public timed API returns only the published version and enforces playback access', async (t) => {
  const saved = originals();
  restore(t, saved);
  let accessChecked = false;
  stubMedia();
  playbackService.enforceAccess = async () => { accessChecked = true; };
  repository.findPublished = async () => ({
    ...baseVersion,
    status: 'PUBLISHED',
    language: 'vi',
    version_number: 3,
    published_at: '2026-06-16T10:00:00.000Z'
  });
  repository.linesForVersion = async () => [
    { line_index: 0, start_ms: 0, end_ms: 1000, text: 'Published only' }
  ];

  const result = await service.publicTimedLyrics(12, { language: 'vi' }, {});

  assert.equal(accessChecked, true);
  assert.equal(result.version, 3);
  assert.deepEqual(result.lines, [
    { index: 0, startMs: 0, endMs: 1000, text: 'Published only' }
  ]);
});

test('draft, rejected, approved, and unpublished lyrics do not leak publicly', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  playbackService.enforceAccess = async () => {};
  repository.findPublished = async () => null;

  await assert.rejects(
    () => service.publicTimedLyrics(12, {}, {}),
    (error) => error.statusCode === 404 && error.code === 'PUBLISHED_LYRICS_NOT_FOUND'
  );
});

test('clone creates a new independent DRAFT from existing lines', async (t) => {
  const saved = originals();
  restore(t, saved);
  stubMedia();
  repository.withTransaction = async (callback) => callback({});
  repository.findVersion = async () => ({ ...baseVersion, status: 'PUBLISHED', language: 'vi' });
  repository.linesForVersion = async () => [
    { line_index: 0, start_ms: 0, end_ms: 1000, text: 'Clone me' }
  ];
  repository.createVersion = async (payload) => {
    assert.equal(payload.createdBy, 99);
    assert.deepEqual(payload.lines, [
      { index: 0, startMs: 0, endMs: 1000, text: 'Clone me' }
    ]);
    return { ...baseVersion, id: 22, status: 'DRAFT', version_number: 2, language: 'vi' };
  };

  const result = await service.cloneDraft(12, 21, { 'x-user-id': '99' });

  assert.equal(result.version.id, 22);
  assert.equal(result.version.status, 'DRAFT');
});

test('extractTimedLines clamps zero-duration boundary lines instead of dropping the AI draft', () => {
  const lines = service.extractTimedLines({
    outputs: {
      json: JSON.stringify([
        { index: 1, start: 1.5, end: 3.0, text: 'First line' },
        { index: 2, start: 4.0, end: 4.0, text: 'Clamped last line' }
      ])
    }
  });

  assert.equal(lines.length, 2);
  assert.deepEqual(lines[1], {
    index: 1,
    startMs: 4000,
    endMs: 4100,
    text: 'Clamped last line'
  });
});
