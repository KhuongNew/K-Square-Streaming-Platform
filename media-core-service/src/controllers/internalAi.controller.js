const mediaFileService = require('../services/mediaFile.service');

async function streamSource(req, res, next) {
  try {
    const file = await mediaFileService.getAiSource(req.params.fileId);
    res.status(200);
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', file.size);
    res.setHeader('X-Media-File-Id', file.fileId);
    file.stream.on('error', (error) => {
      if (!res.headersSent) next(error);
      else res.destroy(error);
    });
    file.stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

module.exports = { streamSource };
