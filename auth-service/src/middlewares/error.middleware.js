function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found'
    }
  });
}

function errorHandler(error, req, res, next) {
  const statusCode = error.statusCode || 500;
  const response = {
    error: {
      code: error.code || 'INTERNAL_ERROR',
      message: statusCode >= 500 && !error.expose
        ? 'Internal server error'
        : error.message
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
