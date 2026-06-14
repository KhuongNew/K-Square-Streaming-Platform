const express = require('express');

const searchController = require('../controllers/search.controller');
const { requireInternalIndexSecret } = require('../middlewares/internalIndex.middleware');

const router = express.Router();

router.get('/', searchController.search);
router.get('/suggestions', searchController.suggestions);
router.post('/index/media', requireInternalIndexSecret, searchController.indexMedia);
router.post(
  '/index/media/popularity',
  requireInternalIndexSecret,
  searchController.updatePopularity
);
router.delete(
  '/index/media/:mediaId',
  requireInternalIndexSecret,
  searchController.deleteMedia
);

module.exports = router;
