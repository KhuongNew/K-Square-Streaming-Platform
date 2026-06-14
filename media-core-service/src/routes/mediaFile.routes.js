const express = require('express');

const mediaFileController = require('../controllers/mediaFile.controller');
const upload = require('../middlewares/upload.middleware');
const playbackController = require('../controllers/playback.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');

const router = express.Router();

router.get('/files/:fileId/download', mediaFileController.download);
router.get('/files/:fileId/stream', playbackController.streamFile);
router.get('/:id/playback', playbackController.playback);
router.get('/:id/stream', playbackController.streamMedia);
router.post('/:id/files', requireAdminContext, upload.single('file'), mediaFileController.upload);
router.get('/:id/files', mediaFileController.list);
router.delete('/:id/files/:fileId', requireAdminContext, mediaFileController.remove);

module.exports = router;
