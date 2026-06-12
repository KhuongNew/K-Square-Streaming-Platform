const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const mediaRepository = require('../repositories/media.repository');
const mediaFileRepository = require('../repositories/mediaFile.repository');
const {
  audioDirectory,
  imageDirectory,
  maxAudioUploadBytes,
  maxImageUploadBytes,
  publicMediaBaseUrl,
  resolveStoragePath,
  storageRoot
} = require('../config/storage');
const {
  validateMediaId,
  validateFileId,
  validateFileType
} = require('../validators/mediaFile.validator');

const MIME_TYPES = {
  AUDIO: new Set([
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/flac',
    'audio/mp4',
    'audio/aac',
    'audio/ogg'
  ]),
  COVER_IMAGE: new Set([
    'image/jpeg',
    'image/png',
    'image/webp'
  ])
};

const MIME_EXTENSIONS = {
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/flac': '.flac',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

async function removeIfPresent(filePath) {
  if (!filePath) {
    return;
  }
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

async function requireMediaItem(mediaId) {
  const mediaItem = await mediaRepository.findById(mediaId);
  if (!mediaItem || mediaItem.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return mediaItem;
}

function validateUpload(fileType, file) {
  if (!file) {
    throw createHttpError(400, 'Multipart field "file" is required', 'UPLOAD_FILE_REQUIRED');
  }
  if (!MIME_TYPES[fileType].has(file.mimetype)) {
    throw createHttpError(
      415,
      `${file.mimetype} is not supported for ${fileType}`,
      'UPLOAD_MIME_MISMATCH'
    );
  }

  const maxBytes = fileType === 'AUDIO' ? maxAudioUploadBytes : maxImageUploadBytes;
  if (file.size > maxBytes) {
    throw createHttpError(
      413,
      `${fileType} upload exceeds the configured size limit`,
      'UPLOAD_TOO_LARGE'
    );
  }
}

async function checksum(filePath) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function toRelativeStoragePath(absolutePath) {
  return path.relative(storageRoot, absolutePath).split(path.sep).join('/');
}

function toApiFile(file) {
  return {
    id: file.id,
    media_item_id: file.media_item_id,
    file_type: file.file_type,
    quality: file.quality,
    mime_type: file.mime_type,
    storage_provider: file.storage_type,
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
  let finalPath = null;

  try {
    await requireMediaItem(mediaId);
    validateUpload(fileType, file);

    const destination = fileType === 'AUDIO' ? audioDirectory : imageDirectory;
    const safeName = `${crypto.randomUUID()}${MIME_EXTENSIONS[file.mimetype]}`;
    finalPath = path.join(destination, safeName);
    await fs.promises.rename(file.path, finalPath);

    const isDefault = fileType === 'AUDIO'
      ? !(await mediaFileRepository.hasDefaultAudio(mediaId))
      : false;
    const created = await mediaFileRepository.create({
      mediaId,
      fileType,
      quality: fileType === 'AUDIO' ? 'ORIGINAL' : null,
      mimeType: file.mimetype,
      storagePath: toRelativeStoragePath(finalPath),
      storageUrl: finalPath,
      fileSize: file.size,
      checksum: await checksum(finalPath),
      originalName: path.basename(file.originalname).slice(0, 255),
      isDefault
    });

    return toApiFile(created);
  } catch (error) {
    await removeIfPresent(finalPath || file?.path);
    throw error;
  }
}

async function listMediaFiles(id) {
  const mediaId = validateMediaId(id);
  await requireMediaItem(mediaId);
  const files = await mediaFileRepository.listByMediaId(mediaId);
  return files.map(toApiFile);
}

async function getDownload(id) {
  const fileId = validateFileId(id);
  const file = await mediaFileRepository.findById(fileId);
  if (!file || file.status !== 'ACTIVE') {
    throw createHttpError(404, 'Media file not found', 'MEDIA_FILE_NOT_FOUND');
  }
  if (file.storage_type !== 'LOCAL' || !file.storage_path) {
    throw createHttpError(
      409,
      'Media file is not managed by local storage',
      'MEDIA_FILE_NOT_LOCAL'
    );
  }

  const absolutePath = resolveStoragePath(file.storage_path);
  if (!absolutePath) {
    throw createHttpError(409, 'Stored media path is invalid', 'INVALID_STORAGE_PATH');
  }

  try {
    await fs.promises.access(absolutePath, fs.constants.R_OK);
  } catch {
    throw createHttpError(404, 'Local media file is missing', 'LOCAL_FILE_MISSING');
  }

  return {
    absolutePath,
    downloadName: file.original_name || path.basename(absolutePath)
  };
}

async function deleteMediaFile(mediaIdValue, fileIdValue) {
  const mediaId = validateMediaId(mediaIdValue);
  const fileId = validateFileId(fileIdValue);
  await requireMediaItem(mediaId);

  const file = await mediaFileRepository.findByMediaAndId(mediaId, fileId);
  if (!file) {
    throw createHttpError(404, 'Media file not found', 'MEDIA_FILE_NOT_FOUND');
  }

  if (file.storage_type !== 'LOCAL' || !file.storage_path) {
    throw createHttpError(
      409,
      'Media file is not managed by local upload storage',
      'MEDIA_FILE_NOT_MANAGED'
    );
  }

  const absolutePath = resolveStoragePath(file.storage_path);
  if (!absolutePath) {
    throw createHttpError(409, 'Stored media path is invalid', 'INVALID_STORAGE_PATH');
  }
  await removeIfPresent(absolutePath);

  await mediaFileRepository.remove(fileId);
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
  deleteMediaFile
};
