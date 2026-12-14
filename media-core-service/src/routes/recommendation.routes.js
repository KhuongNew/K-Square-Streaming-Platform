const express = require('express');
const recommendationController = require('../controllers/recommendation.controller');

const router = express.Router();

router.get('/recommendations', recommendationController.list);
router.post('/:id/interactions', recommendationController.recordInteraction);
router.post('/:id/recommendation-feedback', recommendationController.recordFeedback);

module.exports = router;
