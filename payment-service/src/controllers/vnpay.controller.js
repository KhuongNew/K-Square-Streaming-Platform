const vnpayService = require('../services/vnpay.service');

async function createPaymentUrl(req, res, next) {
  try {
    const ipAddress = req.headers['x-forwarded-for']
      || req.ip
      || req.socket?.remoteAddress;
    const result = await vnpayService.createPaymentUrl(
      req.params.id,
      ipAddress,
      req.user.id
    );
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
}

async function returnUrl(req, res, next) {
  try {
    const redirectUrl = await vnpayService.handleReturn(req.query);
    res.redirect(302, redirectUrl);
  } catch (error) {
    next(error);
  }
}

async function ipn(req, res) {
  try {
    const result = await vnpayService.handleIpn(req.query);
    res.json(result);
  } catch (error) {
    res.json({
      RspCode: '99',
      Message: process.env.NODE_ENV === 'production'
        ? 'Unknown error'
        : error.message
    });
  }
}

module.exports = {
  createPaymentUrl,
  returnUrl,
  ipn
};
