const express = require('express');

const mediaController = require('../controllers/media.controller');

const router = express.Router();

router.get('/', mediaController.list);
router.get('/:id', mediaController.getById);
router.post('/', mediaController.create);
router.put('/:id', mediaController.update);
router.delete('/:id', mediaController.remove);

module.exports = router;
