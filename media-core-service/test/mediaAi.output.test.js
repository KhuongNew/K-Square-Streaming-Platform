const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const test = require('node:test');

const aiMediaClient = require('../src/clients/aiMedia.client');
const mediaAiRepository = require('../src/repositories/mediaAi.repository');
const mediaRepository = require('../src/repositories/media.repository');
const mediaAiService = require('../src/services/mediaAi.service');

test('local job 10 resolves artifact through its different AI task id', async (t) => {
  const originals = {
    findMedia: mediaRepository.findById,
    findJob: mediaAiRepository.findJobById,
    getOutput: aiMediaClient.getLyricsJobOutput
  };
  let requestedTaskId;

  mediaRepository.findById = async () => ({ id: 4, status: 'ACTIVE' });
  mediaAiRepository.findJobById = async () => ({
    id: 10,
    media_item_id: 4,
    ai_task_id: 'fa1e1fb865724800802a40dce652ce3e',
    status: 'COMPLETED',
    output_json_url: 'outputs/fa1e1fb865724800802a40dce652ce3e/result.json'
  });
  aiMediaClient.getLyricsJobOutput = async (taskId, format) => {
    requestedTaskId = taskId;
    assert.equal(format, 'json');
    return {
      stream: Readable.from(['{"ok":true}']),
      contentType: 'application/json',
      contentLength: '11',
      contentDisposition: 'attachment; filename="result.json"'
    };
  };

  t.after(() => {
    mediaRepository.findById = originals.findMedia;
    mediaAiRepository.findJobById = originals.findJob;
    aiMediaClient.getLyricsJobOutput = originals.getOutput;
  });

  const artifact = await mediaAiService.getJobOutput(4, 10, 'json');

  assert.equal(requestedTaskId, 'fa1e1fb865724800802a40dce652ce3e');
  assert.equal(artifact.contentType, 'application/json');
  assert.equal(artifact.filename, 'media-4-job-10.json');
});

test('artifact route rejects media and local job mismatch', async (t) => {
  const originals = {
    findMedia: mediaRepository.findById,
    findJob: mediaAiRepository.findJobById
  };
  mediaRepository.findById = async () => ({ id: 4, status: 'ACTIVE' });
  mediaAiRepository.findJobById = async () => ({
    id: 10,
    media_item_id: 5,
    status: 'COMPLETED'
  });
  t.after(() => {
    mediaRepository.findById = originals.findMedia;
    mediaAiRepository.findJobById = originals.findJob;
  });

  await assert.rejects(
    () => mediaAiService.getJobOutput(4, 10, 'json'),
    (error) => error.statusCode === 404 && error.code === 'AI_JOB_NOT_FOUND'
  );
});

test('artifact route rejects invalid formats before upstream request', async () => {
  await assert.rejects(
    () => mediaAiService.getJobOutput(4, 10, 'exe'),
    (error) => error.statusCode === 400 && error.code === 'AI_OUTPUT_FORMAT_INVALID'
  );
});

test('artifact route rejects jobs that are not completed', async (t) => {
  const originals = {
    findMedia: mediaRepository.findById,
    findJob: mediaAiRepository.findJobById
  };
  mediaRepository.findById = async () => ({ id: 4, status: 'ACTIVE' });
  mediaAiRepository.findJobById = async () => ({
    id: 10,
    media_item_id: 4,
    ai_task_id: 'fa1e1fb865724800802a40dce652ce3e',
    status: 'RUNNING'
  });
  t.after(() => {
    mediaRepository.findById = originals.findMedia;
    mediaAiRepository.findJobById = originals.findJob;
  });

  await assert.rejects(
    () => mediaAiService.getJobOutput(4, 10, 'json'),
    (error) => error.statusCode === 409 && error.code === 'AI_JOB_NOT_COMPLETED'
  );
});

test('artifact route rejects formats absent from completed job metadata', async (t) => {
  const originals = {
    findMedia: mediaRepository.findById,
    findJob: mediaAiRepository.findJobById
  };
  mediaRepository.findById = async () => ({ id: 4, status: 'ACTIVE' });
  mediaAiRepository.findJobById = async () => ({
    id: 10,
    media_item_id: 4,
    ai_task_id: 'fa1e1fb865724800802a40dce652ce3e',
    status: 'COMPLETED',
    output_json_url: null
  });
  t.after(() => {
    mediaRepository.findById = originals.findMedia;
    mediaAiRepository.findJobById = originals.findJob;
  });

  await assert.rejects(
    () => mediaAiService.getJobOutput(4, 10, 'json'),
    (error) => error.statusCode === 404 && error.code === 'AI_OUTPUT_NOT_FOUND'
  );
});

test('lyrics preview proxies through the external AI task id', async (t) => {
  const originals = {
    findMedia: mediaRepository.findById,
    findJob: mediaAiRepository.findJobById,
    getPreview: aiMediaClient.getLyricsJobPreview
  };
  let requestedTaskId;

  mediaRepository.findById = async () => ({ id: 4, status: 'ACTIVE' });
  mediaAiRepository.findJobById = async () => ({
    id: 10,
    media_item_id: 4,
    ai_task_id: 'task-preview',
    status: 'PROCESSING',
    progress_percent: 55
  });
  aiMediaClient.getLyricsJobPreview = async (taskId) => {
    requestedTaskId = taskId;
    return {
      task_id: taskId,
      status: 'PROCESSING',
      progress: 60,
      current_stage: 'whisper_done',
      preview_revision: 2,
      updated_at: '2026-06-16T00:00:00Z',
      lines: [{ index: 0, startMs: 0, endMs: 1000, text: 'Preview line' }]
    };
  };

  t.after(() => {
    mediaRepository.findById = originals.findMedia;
    mediaAiRepository.findJobById = originals.findJob;
    aiMediaClient.getLyricsJobPreview = originals.getPreview;
  });

  const preview = await mediaAiService.getLyricsPreview(4, 10);

  assert.equal(requestedTaskId, 'task-preview');
  assert.equal(Object.prototype.hasOwnProperty.call(preview, 'taskId'), false);
  assert.equal(preview.previewRevision, 2);
  assert.equal(preview.currentStage, 'whisper_done');
  assert.deepEqual(preview.lines, [
    { index: 0, startMs: 0, endMs: 1000, text: 'Preview line' }
  ]);
});
