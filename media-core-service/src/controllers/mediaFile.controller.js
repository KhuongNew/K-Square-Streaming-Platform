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
    const files = await mediaFileService.listMediaFiles(req.params.id);
    res.json({ data: { files } });
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const file = await mediaFileService.getDownload(req.params.fileId);
    res.download(file.absolutePath, file.downloadName);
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
