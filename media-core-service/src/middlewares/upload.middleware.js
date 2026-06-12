const crypto = require('crypto');
const path = require('path');
const multer = require('multer');

const {
  maxUploadBytes,
  temporaryDirectory
} = require('../config/storage');

const acceptedMimeTypes = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

const storage = multer.diskStorage({
  destination(req, file, callback) {
    callback(null, temporaryDirectory);
  },
  filename(req, file, callback) {
    callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}.upload`);
  }
});

const upload = multer({
  storage,
  limits: {
    files: 1,
    fileSize: maxUploadBytes
  },
  fileFilter(req, file, callback) {
    if (!acceptedMimeTypes.has(file.mimetype)) {
      const error = new Error('Unsupported upload MIME type');
      error.statusCode = 415;
      error.code = 'UNSUPPORTED_FILE_TYPE';
      callback(error);
      return;
    }
    callback(null, true);
  }
});

module.exports = upload;
