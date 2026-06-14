const express = require('express');

const mediaAiController = require('../controllers/mediaAi.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');

const router = express.Router();

router.post('/:id/lyrics/generate', requireAdminContext, mediaAiController.generateLyrics);
router.get('/:id/ai-jobs', requireAdminContext, mediaAiController.listJobs);
router.get('/:id/ai-jobs/:jobId/sync', requireAdminContext, mediaAiController.syncJob);
router.get(
  '/:id/ai-jobs/:jobId/outputs/:format',
  requireAdminContext,
  mediaAiController.getJobOutput
);
router.get('/:id/ai-jobs/:jobId', requireAdminContext, mediaAiController.getJob);
router.get('/:id/lyrics', mediaAiController.listLyrics);
router.get('/:id/subtitles', mediaAiController.listSubtitles);

module.exports = router;
