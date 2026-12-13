const express = require('express');

const mediaAiController = require('../controllers/mediaAi.controller');
const lyricsVersionController = require('../controllers/lyricsVersion.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');

const router = express.Router();

router.get('/admin/ai/remote-session', requireAdminContext, mediaAiController.getRemoteSession);
router.put('/admin/ai/remote-session', requireAdminContext, mediaAiController.updateRemoteSession);
router.post('/admin/ai/remote-session/test', requireAdminContext, mediaAiController.testRemoteSession);
router.delete('/admin/ai/remote-session', requireAdminContext, mediaAiController.clearRemoteSession);

router.get('/admin/:mediaId/lyrics/versions', requireAdminContext, lyricsVersionController.listVersions);
router.post('/admin/:mediaId/lyrics/versions', requireAdminContext, lyricsVersionController.createManualDraft);
router.get(
  '/admin/:mediaId/lyrics/versions/:versionId',
  requireAdminContext,
  lyricsVersionController.getVersion
);
router.put(
  '/admin/:mediaId/lyrics/versions/:versionId',
  requireAdminContext,
  lyricsVersionController.saveDraft
);
router.post(
  '/admin/:mediaId/lyrics/versions/:versionId/approve',
  requireAdminContext,
  lyricsVersionController.approve
);
router.post(
  '/admin/:mediaId/lyrics/versions/:versionId/reject',
  requireAdminContext,
  lyricsVersionController.reject
);
router.post(
  '/admin/:mediaId/lyrics/versions/:versionId/publish',
  requireAdminContext,
  lyricsVersionController.publish
);
router.post(
  '/admin/:mediaId/lyrics/versions/:versionId/unpublish',
  requireAdminContext,
  lyricsVersionController.unpublish
);
router.post(
  '/admin/:mediaId/lyrics/versions/:versionId/clone-draft',
  requireAdminContext,
  lyricsVersionController.cloneDraft
);

router.post('/:id/lyrics/generate', requireAdminContext, mediaAiController.generateLyrics);
router.get('/:id/ai-jobs', requireAdminContext, mediaAiController.listJobs);
router.get('/:id/ai-jobs/:jobId/sync', requireAdminContext, mediaAiController.syncJob);
router.get(
  '/:id/ai-jobs/:jobId/lyrics-preview',
  requireAdminContext,
  mediaAiController.getLyricsPreview
);
router.get(
  '/:id/ai-jobs/:jobId/outputs/:format',
  requireAdminContext,
  mediaAiController.getJobOutput
);
router.get('/:id/ai-jobs/:jobId', requireAdminContext, mediaAiController.getJob);
router.get('/:mediaId/lyrics/timed', lyricsVersionController.publicTimedLyrics);
router.get('/:id/lyrics', mediaAiController.listLyrics);
router.get('/:id/subtitles', mediaAiController.listSubtitles);

module.exports = router;
