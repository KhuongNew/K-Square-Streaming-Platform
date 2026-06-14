const express = require('express');

const mediaController = require('../controllers/media.controller');
const { requireAdminContext } = require('../middlewares/adminContext.middleware');

const router = express.Router();

router.get('/', mediaController.list);
router.get('/:id', mediaController.getById);
router.post('/', requireAdminContext, mediaController.create);
router.put('/:id', requireAdminContext, mediaController.update);
router.delete('/:id', requireAdminContext, mediaController.remove);

module.exports = router;
