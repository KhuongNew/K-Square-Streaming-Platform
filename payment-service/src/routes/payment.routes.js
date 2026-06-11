const express = require('express');

const paymentController = require('../controllers/payment.controller');

const router = express.Router();

router.get('/plans', paymentController.listPlans);
router.post('/orders', paymentController.createOrder);
router.get('/orders/:id', paymentController.getOrder);
router.post('/orders/:id/mock-success', paymentController.mockSuccess);
router.post('/orders/:id/mock-fail', paymentController.mockFail);
router.get('/users/:userId/subscription', paymentController.getUserSubscription);

module.exports = router;
