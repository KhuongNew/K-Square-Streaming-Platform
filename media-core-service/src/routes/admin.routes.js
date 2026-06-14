const express = require('express');
const controller = require('../controllers/admin.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');

const router = express.Router();
router.use(requireAdminContext);

router.get('/media', controller.listMedia);
router.post('/media', controller.createMedia);
router.get('/media/:id', controller.getMedia);
router.put('/media/:id', controller.updateMedia);
router.delete('/media/:id', controller.deleteMedia);
router.patch('/media/:id/status', controller.updateStatus);
router.patch('/media/:id/visibility', controller.updateVisibility);
router.patch('/media/:id/access-tier', controller.updateAccessTier);

for (const resource of ['artists', 'albums', 'genres']) {
  router.get(`/${resource}`, controller[resource].list);
  router.post(`/${resource}`, controller[resource].create);
  router.get(`/${resource}/:id`, controller[resource].get);
  router.put(`/${resource}/:id`, controller[resource].update);
  router.delete(`/${resource}/:id`, controller[resource].remove);
}

module.exports = router;
