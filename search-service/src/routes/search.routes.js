const express = require('express');

const searchController = require('../controllers/search.controller');
const { requireInternalIndexSecret } = require('../middlewares/internalIndex.middleware');

const router = express.Router();

router.get('/', searchController.search);
router.get('/suggestions', searchController.suggestions);
router.get('/trending', searchController.trending);
router.get('/history', searchController.history);
router.post('/history', searchController.recordHistory);
router.delete('/history', searchController.clearHistory);
router.delete('/history/:id', searchController.deleteHistoryItem);
router.post('/index/media', requireInternalIndexSecret, searchController.indexMedia);
router.post('/index/catalog', requireInternalIndexSecret, searchController.indexCatalog);
router.post('/index/catalog/prune', requireInternalIndexSecret, searchController.pruneCatalog);
router.delete('/index/catalog/:type/:id', requireInternalIndexSecret, searchController.deleteCatalog);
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
