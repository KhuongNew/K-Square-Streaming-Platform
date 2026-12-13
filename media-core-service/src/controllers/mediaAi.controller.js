const mediaAiService = require('../services/mediaAi.service');

async function generateLyrics(req, res, next) {
  try {
    const result = await mediaAiService.generateLyrics(req.params.id, req.body, req.headers);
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

async function getJobOutput(req, res, next) {
  try {
    const artifact = await mediaAiService.getJobOutput(
      req.params.id,
      req.params.jobId,
      req.params.format
    );
    if (artifact.contentDisposition) {
      res.setHeader('Content-Disposition', artifact.contentDisposition);
    } else {
      res.attachment(artifact.filename);
    }
    res.setHeader('Content-Type', artifact.contentType);
    if (artifact.contentLength) {
      res.setHeader('Content-Length', artifact.contentLength);
    }
    artifact.stream.on('error', (error) => {
      if (!res.headersSent) next(error);
      else res.destroy(error);
    });
    artifact.stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

async function getLyricsPreview(req, res, next) {
  try {
    const preview = await mediaAiService.getLyricsPreview(req.params.id, req.params.jobId);
    res.json({ data: { preview } });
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

async function getRemoteSession(req, res, next) {
  try {
    const remoteSession = await mediaAiService.getRemoteSessionStatus();
    res.json({ data: { remoteSession } });
  } catch (error) {
    next(error);
  }
}

async function updateRemoteSession(req, res, next) {
  try {
    const remoteSession = await mediaAiService.updateRemoteSessionConfig(req.body);
    res.json({ data: { remoteSession } });
  } catch (error) {
    next(error);
  }
}

async function testRemoteSession(req, res, next) {
  try {
    const result = await mediaAiService.testRemoteSessionConnection(req.body);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function clearRemoteSession(req, res, next) {
  try {
    const remoteSession = await mediaAiService.clearRemoteSessionConfig();
    res.json({ data: { remoteSession } });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  generateLyrics,
  listJobs,
  getJob,
  syncJob,
  getJobOutput,
  getLyricsPreview,
  listLyrics,
  listSubtitles,
  getRemoteSession,
  updateRemoteSession,
  testRemoteSession,
  clearRemoteSession
};
