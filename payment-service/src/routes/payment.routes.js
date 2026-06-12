const express = require('express');

const paymentController = require('../controllers/payment.controller');
const vnpayController = require('../controllers/vnpay.controller');

const router = express.Router();

router.get('/plans', paymentController.listPlans);
router.post('/orders', paymentController.createOrder);
router.get('/orders/:id', paymentController.getOrder);
router.post('/orders/:id/mock-success', paymentController.mockSuccess);
router.post('/orders/:id/mock-fail', paymentController.mockFail);
router.post('/orders/:id/vnpay-url', vnpayController.createPaymentUrl);
router.get('/vnpay/return', vnpayController.returnUrl);
router.get('/vnpay/ipn', vnpayController.ipn);
router.get('/users/:userId/subscription', paymentController.getUserSubscription);

module.exports = router;
