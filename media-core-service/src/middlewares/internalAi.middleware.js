const crypto = require('crypto');

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length
    && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireAiMediaSecret(req, res, next) {
  const configured = String(process.env.AI_MEDIA_INTERNAL_SECRET || '').trim();
  const provided = req.get('x-ai-media-secret');

  if (!configured || !provided || !safeEqual(configured, provided)) {
    return res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Internal AI media authentication required'
      }
    });
  }

  return next();
}

module.exports = { requireAiMediaSecret };
