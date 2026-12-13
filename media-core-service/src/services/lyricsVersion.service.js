const aiMediaClient = require('../clients/aiMedia.client');
const mediaRepository = require('../repositories/media.repository');
const repository = require('../repositories/lyricsVersion.repository');
const playbackService = require('./playback.service');
const {
  positiveId,
  normalizeLanguage,
  validateListQuery,
  validateCreateManualDraft,
  validateSaveDraft,
  normalizeLines
} = require('../validators/lyricsVersion.validator');

function httpError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function trustedAdmin(headers) {
  const id = Number(headers['x-user-id']);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw httpError(401, 'Authentication required', 'UNAUTHORIZED');
  }
  return { id };
}

async function requireMedia(mediaId) {
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

function versionDto(row, lines = undefined) {
  const dto = {
    id: Number(row.id),
    mediaId: Number(row.media_item_id),
    language: row.language,
    versionNumber: Number(row.version_number),
    status: row.status,
    sourceType: row.source_type,
    sourceAiJobId: row.source_ai_job_id === null ? null : Number(row.source_ai_job_id),
    sourceLyricsTrackId: row.source_lyrics_track_id === null
      ? null
      : Number(row.source_lyrics_track_id),
    revision: Number(row.revision),
    lineCount: row.line_count === undefined ? undefined : Number(row.line_count),
    startsAtMs: row.starts_at_ms === null || row.starts_at_ms === undefined
      ? null
      : Number(row.starts_at_ms),
    endsAtMs: row.ends_at_ms === null || row.ends_at_ms === undefined
      ? null
      : Number(row.ends_at_ms),
    createdBy: row.created_by === null ? null : Number(row.created_by),
    approvedBy: row.approved_by === null ? null : Number(row.approved_by),
    publishedBy: row.published_by === null ? null : Number(row.published_by),
    approvedAt: row.approved_at,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (lines !== undefined) {
    dto.lines = lines.map(lineDto);
  }
  return dto;
}

function lineDto(row) {
  return {
    index: Number(row.line_index),
    startMs: Number(row.start_ms),
    endMs: Number(row.end_ms),
    text: row.text
  };
}

async function listVersions(mediaIdValue, query) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  await requireMedia(mediaId);
  const filters = validateListQuery(query || {});
  const versions = await repository.listVersions(mediaId, filters);
  return { versions: versions.map((row) => versionDto(row)) };
}

async function getVersion(mediaIdValue, versionIdValue) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const versionId = positiveId(versionIdValue, 'versionId');
  await requireMedia(mediaId);
  const version = await repository.findVersion(mediaId, versionId);
  if (!version) throw httpError(404, 'Lyrics version not found', 'LYRICS_VERSION_NOT_FOUND');
  const lines = await repository.linesForVersion(versionId);
  return { version: versionDto(version, lines) };
}

async function createManualDraft(mediaIdValue, payload, headers) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const admin = trustedAdmin(headers);
  await requireMedia(mediaId);
  const value = validateCreateManualDraft(payload);
  if (value.sourceType !== 'MANUAL' && value.sourceType !== 'IMPORT') {
    throw httpError(400, 'Manual draft sourceType must be MANUAL or IMPORT', 'VALIDATION_ERROR');
  }
  const version = await repository.withTransaction((connection) => repository.createVersion({
    mediaId,
    language: value.language,
    sourceType: value.sourceType,
    createdBy: admin.id,
    lines: value.lines
  }, connection));
  return { version: versionDto(version, value.lines.map((line) => ({
    line_index: line.index,
    start_ms: line.startMs,
    end_ms: line.endMs,
    text: line.text
  }))) };
}

async function saveDraft(mediaIdValue, versionIdValue, payload) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const versionId = positiveId(versionIdValue, 'versionId');
  await requireMedia(mediaId);
  const value = validateSaveDraft(payload);
  const version = await repository.withTransaction(async (connection) => {
    const existing = await repository.findVersion(mediaId, versionId, connection, true);
    if (!existing) throw httpError(404, 'Lyrics version not found', 'LYRICS_VERSION_NOT_FOUND');
    if (existing.status !== 'DRAFT') {
      throw httpError(409, 'Only DRAFT lyrics versions can be edited', 'LYRICS_VERSION_NOT_EDITABLE');
    }
    const result = await repository.saveDraft(
      mediaId,
      versionId,
      value.expectedRevision,
      value.language,
      value.lines,
      connection
    );
    if (result && result.stale) {
      throw httpError(409, 'Lyrics version revision is stale', 'LYRICS_REVISION_CONFLICT');
    }
    return result;
  });
  const lines = await repository.linesForVersion(versionId);
  return { version: versionDto(version, lines) };
}

async function transition(mediaIdValue, versionIdValue, action, headers) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const versionId = positiveId(versionIdValue, 'versionId');
  const admin = trustedAdmin(headers);
  await requireMedia(mediaId);
  const version = await repository.withTransaction(async (connection) => {
    const existing = await repository.findVersion(mediaId, versionId, connection, true);
    if (!existing) throw httpError(404, 'Lyrics version not found', 'LYRICS_VERSION_NOT_FOUND');

    if (action === 'approve') {
      if (existing.status !== 'DRAFT') {
        throw httpError(409, 'Only DRAFT lyrics versions can be approved', 'INVALID_LYRICS_STATE');
      }
      return repository.updateStatus(mediaId, versionId, {
        status: 'APPROVED',
        approvedBy: admin.id
      }, connection);
    }

    if (action === 'reject') {
      if (!['DRAFT', 'APPROVED'].includes(existing.status)) {
        throw httpError(409, 'Only DRAFT or APPROVED lyrics versions can be rejected', 'INVALID_LYRICS_STATE');
      }
      return repository.updateStatus(mediaId, versionId, { status: 'REJECTED' }, connection);
    }

    if (action === 'publish') {
      if (!['APPROVED', 'UNPUBLISHED'].includes(existing.status)) {
        throw httpError(409, 'Only APPROVED or UNPUBLISHED lyrics versions can be published', 'INVALID_LYRICS_STATE');
      }
      await repository.lockLanguageVersions(mediaId, existing.language, connection);
      await repository.unpublishLanguage(mediaId, existing.language, versionId, connection);
      return repository.updateStatus(mediaId, versionId, {
        status: 'PUBLISHED',
        publishedBy: admin.id
      }, connection);
    }

    if (action === 'unpublish') {
      if (existing.status !== 'PUBLISHED') {
        throw httpError(409, 'Only PUBLISHED lyrics versions can be unpublished', 'INVALID_LYRICS_STATE');
      }
      return repository.updateStatus(mediaId, versionId, { status: 'UNPUBLISHED' }, connection);
    }

    throw httpError(400, 'Unsupported lyrics transition', 'VALIDATION_ERROR');
  });
  return { version: versionDto(version) };
}

async function cloneDraft(mediaIdValue, versionIdValue, headers) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const versionId = positiveId(versionIdValue, 'versionId');
  const admin = trustedAdmin(headers);
  await requireMedia(mediaId);
  const version = await repository.withTransaction(async (connection) => {
    const existing = await repository.findVersion(mediaId, versionId, connection, true);
    if (!existing) throw httpError(404, 'Lyrics version not found', 'LYRICS_VERSION_NOT_FOUND');
    const lines = await repository.linesForVersion(versionId, connection);
    return repository.createVersion({
      mediaId,
      language: existing.language,
      sourceType: existing.source_type,
      sourceAiJobId: existing.source_ai_job_id,
      sourceLyricsTrackId: existing.source_lyrics_track_id,
      createdBy: admin.id,
      lines: lines.map(lineDto)
    }, connection);
  });
  const lines = await repository.linesForVersion(version.id);
  return { version: versionDto(version, lines) };
}

function parseStructuredJson(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value;
}

function candidateLineArrays(response) {
  const outputsJson = parseStructuredJson(response?.outputs?.json);
  const outputFilesJson = parseStructuredJson(response?.output_files?.json);
  const resultJson = parseStructuredJson(response?.result?.outputs?.json);
  const candidates = [
    outputsJson,
    outputFilesJson,
    resultJson,
    response?.segments,
    response?.result?.segments
  ].filter(Boolean);
  return candidates.flatMap((candidate) => {
    if (Array.isArray(candidate)) return [candidate];
    if (Array.isArray(candidate.segments)) return [candidate.segments];
    if (Array.isArray(candidate.lines)) return [candidate.lines];
    return [];
  });
}

function toMilliseconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return NaN;
  return Number.isSafeInteger(number) && number > 10000
    ? number
    : Math.round(number * 1000);
}

function extractTimedLines(response) {
  for (const lines of candidateLineArrays(response)) {
    try {
      return normalizeLines(lines.map((line, index) => {
        const startMs = line.startMs === undefined ? toMilliseconds(line.start) : Number(line.startMs);
        const rawEndMs = line.endMs === undefined ? toMilliseconds(line.end) : Number(line.endMs);
        const endMs = Number.isSafeInteger(startMs) && startMs >= 0
          ? (Number.isFinite(rawEndMs) ? Math.max(Math.round(rawEndMs), startMs + 100) : startMs + 1000)
          : rawEndMs;
        return {
          index: line.index === undefined ? index : Number(line.index),
          startMs,
          endMs,
          text: line.text
        };
      }));
    } catch {
      // Try the next known structured candidate.
    }
  }
  return [];
}

async function streamToText(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function importDraftFromCompletedAiJob({ mediaId, job, response }) {
  if (!job || job.status !== 'COMPLETED') return null;
  const existing = await repository.findVersionBySourceJob(mediaId, job.id);
  if (existing) return existing;

  let latestResponse = response || {};
  let lines = extractTimedLines(latestResponse);
  if (!lines.length && job.ai_task_id && job.output_json_url) {
    try {
      const artifact = await aiMediaClient.getLyricsJobOutput(job.ai_task_id, 'json');
      const jsonText = await streamToText(artifact.stream);
      latestResponse = { outputs: { json: jsonText } };
      lines = extractTimedLines(latestResponse);
    } catch (error) {
      return null;
    }
  }
  if (!lines.length) return null;

  return repository.withTransaction(async (connection) => {
    const duplicate = await repository.findVersionBySourceJob(mediaId, job.id, connection);
    if (duplicate) return duplicate;
    return repository.createVersion({
      mediaId,
      language: 'und',
      sourceType: 'AI',
      sourceAiJobId: job.id,
      createdBy: job.requested_by_user_id || null,
      lines
    }, connection);
  });
}

async function publicTimedLyrics(mediaIdValue, query, headers) {
  const mediaId = positiveId(mediaIdValue, 'mediaId');
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  await playbackService.enforceAccess(mediaItem, headers);
  const language = query?.language ? normalizeLanguage(query.language) : null;
  const version = await repository.findPublished(mediaId, language);
  if (!version) {
    throw httpError(404, 'Published lyrics were not found', 'PUBLISHED_LYRICS_NOT_FOUND');
  }
  const lines = await repository.linesForVersion(version.id);
  return {
    mediaId,
    language: version.language,
    version: Number(version.version_number),
    publishedAt: version.published_at,
    lines: lines.map(lineDto)
  };
}

module.exports = {
  listVersions,
  getVersion,
  createManualDraft,
  saveDraft,
  transition,
  cloneDraft,
  importDraftFromCompletedAiJob,
  publicTimedLyrics,
  extractTimedLines
};
