const crypto = require('crypto');
const path = require('path');

const FILE_DIRECTORIES = {
  AUDIO: 'audio',
  COVER_IMAGE: 'images'
};

function normalizeExtension(extension) {
  const value = String(extension || '').trim().toLowerCase();
  if (!/^\.[a-z0-9]{1,10}$/.test(value)) {
    throw new Error('Invalid storage object extension');
  }
  return value;
}

function assertSafeObjectKey(objectKey) {
  const normalized = String(objectKey || '').replace(/\\/g, '/');
  if (!normalized
      || normalized.startsWith('/')
      || normalized.includes('\0')
      || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
      || path.posix.normalize(normalized) !== normalized) {
    throw new Error('Invalid storage object key');
  }
  return normalized;
}

function buildObjectKey({
  fileType,
  extension,
  id = crypto.randomUUID(),
  now = new Date()
}) {
  const directory = FILE_DIRECTORIES[fileType];
  if (!directory) {
    throw new Error('Unsupported file type for storage object key');
  }
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return assertSafeObjectKey(
    `${directory}/${year}/${month}/${String(id)}${normalizeExtension(extension)}`
  );
}

function sanitizeOriginalName(value) {
  const baseName = path.basename(String(value || 'upload'))
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (baseName || 'upload').slice(0, 255);
}

module.exports = {
  assertSafeObjectKey,
  buildObjectKey,
  sanitizeOriginalName
};
