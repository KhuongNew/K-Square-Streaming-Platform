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
async function indexCatalog(req,res,next){try{res.json({data:{document:await searchService.indexCatalog(req.body)}});}catch(error){next(error);}}
async function deleteCatalog(req,res,next){try{res.json({data:await searchService.deleteCatalog(req.params.type,req.params.id)});}catch(error){next(error);}}
async function pruneCatalog(req,res,next){try{res.json({data:await searchService.pruneCatalog(req.body)});}catch(error){next(error);}}

async function trending(req, res, next) {
  try {
    const items = await searchService.getTrendingKeywords(req.query.limit);
    res.json({ data: { items } });
  } catch (error) {
    next(error);
  }
}

async function history(req, res, next) {
  try {
    const items = await searchService.getSearchHistory(req.headers, req.query.limit);
    res.json({ data: { items } });
  } catch (error) {
    next(error);
  }
}

async function recordHistory(req, res, next) {
  try {
    const result = await searchService.addSearchHistory(req.headers, req.body?.query || req.body?.q);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function clearHistory(req, res, next) {
  try {
    const result = await searchService.clearSearchHistory(req.headers);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function deleteHistoryItem(req, res, next) {
  try {
    const result = await searchService.deleteSearchHistoryItem(req.headers, req.params.id);
    res.json({ data: result });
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
  ,indexCatalog
  ,deleteCatalog
  ,pruneCatalog
  ,trending
  ,history
  ,recordHistory
  ,clearHistory
  ,deleteHistoryItem
};
