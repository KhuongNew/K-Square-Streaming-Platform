const recommendationService = require('../services/recommendation.service');

async function list(req, res, next) {
  try {
    const result = await recommendationService.recommendations(req.query, req.headers);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function recordInteraction(req, res, next) {
  try {
    const result = await recommendationService.recordInteraction(
      req.params.id,
      req.body,
      req.headers
    );
    res.status(200).json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function recordFeedback(req, res, next) {
  try {
    const result = await recommendationService.recordFeedback(
      req.params.id,
      req.body,
      req.headers
    );
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  list,
  recordInteraction,
  recordFeedback
};
