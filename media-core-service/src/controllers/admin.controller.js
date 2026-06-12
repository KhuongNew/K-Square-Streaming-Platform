const service = require('../services/admin.service');

function resourceController(resourceName) {
  const resource = service[resourceName];
  return {
    list: async (req, res, next) => {
      try { res.json({ data: await resource.list(req.query) }); } catch (error) { next(error); }
    },
    get: async (req, res, next) => {
      try { res.json({ data: { [resourceName.slice(0, -1)]: await resource.get(req.params.id) } }); } catch (error) { next(error); }
    },
    create: async (req, res, next) => {
      try { res.status(201).json({ data: { [resourceName.slice(0, -1)]: await resource.create(req.body) } }); } catch (error) { next(error); }
    },
    update: async (req, res, next) => {
      try { res.json({ data: { [resourceName.slice(0, -1)]: await resource.update(req.params.id, req.body) } }); } catch (error) { next(error); }
    },
    remove: async (req, res, next) => {
      try { res.json({ data: await resource.remove(req.params.id) }); } catch (error) { next(error); }
    }
  };
}

async function listMedia(req, res, next) {
  try { res.json({ data: await service.listMedia(req.query) }); } catch (error) { next(error); }
}
async function getMedia(req, res, next) {
  try { res.json({ data: { mediaItem: await service.mediaDetail(req.params.id) } }); } catch (error) { next(error); }
}
async function createMedia(req, res, next) {
  try {
    const userId = Number(req.headers['x-user-id']) || null;
    res.status(201).json({ data: await service.createMedia(req.body, userId) });
  } catch (error) { next(error); }
}
async function updateMedia(req, res, next) {
  try { res.json({ data: await service.updateMedia(req.params.id, req.body) }); } catch (error) { next(error); }
}
async function deleteMedia(req, res, next) {
  try { res.json({ data: await service.deleteMedia(req.params.id) }); } catch (error) { next(error); }
}
function stateHandler(field, allowed) {
  return async (req, res, next) => {
    try { res.json({ data: await service.setMediaState(req.params.id, req.body, field, allowed) }); } catch (error) { next(error); }
  };
}

module.exports = {
  listMedia,
  getMedia,
  createMedia,
  updateMedia,
  deleteMedia,
  updateStatus: stateHandler('status', service.constants.statuses),
  updateVisibility: stateHandler('visibility', service.constants.visibilities),
  updateAccessTier: stateHandler('accessTier', service.constants.accessTiers),
  artists: resourceController('artists'),
  albums: resourceController('albums'),
  genres: resourceController('genres')
};
