const path = require('path');

const aiMediaClient = require('../clients/aiMedia.client');
const mediaRepository = require('../repositories/media.repository');
const mediaAiRepository = require('../repositories/mediaAi.repository');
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

function isRemoteUrl(value) {
  return /^https?:\/\//i.test(value);
}

function resolveSharedUploadPath(mediaFile) {
  const sharedRoot = String(process.env.AI_MEDIA_SHARED_UPLOAD_ROOT || '').trim();
  if (!sharedRoot) {
    return mediaFile.storage_url;
  }

  const relativePath = String(mediaFile.storage_path || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!relativePath || relativePath.split('/').includes('..') || path.posix.isAbsolute(relativePath)) {
    throw createHttpError(
      409,
      'The selected media file does not have a safe shared storage path',
      'AI_AUDIO_SOURCE_UNAVAILABLE'
    );
  }

  return path.posix.join(sharedRoot.replace(/\\/g, '/'), relativePath);
}

async function resolveAudioInput(mediaId, payload) {
  if (payload.audioPath) {
    return payload.audioPath;
  }

  if (payload.audioUrl) {
    if (isRemoteUrl(payload.audioUrl)) {
      throw createHttpError(
        409,
        'HTTP audio URLs are not supported until download/upload integration is implemented',
        'HTTP_AUDIO_URL_NOT_SUPPORTED'
      );
    }
    // Backward-compatible alias for pre-P4.1 clients that passed a local path.
    return payload.audioUrl;
  }

  const mediaFile = payload.mediaFileId
    ? await mediaAiRepository.findMediaFileById(mediaId, payload.mediaFileId)
    : await mediaAiRepository.findDefaultMediaFile(mediaId);

  if (!mediaFile) {
    throw createHttpError(
      409,
      'No usable media file was found; provide mediaFileId or an audioPath visible to ai-media-service',
      'AI_AUDIO_INPUT_REQUIRED'
    );
  }

  if (mediaFile.storage_type !== 'LOCAL' || isRemoteUrl(mediaFile.storage_url)) {
    throw createHttpError(
      409,
      'The selected media file is not a local path visible to ai-media-service',
      'AI_AUDIO_INPUT_UNAVAILABLE'
    );
  }

  return resolveSharedUploadPath(mediaFile);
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

async function generateLyrics(id, payload) {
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

  const audioPath = await resolveAudioInput(mediaId, value);
  const localJobId = await mediaAiRepository.createPendingJob({
    mediaId,
    inputStorageUrl: audioPath,
    requestedOutputs: value.outputFormats
  });

  try {
    const response = await aiMediaClient.createLyricsJob({
      audioPath,
      title: mediaItem.title,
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

    return aiResult(await mediaAiRepository.findJobById(localJobId), metadata);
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

  return aiResult(await mediaAiRepository.findJobById(jobId), metadata);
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
  return tracks.map(publicTrack);
}

async function listSubtitles(id) {
  const mediaId = validateMediaId(id);
  await requirePublicMediaItem(mediaId);
  const tracks = await mediaAiRepository.listSubtitlesByMediaId(mediaId);
  return tracks.map(publicTrack);
}

module.exports = {
  generateLyrics,
  listJobs,
  getJob,
  syncJob,
  listLyrics,
  listSubtitles
};
