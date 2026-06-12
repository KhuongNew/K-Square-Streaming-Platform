const mediaService = require('../services/media.service');

async function list(req, res, next) {
  try {
    const result = await mediaService.listMedia(req.query);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function getById(req, res, next) {
  try {
    const mediaItem = await mediaService.getMediaById(req.params.id);
    res.json({ data: { mediaItem } });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const result = await mediaService.createMedia(req.body);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const result = await mediaService.updateMedia(req.params.id, req.body);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const searchSync = await mediaService.deleteMedia(req.params.id);
    res.json({
      data: {
        message: 'Media item deleted successfully',
        searchSync
      }
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove
};
