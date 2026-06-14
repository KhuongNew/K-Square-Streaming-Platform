const popularityService = require('../services/popularity.service');

async function popular(req, res, next) {
  try {
    res.json({ data: await popularityService.popular(req.query) });
  } catch (error) {
    next(error);
  }
}

async function trending(req, res, next) {
  try {
    res.json({ data: await popularityService.trending(req.query) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  popular,
  trending
};
