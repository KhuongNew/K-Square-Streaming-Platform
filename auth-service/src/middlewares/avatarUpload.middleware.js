const multer = require('multer');
const maxBytes = Number(process.env.AUTH_AVATAR_MAX_BYTES || 2097152);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1, fields: 0 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      const error = new Error('Avatar type is not supported');
      error.statusCode = 400; error.code = 'INVALID_AVATAR';
      callback(error);
      return;
    }
    callback(null, true);
  }
});

module.exports = upload.single('avatar');
