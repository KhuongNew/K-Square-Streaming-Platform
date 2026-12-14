const aiModelService = require('../services/aiModel.service');

async function listModels(req, res, next) {
  try {
    const data = await aiModelService.listModels();
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

async function uploadModel(req, res, next) {
  try {
    const data = await aiModelService.uploadModel(req.body, req.file, req.headers);
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
}

async function activateModel(req, res, next) {
  try {
    const data = await aiModelService.activateModel(req.params.id);
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

async function segmentStats(req, res, next) {
  try {
    const data = await aiModelService.getSegmentStats();
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

async function exportFeedback(req, res, next) {
  try {
    const result = await aiModelService.exportCleanFeedback(req.query);
    if (result.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ksquare-clean-feedback.csv"');
      return res.status(200).send(result.csv);
    }
    return res.json({ data: { items: result.items, count: result.count } });
  } catch (error) {
    return next(error);
  }
}

async function maintenance(req, res, next) {
  try {
    const data = await aiModelService.runMaintenance();
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

async function analyzeMediaMood(req, res, next) {
  try {
    const data = await aiModelService.analyzeMediaItemMood(req.params.id);
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listModels,
  uploadModel,
  activateModel,
  segmentStats,
  exportFeedback,
  maintenance,
  analyzeMediaMood
};
