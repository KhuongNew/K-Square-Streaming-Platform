const crypto = require('crypto');
const fs = require('fs');

const mediaRepository = require('../repositories/media.repository');
const mediaFileRepository = require('../repositories/mediaFile.repository');
const searchSyncService = require('./searchSync.service');
const {
  maxAudioUploadBytes,
  maxImageUploadBytes,
  maxVideoUploadBytes,
  publicMediaBaseUrl
} = require('../config/storage');
const {
  getStorageProvider,
  getStorageProviderForFile
} = require('../storage/storageProvider.factory');
const { StorageObjectNotFoundError } = require('../storage/storage.errors');
const { buildObjectKey, sanitizeOriginalName } = require('../storage/objectKey');
const { putAndPersist } = require('../storage/persistedUpload');
const { inspectMediaFile } = require('../utils/mediaFileInspection');
const playbackService = require('./playback.service');
const aiModelService = require('./aiModel.service');
const {
  validateMediaId,
  validateFileId,
  validateFileType
} = require('../validators/mediaFile.validator');

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function isTrustedAdmin(headers) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const roles = String(headers['x-user-roles'] || '')
    .split(',')
    .map((role) => role.trim().toUpperCase());
  return headers['x-gateway-auth'] === 'true'
    && headers['x-auth-context-secret'] === expected
    && roles.includes('ADMIN');
}

async function enforceFileAccess(mediaItem, headers) {
  if (isTrustedAdmin(headers)) return;
  await playbackService.enforceAccess(mediaItem, headers);
}

async function requireMediaItem(mediaId) {
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

async function validateUpload(fileType, file) {
  if (!file) {
    throw createHttpError(400, 'Multipart field "file" is required', 'UPLOAD_FILE_REQUIRED');
  }
  const inspection = await inspectMediaFile(file.path, fileType);
  if (!inspection || inspection.category !== fileType) {
    throw createHttpError(
      415,
      `Uploaded file content is not supported for ${fileType}`,
      'UPLOAD_MIME_MISMATCH'
    );
  }
  if (file.mimetype && file.mimetype !== inspection.mimeType) {
    throw createHttpError(
      415,
      'Declared MIME type does not match uploaded file content',
      'UPLOAD_MIME_MISMATCH'
    );
  }

  const maxBytes = fileType === 'AUDIO'
    ? maxAudioUploadBytes
    : fileType === 'VIDEO'
      ? maxVideoUploadBytes
      : maxImageUploadBytes;
  if (file.size > maxBytes) {
    throw createHttpError(
      413,
      `${fileType} upload exceeds the configured size limit`,
      'UPLOAD_TOO_LARGE'
    );
  }
  return inspection;
}

async function checksum(filePath) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function toApiFile(file) {
  return {
    id: file.id,
    media_item_id: file.media_item_id,
    file_type: file.file_type,
    quality: file.quality,
    mime_type: file.mime_type,
    storage_provider: file.storage_type,
    storage_driver: file.storage_driver || (
      file.storage_type === 'LOCAL' ? 'local' : null
    ),
    size_bytes: file.file_size,
    checksum: file.checksum,
    original_name: file.original_name,
    is_default: Boolean(file.is_default),
    status: file.status,
    access_url: `${publicMediaBaseUrl}/api/media/files/${file.id}/download`,
    download_url: `${publicMediaBaseUrl}/api/media/files/${file.id}/download`,
    created_at: file.created_at,
    updated_at: file.updated_at
  };
}

async function uploadMediaFile(id, payload, file) {
  const mediaId = validateMediaId(id);
  const fileType = validateFileType(payload.fileType);
  const mediaItem = await requireMediaItem(mediaId);
  if (fileType === 'VIDEO' && mediaItem.media_type !== 'VIDEO') {
    if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
    throw createHttpError(409, 'VIDEO files can only be uploaded to VIDEO media', 'VIDEO_MEDIA_REQUIRED');
  }

  let inspection;
  try {
    inspection = await validateUpload(fileType, file);
  } catch (error) {
    if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
    throw error;
  }

  try {
    const provider = getStorageProvider();
    const objectKey = buildObjectKey({
      fileType,
      extension: inspection.extension
    });
    const fileChecksum = await checksum(file.path);
    const isDefault = fileType === 'AUDIO' || fileType === 'VIDEO'
      ? !(await mediaFileRepository.hasDefaultFileType(mediaId, fileType))
      : false;

    const created = await putAndPersist({
      provider,
      sourcePath: file.path,
      objectKey,
      size: file.size,
      contentType: inspection.mimeType,
      persist: () => mediaFileRepository.create({
        mediaId,
        fileType,
        quality: fileType === 'AUDIO' ? 'ORIGINAL' : null,
        mimeType: inspection.mimeType,
        storageType: provider.storageType,
        storageDriver: provider.driver,
        objectKey,
        storagePath: provider.driver === 'local' ? objectKey : null,
        storageUrl: provider.storageUrl(objectKey),
        fileSize: file.size,
        checksum: fileChecksum,
        originalName: sanitizeOriginalName(file.originalname),
        isDefault
      })
    });

    const apiFile = toApiFile(created);
    if (fileType === 'COVER_IMAGE') {
      await mediaRepository.update(mediaId, {
        coverUrl: `/api/media/files/${created.id}/download`
      });
      const updatedMedia = await mediaRepository.findById(mediaId);
      if (updatedMedia) {
        await searchSyncService.syncMedia(updatedMedia);
      }
    }

    if (fileType === 'AUDIO' && mediaItem.media_type === 'AUDIO') {
      const moodAnalysis = await aiModelService.analyzeMediaFileMood(
        mediaId,
        created.id,
        { bestEffort: true }
      );
      apiFile.mood_analysis = moodAnalysis;
      if (moodAnalysis?.status === 'COMPLETED') {
        const updatedMedia = await mediaRepository.findById(mediaId);
        if (updatedMedia) {
          await searchSyncService.syncMedia(updatedMedia);
        }
      }
    }

    console.info(`[storage] upload driver=${provider.driver} key=${objectKey}`);
    return apiFile;
  } catch (error) {
    await fs.promises.unlink(file.path).catch(() => {});
    throw error;
  }
}

async function listMediaFiles(id, headers = {}) {
  const mediaId = validateMediaId(id);
  const mediaItem = await requireMediaItem(mediaId);
  await enforceFileAccess(mediaItem, headers);
  const files = await mediaFileRepository.listByMediaId(mediaId);
  return files.map(toApiFile);
}

async function getDownload(id, headers = {}) {
  const fileId = validateFileId(id);
  const file = await mediaFileRepository.findById(fileId);
  if (!file || file.status !== 'ACTIVE') {
    throw createHttpError(404, 'Media file not found', 'MEDIA_FILE_NOT_FOUND');
  }
  const mediaItem = await requireMediaItem(Number(file.media_item_id));
  const isPublicCover = file.file_type === 'COVER_IMAGE'
    && mediaItem.status === 'ACTIVE'
    && mediaItem.visibility === 'PUBLIC';
  if (!isPublicCover) {
    await enforceFileAccess(mediaItem, headers);
  }

  try {
    const { provider, objectKey } = getStorageProviderForFile(file);
    const stat = await provider.statObject(objectKey);
    const stream = await provider.getObjectStream(objectKey);
    return {
      stream,
      size: stat.size,
      mimeType: file.mime_type,
      downloadName: file.original_name || 'media-download'
    };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw createHttpError(404, 'Stored media file is missing', 'STORAGE_FILE_MISSING');
    }
    throw error;
  }
}

async function getAiSource(id) {
  const fileId = validateFileId(id);
  const file = await mediaFileRepository.findById(fileId);
  if (!file || file.status !== 'ACTIVE' || file.file_type !== 'AUDIO') {
    throw createHttpError(404, 'Media audio source not found', 'MEDIA_FILE_NOT_FOUND');
  }

  try {
    const { provider, objectKey } = getStorageProviderForFile(file);
    const stat = await provider.statObject(objectKey);
    const stream = await provider.getObjectStream(objectKey);
    console.info(`[storage] ai-source driver=${provider.driver} key=${objectKey}`);
    return {
      fileId,
      stream,
      size: stat.size,
      mimeType: file.mime_type
    };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw createHttpError(404, 'Stored media audio source is missing', 'STORAGE_FILE_MISSING');
    }
    throw error;
  }
}

async function deleteMediaFile(mediaIdValue, fileIdValue) {
  const mediaId = validateMediaId(mediaIdValue);
  const fileId = validateFileId(fileIdValue);
  await requireMediaItem(mediaId);

  const file = await mediaFileRepository.findByMediaAndId(mediaId, fileId);
  if (!file) {
    throw createHttpError(404, 'Media file not found', 'MEDIA_FILE_NOT_FOUND');
  }

  const { provider, objectKey } = getStorageProviderForFile(file);
  await provider.deleteObject(objectKey);
  await mediaFileRepository.remove(fileId);
  console.info(`[storage] delete driver=${provider.driver} key=${objectKey}`);
  return {
    fileId,
    deleted: true,
    message: 'Media file deleted successfully'
  };
}

module.exports = {
  uploadMediaFile,
  listMediaFiles,
  getDownload,
  getAiSource,
  deleteMediaFile
};
