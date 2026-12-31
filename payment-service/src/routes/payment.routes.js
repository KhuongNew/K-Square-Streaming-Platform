const express = require('express');

const paymentController = require('../controllers/payment.controller');
const vnpayController = require('../controllers/vnpay.controller');
const {
  allowDevUserLookup,
  requireGatewayUser
} = require('../middlewares/authContext.middleware');

const router = express.Router();

router.get('/plans', paymentController.listPlans);
router.post('/orders', requireGatewayUser, paymentController.createOrder);
router.get('/orders/:id', requireGatewayUser, paymentController.getOrder);
router.post('/orders/:id/mock-success', requireGatewayUser, paymentController.mockSuccess);
router.post('/orders/:id/mock-fail', requireGatewayUser, paymentController.mockFail);
router.post('/orders/:id/vnpay-url', requireGatewayUser, vnpayController.createPaymentUrl);
router.get('/vnpay/return', vnpayController.returnUrl);
router.get('/vnpay/ipn', vnpayController.ipn);
router.get(
  '/users/me/subscription',
  requireGatewayUser,
  paymentController.getCurrentUserSubscription
);
router.get(
  '/users/me/entitlements',
  requireGatewayUser,
  paymentController.getCurrentUserEntitlements
);
router.get(
  '/users/me/history',
  requireGatewayUser,
  paymentController.getCurrentUserPaymentHistory
);
router.get(
  '/users/:userId/subscription',
  allowDevUserLookup,
  paymentController.getUserSubscription
);

module.exports = router;
