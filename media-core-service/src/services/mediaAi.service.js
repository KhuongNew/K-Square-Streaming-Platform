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

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

async function requireMediaItem(mediaId) {
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

function isRemoteUrl(value) {
  return /^https?:\/\//i.test(value);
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

  return mediaFile.storage_url;
}

function outputPaths(response) {
  const files = response.output_files || {};
  return {
    outputLrcUrl: files.lrc || null,
    outputSrtUrl: files.srt || null,
    outputVttUrl: files.vtt || null,
    outputJsonUrl: files.json || null
  };
}

function normalizeProgress(value) {
  const progress = Number(value);
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(100, Math.max(0, progress));
}

async function persistTracks(mediaId, response) {
  if (response.status !== 'COMPLETED' || !response.output_files) {
    return;
  }

  if (response.output_files.lrc) {
    await mediaAiRepository.upsertLyricsTrack({
      mediaId,
      format: 'LRC',
      storageUrl: response.output_files.lrc
    });
  }

  for (const format of ['srt', 'vtt', 'json']) {
    if (response.output_files[format]) {
      await mediaAiRepository.upsertSubtitleTrack({
        mediaId,
        format: format.toUpperCase(),
        storageUrl: response.output_files[format]
      });
    }
  }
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
    if (!response || typeof response !== 'object') {
      throw createHttpError(502, 'AI media service returned an invalid response', 'AI_MEDIA_INVALID_RESPONSE');
    }

    const status = AI_STATUSES.has(response.status) ? response.status : 'PROCESSING';
    const routeType = AI_ROUTES.has(response.route) ? response.route : 'PENDING_ROUTE';
    const progress = normalizeProgress(response.progress);

    await mediaAiRepository.updateJob(localJobId, {
      aiTaskId: response.task_id || null,
      routeType,
      status,
      progressPercent: progress,
      ...outputPaths(response),
      errorSummary: response.error || response.output_warning || null
    });
    await persistTracks(mediaId, response);

    return {
      job: await mediaAiRepository.findJobById(localJobId),
      aiResponse: {
        taskId: response.task_id || null,
        status,
        route: response.route || null,
        progress,
        outputFiles: response.output_files || {},
        artifactsAvailable: response.artifacts_available === true,
        outputStatus: response.output_status || null,
        outputWarning: response.output_warning || null
      }
    };
  } catch (error) {
    await mediaAiRepository.markJobFailed(localJobId, error.message);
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

function normalizedAiMetadata(response) {
  const status = AI_STATUSES.has(response.status) ? response.status : 'PROCESSING';
  const responseRoute = response.route || response.selected_route;
  return {
    status,
    routeType: AI_ROUTES.has(responseRoute) ? responseRoute : 'PENDING_ROUTE',
    progress: normalizeProgress(response.progress),
    outputFiles: response.output_files || {},
    error: response.error || response.output_warning || null,
    artifactsAvailable: response.artifacts_available === true,
    outputStatus: response.output_status || null
  };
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
  let latestResponse = statusResponse;
  if (statusResponse.status === 'COMPLETED') {
    const resultResponse = await aiMediaClient.getLyricsJobResult(job.ai_task_id);
    latestResponse = {
      ...statusResponse,
      ...resultResponse,
      output_files: resultResponse.output_files || statusResponse.output_files || {}
    };
  }

  const metadata = normalizedAiMetadata(latestResponse);
  await mediaAiRepository.updateJob(jobId, {
    aiTaskId: job.ai_task_id,
    routeType: metadata.routeType,
    status: metadata.status,
    progressPercent: metadata.progress,
    ...outputPaths(latestResponse),
    errorSummary: metadata.error
  });
  await persistTracks(mediaId, {
    status: metadata.status,
    output_files: metadata.outputFiles
  });

  return {
    job: await mediaAiRepository.findJobById(jobId),
    aiResponse: {
      taskId: job.ai_task_id,
      status: metadata.status,
      route: metadata.routeType === 'PENDING_ROUTE' ? null : metadata.routeType,
      progress: metadata.progress,
      outputFiles: metadata.outputFiles,
      artifactsAvailable: metadata.artifactsAvailable,
      outputStatus: metadata.outputStatus,
      outputWarning: latestResponse.output_warning || null
    }
  };
}

async function listLyrics(id) {
  const mediaId = validateMediaId(id);
  await requireMediaItem(mediaId);
  return mediaAiRepository.listLyricsByMediaId(mediaId);
}

async function listSubtitles(id) {
  const mediaId = validateMediaId(id);
  await requireMediaItem(mediaId);
  return mediaAiRepository.listSubtitlesByMediaId(mediaId);
}

module.exports = {
  generateLyrics,
  listJobs,
  getJob,
  syncJob,
  listLyrics,
  listSubtitles
};
