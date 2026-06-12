const express = require('express');

const mediaFileController = require('../controllers/mediaFile.controller');
const upload = require('../middlewares/upload.middleware');

const router = express.Router();

router.get('/files/:fileId/download', mediaFileController.download);
router.post('/:id/files', upload.single('file'), mediaFileController.upload);
router.get('/:id/files', mediaFileController.list);
router.delete('/:id/files/:fileId', mediaFileController.remove);

module.exports = router;
