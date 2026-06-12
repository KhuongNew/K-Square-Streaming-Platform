const express = require('express');

const searchController = require('../controllers/search.controller');

const router = express.Router();

router.get('/', searchController.search);
router.get('/suggestions', searchController.suggestions);
router.post('/index/media', searchController.indexMedia);
router.delete('/index/media/:mediaId', searchController.deleteMedia);

module.exports = router;
