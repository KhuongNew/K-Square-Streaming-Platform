const ALLOWED_FIELDS = new Set(['displayName', 'bio']);

function validationError(message, code = 'VALIDATION_ERROR') {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = code;
  return error;
}

function validateProfileUpdate(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw validationError('Request body must be a JSON object');
  }
  const keys = Object.keys(payload);
  const unknown = keys.filter((key) => !ALLOWED_FIELDS.has(key));
  if (unknown.length) throw validationError(`Unsupported profile fields: ${unknown.join(', ')}`);
  if (!keys.length) throw validationError('At least one profile field is required');
  const values = {};
  if (Object.prototype.hasOwnProperty.call(payload, 'displayName')) {
    if (payload.displayName === null) values.display_name = null;
    else {
      const value = typeof payload.displayName === 'string' ? payload.displayName.trim() : '';
      if (!value || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) {
        throw validationError('displayName must be null or 1-80 visible characters');
      }
      values.display_name = value;
    }
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'bio')) {
    if (typeof payload.bio !== 'string') throw validationError('bio must be a string');
    const value = payload.bio.trim();
    if (value.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
      throw validationError('bio must be plain text up to 500 characters');
    }
    values.bio = value;
  }
  return values;
}

function detectAvatar(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw validationError('Avatar file is empty', 'INVALID_AVATAR');
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  throw validationError('Avatar must be a valid JPEG, PNG, or WebP image', 'INVALID_AVATAR');
}

function validateAvatar(file) {
  if (!file) throw validationError('avatar file is required', 'AVATAR_REQUIRED');
  const maxBytes = Number(process.env.AUTH_AVATAR_MAX_BYTES || 2097152);
  if (!Number.isSafeInteger(file.size) || file.size < 1) {
    throw validationError('Avatar file is empty', 'INVALID_AVATAR');
  }
  if (file.size > maxBytes) {
    const error = validationError('Avatar exceeds the configured maximum size', 'AVATAR_TOO_LARGE');
    error.statusCode = 413;
    throw error;
  }
  const detected = detectAvatar(file.buffer);
  if (file.mimetype !== detected.mimeType) {
    throw validationError('Declared avatar type does not match file content', 'INVALID_AVATAR');
  }
  return { ...detected, size: file.size };
}

module.exports = { validateProfileUpdate, validateAvatar, detectAvatar };
