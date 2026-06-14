const express = require('express');

const controller = require('../controllers/internalAi.controller');
const { requireAiMediaSecret } = require('../middlewares/internalAi.middleware');

const router = express.Router();

router.get('/media/files/:fileId/ai-source', requireAiMediaSecret, controller.streamSource);

module.exports = router;
