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
  let message = error.message;
  if (error.name === 'MulterError') {
    statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    code = error.code === 'LIMIT_FILE_SIZE' ? 'AVATAR_TOO_LARGE' : 'INVALID_AVATAR';
    message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Avatar exceeds the configured maximum size'
      : 'Invalid avatar upload';
  }
  const response = {
    error: {
      code,
      message: statusCode >= 500 && !error.expose
        ? 'Internal server error'
        : message
    }
  };

  if (
    String(process.env.INCLUDE_ERROR_STACK || 'false').toLowerCase() === 'true'
    && error.stack
  ) {
    response.error.stack = error.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
