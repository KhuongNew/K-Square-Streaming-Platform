function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found'
    }
  });
}

function errorHandler(error, req, res, next) {
  let statusCode = error.statusCode || 500;
  let code = error.code || 'INTERNAL_ERROR';
  const safeOperationalCodes = new Set([
    'AI_MEDIA_INTEGRATION_DISABLED',
    'AI_MEDIA_CONFIG_ERROR',
    'AI_MEDIA_REQUEST_FAILED',
    'AI_MEDIA_INVALID_RESPONSE',
    'AI_MEDIA_TIMEOUT',
    'AI_MEDIA_UNAVAILABLE',
    'AI_ARTIFACT_NOT_FOUND',
    'AI_OUTPUT_UNAVAILABLE',
    'AI_MODEL_BLOB_CORRUPTED',
    'AI_MODEL_SHA256_MISMATCH',
    'STORAGE_UNAVAILABLE'
  ]);
  let message = statusCode >= 500 && !safeOperationalCodes.has(code)
    ? 'Internal server error'
    : error.message;

  if (error.name === 'MulterError') {
    statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    code = error.code === 'LIMIT_FILE_SIZE' ? 'UPLOAD_TOO_LARGE' : 'UPLOAD_ERROR';
    message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds the configured maximum size'
      : error.message;
  }

  if (error.code === 'ER_DUP_ENTRY') {
    statusCode = 409;
    code = 'DUPLICATE_RESOURCE';
    message = 'A media item with the same unique value already exists';
  }

  if (error.code === 'ER_NO_REFERENCED_ROW_2') {
    statusCode = 400;
    code = 'INVALID_REFERENCE';
    message = 'A referenced media resource does not exist';
  }

  const response = {
    error: {
      code,
      message
    }
  };

  if (error.details !== undefined) {
    response.error.details = error.details;
  }

  if (process.env.NODE_ENV !== 'production' && error.stack) {
    response.error.stack = error.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
