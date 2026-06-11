const mediaAiService = require('../services/mediaAi.service');

async function generateLyrics(req, res, next) {
  try {
    const result = await mediaAiService.generateLyrics(req.params.id, req.body);
    res.status(202).json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function listJobs(req, res, next) {
  try {
    const jobs = await mediaAiService.listJobs(req.params.id);
    res.json({ data: { jobs } });
  } catch (error) {
    next(error);
  }
}

async function getJob(req, res, next) {
  try {
    const job = await mediaAiService.getJob(req.params.id, req.params.jobId);
    res.json({ data: { job } });
  } catch (error) {
    next(error);
  }
}

async function syncJob(req, res, next) {
  try {
    const result = await mediaAiService.syncJob(req.params.id, req.params.jobId);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function listLyrics(req, res, next) {
  try {
    const lyrics = await mediaAiService.listLyrics(req.params.id);
    res.json({ data: { lyrics } });
  } catch (error) {
    next(error);
  }
}

async function listSubtitles(req, res, next) {
  try {
    const subtitles = await mediaAiService.listSubtitles(req.params.id);
    res.json({ data: { subtitles } });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  generateLyrics,
  listJobs,
  getJob,
  syncJob,
  listLyrics,
  listSubtitles
};
