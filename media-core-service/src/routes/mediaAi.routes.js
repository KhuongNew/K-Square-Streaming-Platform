const express = require('express');

const mediaAiController = require('../controllers/mediaAi.controller');

const router = express.Router();

router.post('/:id/lyrics/generate', mediaAiController.generateLyrics);
router.get('/:id/ai-jobs', mediaAiController.listJobs);
router.get('/:id/ai-jobs/:jobId/sync', mediaAiController.syncJob);
router.get('/:id/ai-jobs/:jobId/outputs/:format', mediaAiController.getJobOutput);
router.get('/:id/ai-jobs/:jobId', mediaAiController.getJob);
router.get('/:id/lyrics', mediaAiController.listLyrics);
router.get('/:id/subtitles', mediaAiController.listSubtitles);

module.exports = router;
