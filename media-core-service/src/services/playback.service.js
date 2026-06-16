const mediaRepository = require('../repositories/media.repository');
const mediaFileRepository = require('../repositories/mediaFile.repository');
const { validateId } = require('../validators/media.validator');
const { validateFileId } = require('../validators/mediaFile.validator');
const entitlementClient = require('../clients/entitlement.client');
const {
  getStorageProviderForFile
} = require('../storage/storageProvider.factory');
const { StorageObjectNotFoundError } = require('../storage/storage.errors');
const { parseRange } = require('../utils/httpRange');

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

async function readableStorageFile(file) {
  if (!file || file.status !== 'ACTIVE' || !['AUDIO', 'VIDEO'].includes(file.file_type)) {
    throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
  }
  try {
    const descriptor = getStorageProviderForFile(file);
    const stat = await descriptor.provider.statObject(descriptor.objectKey);
    return {
      file,
      provider: descriptor.provider,
      objectKey: descriptor.objectKey,
      size: stat.size
    };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw httpError(404, 'Stored media file is missing', 'STORAGE_FILE_MISSING');
    }
    throw error;
  }
}

async function getMediaAndFile(mediaIdValue, fileIdValue, headers) {
  const mediaId = validateId(mediaIdValue);
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  await enforceAccess(mediaItem, headers);

  const file = fileIdValue === undefined
    ? await mediaFileRepository.findPrimaryPlayableByMediaId(mediaId, mediaItem.media_type)
    : await mediaFileRepository.findById(validateFileId(fileIdValue));
  if (file && Number(file.media_item_id) !== mediaId) {
    throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
  }
  return { mediaItem, ...(await readableStorageFile(file)) };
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

async function getStream(mediaIdValue, fileIdValue, headers, rangeHeader) {
  let mediaId = mediaIdValue;
  if (mediaId === undefined) {
    const file = await mediaFileRepository.findById(validateFileId(fileIdValue));
    if (!file) throw httpError(404, 'Playable media file not found', 'PLAYABLE_FILE_NOT_FOUND');
    mediaId = file.media_item_id;
  }
  const result = await getMediaAndFile(mediaId, fileIdValue, headers);
  const range = parseRange(rangeHeader, result.size);
  const stream = range
    ? await result.provider.getRangedObjectStream(
      result.objectKey,
      range.start,
      range.end
    )
    : await result.provider.getObjectStream(result.objectKey);
  return { ...result, range, stream };
}

async function recordPlayStart(mediaId) {
  try {
    await mediaRepository.incrementPlayCount(mediaId);
  } catch (error) {
    console.warn(`[playback] Failed to increment play count for media ${mediaId}: ${error.message}`);
  }
}

module.exports = {
  enforceAccess,
  getPlayback,
  getStream,
  recordPlayStart
};
