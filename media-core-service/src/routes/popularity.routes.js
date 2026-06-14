const express = require('express');
const popularityController = require('../controllers/popularity.controller');

const router = express.Router();

router.get('/popular', popularityController.popular);
router.get('/trending', popularityController.trending);

module.exports = router;
