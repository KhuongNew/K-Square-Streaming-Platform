const express = require('express');

const searchController = require('../controllers/search.controller');
const { requireInternalIndexSecret } = require('../middlewares/internalIndex.middleware');

const router = express.Router();

router.get('/', searchController.search);
router.get('/suggestions', searchController.suggestions);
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
