const fs = require('fs');
const path = require('path');

const mediaRepository = require('../repositories/media.repository');
const mediaFileRepository = require('../repositories/mediaFile.repository');
const { resolveStoragePath } = require('../config/storage');
const { validateId } = require('../validators/media.validator');
const { validateFileId } = require('../validators/mediaFile.validator');
const entitlementClient = require('../clients/entitlement.client');

function httpError(statusCode, message, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.details = details;
  return error;
}

function trustedUser(headers) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const trusted = headers['x-gateway-auth'] === 'true'
    && headers['x-auth-context-secret'] === expected;
  const id = Number(headers['x-user-id']);
  if (!trusted || !Number.isSafeInteger(id) || id <= 0) return null;
  return {
    id,
    email: String(headers['x-user-email'] || ''),
    roles: String(headers['x-user-roles'] || '')
      .split(',')
      .map((role) => role.trim().toUpperCase())
      .filter(Boolean)
  };
}

async function enforceAccess(mediaItem, headers) {
  if (mediaItem.status !== 'ACTIVE' || mediaItem.visibility !== 'PUBLIC') {
    throw httpError(403, 'Media is not available for playback', 'MEDIA_NOT_PLAYABLE');
  }
  if (mediaItem.access_tier !== 'PREMIUM') return;

  const user = trustedUser(headers);
  if (!user) {
    throw httpError(401, 'Authentication required for premium media', 'PREMIUM_AUTH_REQUIRED');
  }
  if (user.roles.includes('PREMIUM') || user.roles.includes('ADMIN')) return;

  let entitlements;
  try {
    entitlements = await entitlementClient.getCurrentUserEntitlements(user);
  } catch (error) {
    throw httpError(
      503,
      'Premium entitlement could not be verified',
      error.code || 'ENTITLEMENT_CHECK_FAILED'
    );
  }
  if (!entitlements.premium) {
    throw httpError(403, 'Premium access required', 'PREMIUM_ACCESS_REQUIRED');
  }
}

async function readableLocalFile(file) {
  if (!file || file.status !== 'ACTIVE' || file.file_type === 'COVER_IMAGE') {
    throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
  }
  if (file.storage_type !== 'LOCAL' || !file.storage_path) {
    throw httpError(409, 'Playable file is not available in local storage', 'PLAYABLE_FILE_NOT_LOCAL');
  }
  const absolutePath = resolveStoragePath(file.storage_path);
  if (!absolutePath) {
    throw httpError(409, 'Stored media path is invalid', 'INVALID_STORAGE_PATH');
  }
  let stat;
  try {
    stat = await fs.promises.stat(absolutePath);
  } catch {
    throw httpError(404, 'Local media file is missing', 'LOCAL_FILE_MISSING');
  }
  if (!stat.isFile()) {
    throw httpError(404, 'Local media file is missing', 'LOCAL_FILE_MISSING');
  }
  return { file, absolutePath, size: stat.size };
}

async function getMediaAndFile(mediaIdValue, fileIdValue, headers) {
  const mediaId = validateId(mediaIdValue);
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  await enforceAccess(mediaItem, headers);

  const file = fileIdValue === undefined
    ? await mediaFileRepository.findPrimaryPlayableByMediaId(mediaId)
    : await mediaFileRepository.findById(validateFileId(fileIdValue));
  if (file && Number(file.media_item_id) !== mediaId) {
    throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
  }
  return { mediaItem, ...(await readableLocalFile(file)) };
}

async function getPlayback(mediaIdValue, headers) {
  const result = await getMediaAndFile(mediaIdValue, undefined, headers);
  const { mediaItem, file, size } = result;
  return {
    media: {
      id: mediaItem.id,
      title: mediaItem.title,
      mediaType: mediaItem.media_type,
      status: mediaItem.status,
      visibility: mediaItem.visibility,
      accessTier: mediaItem.access_tier,
      durationSeconds: mediaItem.duration_seconds,
      coverUrl: mediaItem.cover_url,
      playCount: Number(mediaItem.play_count || 0),
      lastPlayedAt: mediaItem.last_played_at
    },
    file: {
      fileId: file.id,
      mimeType: file.mime_type,
      fileSize: Number(size),
      originalName: file.original_name,
      quality: file.quality
    },
    streamUrl: `/api/media/${mediaItem.id}/stream`,
    access: {
      canPlay: true,
      requiresAuth: mediaItem.access_tier === 'PREMIUM',
      requiresPremium: mediaItem.access_tier === 'PREMIUM',
      reason: null
    }
  };
}

function parseRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) {
    throw httpError(416, 'Requested range is not satisfiable', 'INVALID_RANGE', { size });
  }

  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      throw httpError(416, 'Requested range is not satisfiable', 'INVALID_RANGE', { size });
    }
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || start >= size || end < start) {
    throw httpError(416, 'Requested range is not satisfiable', 'INVALID_RANGE', { size });
  }
  return { start, end: Math.min(end, size - 1) };
}

async function getStream(mediaIdValue, fileIdValue, headers, rangeHeader) {
  let mediaId = mediaIdValue;
  if (mediaId === undefined) {
    const file = await mediaFileRepository.findById(validateFileId(fileIdValue));
    if (!file) throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
    mediaId = file.media_item_id;
  }
  const result = await getMediaAndFile(mediaId, fileIdValue, headers);
  return { ...result, range: parseRange(rangeHeader, result.size) };
}

async function recordPlayStart(mediaId) {
  try {
    await mediaRepository.incrementPlayCount(mediaId);
  } catch (error) {
    console.warn(`[playback] Failed to increment play count for media ${mediaId}: ${error.message}`);
  }
}

module.exports = {
  getPlayback,
  getStream,
  recordPlayStart
};
