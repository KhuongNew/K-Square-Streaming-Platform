const fs = require('fs');
const path = require('path');

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const serviceRoot = path.resolve(__dirname, '..', '..');
const configuredRoot = process.env.MEDIA_STORAGE_LOCAL_ROOT
  || process.env.LOCAL_STORAGE_ROOT
  || 'storage/uploads';
const storageRoot = path.isAbsolute(configuredRoot)
  ? path.resolve(configuredRoot)
  : path.resolve(serviceRoot, configuredRoot);
const audioDirectory = path.join(storageRoot, 'audio');
const imageDirectory = path.join(storageRoot, 'images');
const temporaryDirectory = path.join(storageRoot, '.tmp');
const maxAudioUploadBytes = Math.floor(
  positiveNumber(process.env.MAX_AUDIO_UPLOAD_MB, 100) * 1024 * 1024
);
const maxImageUploadBytes = Math.floor(
  positiveNumber(process.env.MAX_IMAGE_UPLOAD_MB, 10) * 1024 * 1024
);
const maxVideoUploadBytes = Math.floor(
  positiveNumber(process.env.MAX_VIDEO_UPLOAD_MB, 500) * 1024 * 1024
);
const publicMediaBaseUrl = String(
  process.env.PUBLIC_MEDIA_BASE_URL || ''
).replace(/\/+$/, '');
const storageDriver = String(process.env.MEDIA_STORAGE_DRIVER || 'local')
  .trim()
  .toLowerCase();

for (const directory of [audioDirectory, imageDirectory, temporaryDirectory]) {
  fs.mkdirSync(directory, { recursive: true });
}

function resolveStoragePath(relativePath) {
  const absolutePath = path.resolve(storageRoot, relativePath);
  const relative = path.relative(storageRoot, absolutePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  return absolutePath;
}

module.exports = {
  storageRoot,
  audioDirectory,
  imageDirectory,
  temporaryDirectory,
  maxAudioUploadBytes,
  maxImageUploadBytes,
  maxVideoUploadBytes,
  maxUploadBytes: Math.max(maxAudioUploadBytes, maxImageUploadBytes, maxVideoUploadBytes),
  publicMediaBaseUrl,
  storageDriver,
  resolveStoragePath
};
