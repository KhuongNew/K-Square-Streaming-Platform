const express = require('express');

const router = express.Router();

function health(req, res) {
  res.json({
    status: 'ok',
    service: 'api-gateway',
    timestamp: new Date().toISOString()
  });
}

router.get('/health', health);
router.get('/api/gateway/health', health);

module.exports = router;
