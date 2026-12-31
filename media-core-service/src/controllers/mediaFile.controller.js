const mediaFileService = require('../services/mediaFile.service');

async function upload(req, res, next) {
  try {
    const file = await mediaFileService.uploadMediaFile(req.params.id, req.body, req.file);
    res.status(201).json({ data: { file } });
  } catch (error) {
    next(error);
  }
}

async function list(req, res, next) {
  try {
    const files = await mediaFileService.listMediaFiles(req.params.id, req.headers);
    res.json({ data: { files } });
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const file = await mediaFileService.getDownload(req.params.fileId, req.headers);
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', file.size);
    if (file.mimeType && file.mimeType.startsWith('image/')) {
      res.setHeader('Content-Disposition', `inline; filename="${file.downloadName}"`);
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else {
      res.attachment(file.downloadName);
    }
    file.stream.on('error', (error) => {
      if (!res.headersSent) next(error);
      else res.destroy(error);
    });
    file.stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const result = await mediaFileService.deleteMediaFile(
      req.params.id,
      req.params.fileId
    );
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  upload,
  list,
  download,
  remove
};
