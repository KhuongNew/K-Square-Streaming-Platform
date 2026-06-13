const crypto = require('crypto');
const path = require('path');
const multer = require('multer');

const {
  maxUploadBytes,
  temporaryDirectory
} = require('../config/storage');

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
  }
});

module.exports = upload;
