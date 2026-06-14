const searchService = require('../services/search.service');

async function search(req, res, next) {
  try {
    const result = await searchService.search(req.query);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function suggestions(req, res, next) {
  try {
    const result = await searchService.suggestions(req.query);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function indexMedia(req, res, next) {
  try {
    const document = await searchService.indexMedia(req.body);
    res.json({ data: { document } });
  } catch (error) {
    next(error);
  }
}

async function deleteMedia(req, res, next) {
  try {
    const result = await searchService.deleteMedia(req.params.mediaId);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function updatePopularity(req, res, next) {
  try {
    res.json({ data: await searchService.updatePopularity(req.body) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  search,
  suggestions,
  indexMedia,
  deleteMedia,
  updatePopularity
};
