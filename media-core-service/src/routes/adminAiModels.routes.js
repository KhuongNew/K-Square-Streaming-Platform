const crypto = require('crypto');
const path = require('path');
const express = require('express');
const multer = require('multer');

const controller = require('../controllers/aiModel.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');
const { temporaryDirectory } = require('../config/storage');
const { MAX_AI_MODEL_UPLOAD_BYTES } = require('../constants/smartMood.constants');

const modelStorage = multer.diskStorage({
  destination(req, file, callback) {
    callback(null, temporaryDirectory);
  },
  filename(req, file, callback) {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
    callback(null, `ai-model-${crypto.randomUUID()}${ext}.upload`);
  }
});

const uploadModelFile = multer({
  storage: modelStorage,
  limits: {
    files: 1,
    fileSize: MAX_AI_MODEL_UPLOAD_BYTES
  }
});

const router = express.Router();
router.use(requireAdminContext);

router.get('/ai-models', controller.listModels);
router.post('/ai-models/upload', uploadModelFile.single('model_file'), controller.uploadModel);
router.post('/ai-models/:id/activate', controller.activateModel);
router.get('/ai-models/segment-stats', controller.segmentStats);
router.get('/ai-models/feedback-export', controller.exportFeedback);
router.post('/ai-models/maintenance', controller.maintenance);
router.post('/media/:id/analyze-mood', controller.analyzeMediaMood);

module.exports = router;
