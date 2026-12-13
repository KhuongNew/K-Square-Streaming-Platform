const aiMediaClient = require('../clients/aiMedia.client');
const mediaRepository = require('../repositories/media.repository');
const mediaAiRepository = require('../repositories/mediaAi.repository');
const lyricsVersionService = require('./lyricsVersion.service');
const {
  validateMediaId,
  validateJobId,
  validateGenerateLyricsPayload
} = require('../validators/mediaAi.validator');

const AI_STATUSES = new Set([
  'PENDING',
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
]);
const AI_ROUTES = new Set([
  'DIRECT_LRC',
  'ALIGN_EXTERNAL_LYRICS',
  'AI_ONLY'
]);
const OUTPUT_FORMATS = new Set(['lrc', 'srt', 'vtt', 'json']);

function createHttpError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}

async function requireMediaItem(mediaId) {
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

async function requirePublicMediaItem(mediaId) {
  const mediaItem = await mediaRepository.findPublicById(mediaId);
  if (!mediaItem) {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

async function resolveAudioInput(mediaId, payload) {
  if (payload.audioPath || payload.audioUrl) {
    throw createHttpError(
      409,
      'Client-supplied audio paths are disabled; select a stored media file',
      'AI_AUDIO_PATH_NOT_ALLOWED'
    );
  }

  const mediaFile = payload.mediaFileId
    ? await mediaAiRepository.findMediaFileById(mediaId, payload.mediaFileId)
    : await mediaAiRepository.findDefaultMediaFile(mediaId);

  if (!mediaFile) {
    throw createHttpError(
      409,
      'No usable stored audio file was found; provide mediaFileId or upload audio first',
      'AI_AUDIO_INPUT_REQUIRED'
    );
  }

  return mediaFile;
}

function outputFilesFrom(response) {
  if (!response || typeof response !== 'object') {
    return {};
  }
  const candidates = [
    response.output_files,
    response.result && response.result.output_files,
    response.outputs && response.outputs.output_files,
    response.artifacts
  ];
  const candidate = candidates.find(
    (candidate) => candidate && typeof candidate === 'object' && !Array.isArray(candidate)
  );
  if (!candidate) {
    return {};
  }

  return Object.fromEntries(
    ['lrc', 'srt', 'vtt', 'json']
      .filter((format) => {
        const value = candidate[format];
        return typeof value === 'string'
          && value.length <= 2048
          && !/[\r\n]/.test(value)
          && (
            /^https?:\/\//i.test(value)
            || value.toLowerCase().endsWith(`.${format}`)
            || value.includes(`/outputs/${format}`)
          );
      })
      .map((format) => [format, candidate[format]])
  );
}

function outputPaths(response) {
  const files = outputFilesFrom(response);
  return {
    outputLrcUrl: files.lrc || null,
    outputSrtUrl: files.srt || null,
    outputVttUrl: files.vtt || null,
    outputJsonUrl: files.json || null
  };
}

function normalizeStatus(value) {
  const aliases = {
    RUNNING: 'PROCESSING',
    IN_PROGRESS: 'PROCESSING',
    SUCCESS: 'COMPLETED',
    SUCCEEDED: 'COMPLETED',
    CANCELED: 'CANCELLED'
  };
  const status = aliases[String(value || '').toUpperCase()]
    || String(value || '').toUpperCase();
  return AI_STATUSES.has(status) ? status : 'PROCESSING';
}

function normalizeRoute(value) {
  const route = String(value || '').toUpperCase();
  return AI_ROUTES.has(route) ? route : 'PENDING_ROUTE';
}

function responseWarning(response, outputFiles, status) {
  const warnings = Array.isArray(response.warnings)
    ? response.warnings.filter(Boolean).join('; ')
    : null;
  const warning = response.error
    || response.output_warning
    || response.warning
    || warnings
    || null;

  if (status === 'COMPLETED' && Object.keys(outputFiles).length === 0) {
    return warning || 'AI job completed without output artifacts';
  }
  return warning;
}

function normalizeProgress(value) {
  const progress = Number(value);
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(100, Math.max(0, progress));
}

async function persistTracks(mediaId, response) {
  const status = normalizeStatus(response.status);
  const outputFiles = outputFilesFrom(response);
  if (status !== 'COMPLETED' || Object.keys(outputFiles).length === 0) {
    return;
  }

  if (outputFiles.lrc) {
    await mediaAiRepository.upsertLyricsTrack({
      mediaId,
      format: 'LRC',
      storageUrl: outputFiles.lrc
    });
  }

  for (const format of ['srt', 'vtt', 'json']) {
    if (outputFiles[format]) {
      await mediaAiRepository.upsertSubtitleTrack({
        mediaId,
        format: format.toUpperCase(),
        storageUrl: outputFiles[format]
      });
    }
  }
}

function normalizedAiMetadata(response) {
  if (!response || typeof response !== 'object') {
    throw createHttpError(
      502,
      'AI media service returned an invalid response',
      'AI_MEDIA_INVALID_RESPONSE'
    );
  }

  const status = normalizeStatus(response.status);
  const outputFiles = outputFilesFrom(response);
  const responseRoute = response.route || response.selected_route;
  const artifactsAvailable = response.artifacts_available === true
    || Object.keys(outputFiles).length > 0;

  return {
    taskId: response.task_id || response.job_id || response.id || null,
    status,
    routeType: normalizeRoute(responseRoute),
    progress: normalizeProgress(response.progress ?? response.progress_percent),
    outputFiles,
    warning: responseWarning(response, outputFiles, status),
    artifactsAvailable,
    outputStatus: response.output_status
      || (artifactsAvailable ? 'AVAILABLE' : status === 'COMPLETED' ? 'NOT_GENERATED' : 'PENDING')
  };
}

function aiResult(localJob, metadata) {
  return {
    mediaId: Number(localJob.media_item_id),
    jobId: Number(localJob.id),
    taskId: localJob.ai_task_id || metadata.taskId || null,
    provider: 'AI_MEDIA_SERVICE',
    status: localJob.status,
    route: localJob.route_type === 'PENDING_ROUTE' ? null : localJob.route_type,
    progress: Number(localJob.progress_percent),
    artifactsAvailable: metadata.artifactsAvailable,
    outputStatus: metadata.outputStatus,
    outputFiles: metadata.outputFiles,
    warning: metadata.warning,
    error: localJob.status === 'FAILED' ? localJob.error_summary : null,
    job: localJob,
    aiResponse: {
      taskId: localJob.ai_task_id || metadata.taskId || null,
      status: localJob.status,
      route: localJob.route_type === 'PENDING_ROUTE' ? null : localJob.route_type,
      progress: Number(localJob.progress_percent),
      outputFiles: metadata.outputFiles,
      artifactsAvailable: metadata.artifactsAvailable,
      outputStatus: metadata.outputStatus,
      outputWarning: metadata.warning
    }
  };
}

function trustedUserId(headers) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const id = Number(headers?.['x-user-id']);
  const trusted = headers?.['x-gateway-auth'] === 'true'
    && headers?.['x-auth-context-secret'] === expected
    && Number.isSafeInteger(id)
    && id > 0;
  return trusted ? id : null;
}

async function generateLyrics(id, payload, headers = {}) {
  const mediaId = validateMediaId(id);
  const value = validateGenerateLyricsPayload(payload);
  const mediaItem = await requireMediaItem(mediaId);

  if (value.forceRegenerate) {
    throw createHttpError(
      409,
      'Force regeneration is not supported by the current ai-media-service contract',
      'FORCE_REGENERATE_UNSUPPORTED'
    );
  }

  const mediaFile = await resolveAudioInput(mediaId, value);
  const localJobId = await mediaAiRepository.createPendingJob({
    mediaId,
    inputStorageUrl: `media-file:${mediaFile.id}`,
    requestedOutputs: value.outputFormats,
    requestedByUserId: trustedUserId(headers)
  });

  try {
    const primaryArtist = String(mediaItem.artist_names || '')
      .split(',')
      .map((item) => item.trim())
      .find(Boolean) || undefined;
    const response = await aiMediaClient.createLyricsJob({
      mediaFileId: mediaFile.id,
      title: mediaItem.title,
      artist: primaryArtist,
      sourcePreference: value.sourcePreference,
      outputFormats: value.outputFormats
    });
    const metadata = normalizedAiMetadata(response);

    await mediaAiRepository.updateJob(localJobId, {
      aiTaskId: metadata.taskId,
      routeType: metadata.routeType,
      status: metadata.status,
      progressPercent: metadata.progress,
      ...outputPaths(response),
      errorSummary: metadata.warning
    });
    await persistTracks(mediaId, {
      ...response,
      status: metadata.status,
      output_files: metadata.outputFiles
    });
    const updatedJob = await mediaAiRepository.findJobById(localJobId);
    await lyricsVersionService.importDraftFromCompletedAiJob({
      mediaId,
      job: updatedJob,
      response: {
        ...response,
        status: metadata.status,
        output_files: metadata.outputFiles
      }
    });

    return aiResult(updatedJob, metadata);
  } catch (error) {
    await mediaAiRepository.markJobFailed(localJobId, error.message);
    const upstreamDetails = error.details;
    error.details = {
      mediaId,
      jobId: localJobId,
      provider: 'AI_MEDIA_SERVICE',
      status: 'FAILED',
      ...(upstreamDetails !== undefined ? { upstream: upstreamDetails } : {})
    };
    throw error;
  }
}

async function listJobs(id) {
  const mediaId = validateMediaId(id);
  await requireMediaItem(mediaId);
  return mediaAiRepository.listJobsByMediaId(mediaId);
}

async function requireLocalJob(mediaId, jobId) {
  const job = await mediaAiRepository.findJobById(jobId);
  if (!job || Number(job.media_item_id) !== mediaId) {
    throw createHttpError(404, 'AI processing job not found for this media item', 'AI_JOB_NOT_FOUND');
  }
  return job;
}

async function getJob(id, localJobId) {
  const mediaId = validateMediaId(id);
  const jobId = validateJobId(localJobId);
  await requireMediaItem(mediaId);
  return requireLocalJob(mediaId, jobId);
}

async function syncJob(id, localJobId) {
  const mediaId = validateMediaId(id);
  const jobId = validateJobId(localJobId);
  await requireMediaItem(mediaId);
  const job = await requireLocalJob(mediaId, jobId);

  if (!job.ai_task_id) {
    throw createHttpError(
      409,
      'Local AI job does not have an external task id',
      'AI_TASK_ID_MISSING'
    );
  }

  const statusResponse = await aiMediaClient.getLyricsJobStatus(job.ai_task_id);
  const statusMetadata = normalizedAiMetadata(statusResponse);
  let latestResponse = statusResponse;
  if (statusMetadata.status === 'COMPLETED') {
    const resultResponse = await aiMediaClient.getLyricsJobResult(job.ai_task_id);
    latestResponse = {
      ...statusResponse,
      ...resultResponse,
      output_files: {
        ...outputFilesFrom(statusResponse),
        ...outputFilesFrom(resultResponse)
      }
    };
  }

  const metadata = normalizedAiMetadata(latestResponse);
  await mediaAiRepository.updateJob(jobId, {
    aiTaskId: job.ai_task_id,
    routeType: metadata.routeType,
    status: metadata.status,
    progressPercent: metadata.progress,
    ...outputPaths(latestResponse),
    errorSummary: metadata.warning
  });
  await persistTracks(mediaId, {
    status: metadata.status,
    output_files: metadata.outputFiles
  });
  const updatedJob = await mediaAiRepository.findJobById(jobId);
  await lyricsVersionService.importDraftFromCompletedAiJob({
    mediaId,
    job: updatedJob,
    response: latestResponse
  });

  return aiResult(updatedJob, metadata);
}

async function getJobOutput(id, localJobId, requestedFormat) {
  const mediaId = validateMediaId(id);
  const jobId = validateJobId(localJobId);
  const format = String(requestedFormat || '').trim().toLowerCase();
  if (!OUTPUT_FORMATS.has(format)) {
    throw createHttpError(400, 'Unsupported AI output format', 'AI_OUTPUT_FORMAT_INVALID');
  }

  await requireMediaItem(mediaId);
  const job = await requireLocalJob(mediaId, jobId);
  if (job.status !== 'COMPLETED') {
    throw createHttpError(409, 'AI job output is not ready', 'AI_JOB_NOT_COMPLETED');
  }
  if (!job.ai_task_id) {
    throw createHttpError(409, 'AI task id is missing', 'AI_TASK_ID_MISSING');
  }

  const outputColumn = `output_${format}_url`;
  if (!job[outputColumn]) {
    throw createHttpError(404, 'Requested AI output was not generated', 'AI_OUTPUT_NOT_FOUND');
  }

  const artifact = await aiMediaClient.getLyricsJobOutput(job.ai_task_id, format);
  return {
    ...artifact,
    filename: `media-${mediaId}-job-${jobId}.${format}`
  };
}

function normalizePreviewLines(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((line, index) => ({
      index: Number.isSafeInteger(Number(line?.index)) ? Number(line.index) : index,
      startMs: Number(line?.startMs),
      endMs: Number(line?.endMs),
      text: typeof line?.text === 'string' ? line.text : ''
    }))
    .filter((line) => Number.isSafeInteger(line.index)
      && Number.isSafeInteger(line.startMs)
      && Number.isSafeInteger(line.endMs)
      && line.endMs > line.startMs
      && line.text.trim())
    .map((line) => ({ ...line, text: line.text.trim() }));
}

async function getLyricsPreview(id, localJobId) {
  const mediaId = validateMediaId(id);
  const jobId = validateJobId(localJobId);
  await requireMediaItem(mediaId);
  const job = await requireLocalJob(mediaId, jobId);
  if (!job.ai_task_id) {
    throw createHttpError(
      409,
      'Local AI job does not have an external task id',
      'AI_TASK_ID_MISSING'
    );
  }

  const response = await aiMediaClient.getLyricsJobPreview(job.ai_task_id);
  return {
    mediaId,
    jobId,
    status: normalizeStatus(response.status || job.status),
    progress: normalizeProgress(response.progress ?? job.progress_percent),
    currentStage: response.current_stage || null,
    previewRevision: Number(response.preview_revision || response.previewRevision || 0),
    updatedAt: response.updated_at || response.updatedAt || null,
    error: response.error || null,
    failureCode: response.failure_code || response.failureCode || null,
    lines: normalizePreviewLines(response.lines)
  };
}

function publicTrack(track) {
  const storageUrl = String(track.storage_url || '');
  const safeUrl = /^https?:\/\//i.test(storageUrl) || storageUrl.startsWith('/api/')
    ? storageUrl
    : null;

  return {
    id: Number(track.id),
    mediaId: Number(track.media_item_id),
    language: track.language_code,
    format: track.format,
    source: track.source,
    generatedBy: track.source === 'AI' ? 'AI_MEDIA_SERVICE' : track.source,
    storageUrl: safeUrl,
    artifactAvailable: Boolean(storageUrl),
    version: Number(track.version),
    status: track.status,
    createdAt: track.created_at,
    updatedAt: track.updated_at
  };
}

async function listLyrics(id) {
  const mediaId = validateMediaId(id);
  await requirePublicMediaItem(mediaId);
  const tracks = await mediaAiRepository.listLyricsByMediaId(mediaId);
  return tracks.map((track) => ({
    ...publicTrack(track),
    timedLyricsUrl: `/api/media/${mediaId}/lyrics/timed`
  }));
}

async function listSubtitles(id) {
  const mediaId = validateMediaId(id);
  await requirePublicMediaItem(mediaId);
  const tracks = await mediaAiRepository.listSubtitlesByMediaId(mediaId);
  return tracks.map(publicTrack);
}

function validateRemoteSessionPayload(payload, { allowEmpty = false } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    if (allowEmpty && payload === undefined) return {};
    throw createHttpError(400, 'Request body must be a JSON object', 'VALIDATION_ERROR');
  }
  const body = {};
  if (payload.sessionUrl !== undefined || payload.session_url !== undefined) {
    const url = payload.sessionUrl ?? payload.session_url;
    if (url !== null && typeof url !== 'string') {
      throw createHttpError(400, 'sessionUrl must be a string', 'VALIDATION_ERROR');
    }
    if (typeof url === 'string' && url.trim()) {
      body.session_url = url.trim();
    }
  }
  if (payload.sessionKey !== undefined || payload.session_key !== undefined) {
    const key = payload.sessionKey ?? payload.session_key;
    if (key !== null && typeof key !== 'string') {
      throw createHttpError(400, 'sessionKey must be a string', 'VALIDATION_ERROR');
    }
    if (typeof key === 'string' && key.trim()) {
      body.session_key = key.trim();
    }
  }
  if (payload.whisperModel !== undefined || payload.whisper_model !== undefined) {
    const model = payload.whisperModel ?? payload.whisper_model;
    if (model !== null && typeof model !== 'string') {
      throw createHttpError(400, 'whisperModel must be a string', 'VALIDATION_ERROR');
    }
    if (typeof model === 'string' && model.trim()) {
      body.whisper_model = model.trim();
    }
  }
  if (payload.enableDemucs !== undefined || payload.enable_demucs !== undefined) {
    body.enable_demucs = Boolean(payload.enableDemucs ?? payload.enable_demucs);
  }
  if (payload.language !== undefined) {
    body.language = payload.language === null ? '' : String(payload.language).trim();
  }
  return body;
}

async function getRemoteSessionStatus() {
  return aiMediaClient.getRemoteSessionStatus();
}

async function updateRemoteSessionConfig(payload) {
  const body = validateRemoteSessionPayload(payload);
  return aiMediaClient.updateRemoteSessionConfig(body);
}

async function testRemoteSessionConnection(payload) {
  const body = payload && Object.keys(payload).length
    ? validateRemoteSessionPayload(payload, { allowEmpty: true })
    : {};
  return aiMediaClient.testRemoteSessionConnection(body);
}

async function clearRemoteSessionConfig() {
  return aiMediaClient.clearRemoteSessionConfig();
}

module.exports = {
  generateLyrics,
  listJobs,
  getJob,
  syncJob,
  getJobOutput,
  getLyricsPreview,
  listLyrics,
  listSubtitles,
  getRemoteSessionStatus,
  updateRemoteSessionConfig,
  testRemoteSessionConnection,
  clearRemoteSessionConfig
};
