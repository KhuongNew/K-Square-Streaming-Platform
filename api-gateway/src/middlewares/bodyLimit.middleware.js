function parseByteLimit(value, fallbackBytes) {
  const match = String(value || '').trim().match(/^(\d+)(b|kb|mb)?$/i);
  if (!match) {
    return fallbackBytes;
  }

  const amount = Number(match[1]);
  const unit = String(match[2] || 'b').toLowerCase();
  const multiplier = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024
  }[unit];

  return Number.isSafeInteger(amount) && amount > 0
    ? amount * multiplier
    : fallbackBytes;
}

function enforceBodySize(req, res, next) {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  const isLimitedBody = contentType.includes('application/json')
    || contentType.includes('+json')
    || contentType.includes('application/x-www-form-urlencoded');

  if (!isLimitedBody) {
    return next();
  }

  const contentLength = Number(req.headers['content-length']);
  const maxBytes = parseByteLimit(process.env.JSON_BODY_LIMIT, 1024 * 1024);

  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return res.status(413).json({
      error: {
        code: 'REQUEST_TOO_LARGE',
        message: `Request body exceeds the ${process.env.JSON_BODY_LIMIT || '1mb'} limit`
      }
    });
  }

  return next();
}

module.exports = {
  enforceBodySize
};
