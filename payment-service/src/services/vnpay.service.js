const crypto = require('crypto');
const net = require('net');

const vnpayConfig = require('../config/vnpay');
const { createVnpayClient } = require('../clients/vnpay.client');
const paymentRepository = require('../repositories/payment.repository');
const { validateOrderId } = require('../validators/payment.validator');

let vnpayClient;

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function assertConfigured() {
  if (!vnpayConfig.enabled) {
    throw createHttpError(503, 'VNPay integration is disabled', 'VNPAY_DISABLED');
  }
  if (!vnpayConfig.tmnCode || !vnpayConfig.hashSecret) {
    throw createHttpError(
      503,
      'VNPay merchant credentials are not configured',
      'VNPAY_NOT_CONFIGURED'
    );
  }
}

function getVnpayClient() {
  if (!vnpayClient) {
    vnpayClient = createVnpayClient(vnpayConfig);
  }
  return vnpayClient;
}

function vietnamDate(value) {
  const date = new Date(value.getTime() + (7 * 60 * 60 * 1000));
  const pad = (part) => String(part).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds())
  ].join('');
}

function normalizeIpAddress(value) {
  const candidates = String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const normalized = candidate.replace(/^::ffff:/, '');

    if (net.isIP(normalized)) {
      return normalized;
    }
  }

  throw createHttpError(400, 'A valid client IP address is required', 'INVALID_CLIENT_IP');
}

function verifyCallback(type, query) {
  try {
    return type === 'IPN'
      ? getVnpayClient().verifyIpnCall(query)
      : getVnpayClient().verifyReturnUrl(query);
  } catch {
    return {
      ...query,
      isVerified: false,
      isSuccess: false,
      message: 'Invalid callback payload'
    };
  }
}

function payloadJson(query) {
  const payload = {};
  for (const [key, value] of Object.entries(query || {})) {
    payload[key] = Array.isArray(value) ? value[0] : value;
  }
  return JSON.stringify(payload);
}

function transactionReference(query) {
  const value = query?.vnp_TxnRef;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function callbackEventKey(type, query) {
  const identity = [
    type,
    query.vnp_TxnRef || 'unknown',
    query.vnp_TransactionNo || 'none',
    query.vnp_ResponseCode || 'none',
    query.vnp_TransactionStatus || 'none',
    query.vnp_PayDate || 'none'
  ].join(':');
  if (identity.length <= 191) {
    return identity;
  }
  return `${type}:${crypto.createHash('sha256').update(identity).digest('hex')}`;
}

function transactionMetadata(query) {
  return {
    provider: 'VNPAY',
    transactionNo: query.vnp_TransactionNo || null,
    bankCode: query.vnp_BankCode || null,
    bankTransactionNo: query.vnp_BankTranNo || null,
    cardType: query.vnp_CardType || null,
    payDate: query.vnp_PayDate || null,
    responseCode: query.vnp_ResponseCode || null,
    transactionStatus: query.vnp_TransactionStatus || null,
    transactionReference: query.vnp_TransactionNo || null
  };
}

function isSuccessful(query) {
  return query.isSuccess === true
    && String(query.vnp_ResponseCode) === '00'
    && String(query.vnp_TransactionStatus) === '00';
}

function frontendRedirect(status, orderId) {
  const url = new URL(vnpayConfig.frontendResultUrl);
  if (orderId) {
    url.searchParams.set('orderId', String(orderId));
  }
  url.searchParams.set('status', status);
  url.searchParams.set('provider', 'VNPAY');
  return url.toString();
}

async function createPaymentUrl(id, ipAddress, authenticatedUserId) {
  assertConfigured();
  const orderId = validateOrderId(id);

  return paymentRepository.withTransaction(async (connection) => {
    const order = await paymentRepository.findOrderById(orderId, connection, true);
    if (!order) {
      throw createHttpError(404, 'Payment order not found', 'ORDER_NOT_FOUND');
    }
    if (Number(order.user_id) !== Number(authenticatedUserId)) {
      throw createHttpError(
        403,
        'You do not have access to this payment order',
        'FORBIDDEN'
      );
    }
    if (order.provider !== 'VNPAY') {
      throw createHttpError(
        409,
        'VNPay URL can only be created for VNPAY orders',
        'VNPAY_PROVIDER_REQUIRED'
      );
    }
    if (order.status !== 'PENDING') {
      throw createHttpError(
        409,
        `VNPay URL cannot be created from ${order.status} status`,
        'ORDER_NOT_PENDING'
      );
    }
    if (order.currency !== vnpayConfig.currencyCode || order.currency !== 'VND') {
      throw createHttpError(
        409,
        'VNPay PAY currently requires a VND order',
        'VNPAY_CURRENCY_REQUIRED'
      );
    }
    if (!Number.isFinite(Number(order.amount)) || Number(order.amount) <= 0) {
      throw createHttpError(
        409,
        'VNPay order amount must be greater than zero',
        'VNPAY_AMOUNT_INVALID'
      );
    }

    const transaction = await paymentRepository.findPendingTransactionByOrderId(
      orderId,
      connection
    );
    if (!transaction) {
      throw createHttpError(409, 'Pending transaction not found', 'TRANSACTION_NOT_FOUND');
    }

    const createdAt = new Date();
    const expiresAt = new Date(
      createdAt.getTime() + (vnpayConfig.expireMinutes * 60 * 1000)
    );
    const params = {
      vnp_Amount: Number(order.amount),
      vnp_TxnRef: order.order_code,
      vnp_OrderInfo: `Thanh toan don hang ${order.order_code}`,
      vnp_OrderType: vnpayConfig.orderType,
      vnp_Locale: vnpayConfig.locale,
      vnp_ReturnUrl: vnpayConfig.returnUrl,
      vnp_IpAddr: normalizeIpAddress(ipAddress),
      vnp_CreateDate: Number(vietnamDate(createdAt)),
      vnp_ExpireDate: Number(vietnamDate(expiresAt))
    };
    const paymentUrl = getVnpayClient().buildPaymentUrl(params);
    const generatedParams = new URL(paymentUrl).searchParams;

    await paymentRepository.updateOrderExpiry(orderId, expiresAt, connection);
    await paymentRepository.updatePendingTransactionMetadata(
      transaction.id,
      {
        provider: 'VNPAY',
        action: 'PAYMENT_URL_CREATED',
        txnRef: order.order_code,
        amount: generatedParams.get('vnp_Amount'),
        createDate: generatedParams.get('vnp_CreateDate'),
        expireDate: generatedParams.get('vnp_ExpireDate'),
        returnUrl: vnpayConfig.returnUrl,
        ipnUrl: vnpayConfig.ipnUrl
      },
      connection
    );

    return {
      paymentUrl,
      order: await paymentRepository.findOrderById(orderId, connection)
    };
  });
}

async function handleReturn(query) {
  assertConfigured();
  const serialized = payloadJson(query);
  const verification = verifyCallback('RETURN', query);

  if (!verification.isVerified) {
    await paymentRepository.createCallback({
      provider: 'VNPAY',
      callbackType: 'RETURN',
      eventKey: callbackEventKey('RETURN', query),
      payloadJson: serialized,
      verificationStatus: 'REJECTED',
      processingStatus: 'IGNORED',
      processingError: 'Invalid secure hash'
    });
    return frontendRedirect('INVALID_SIGNATURE');
  }

  const txnRef = transactionReference(query);
  const order = txnRef
    ? await paymentRepository.findOrderByCode(txnRef)
    : null;
  const amountMatches = order
    && Number(verification.vnp_Amount) === Number(order.amount);
  const transaction = order
    ? await paymentRepository.findLatestTransactionByOrderId(order.id)
    : null;
  let status = 'FAILED';
  let processingStatus = 'PROCESSED';
  let processingError = null;

  if (!order) {
    status = 'ORDER_NOT_FOUND';
    processingStatus = 'FAILED';
    processingError = 'Order not found';
  } else if (!amountMatches) {
    status = 'AMOUNT_MISMATCH';
    processingStatus = 'FAILED';
    processingError = 'Amount does not match local order';
  } else if (isSuccessful(verification)) {
    status = order.status === 'PAID' ? 'SUCCESS' : 'PENDING_CONFIRMATION';
  }

  await paymentRepository.createCallback({
    orderId: order?.id,
    transactionId: transaction?.id,
    provider: 'VNPAY',
    callbackType: 'RETURN',
    eventKey: callbackEventKey('RETURN', query),
    payloadJson: serialized,
    verificationStatus: 'VERIFIED',
    processingStatus,
    processingError
  });

  return frontendRedirect(status, order?.id);
}

async function handleIpn(query) {
  assertConfigured();
  const serialized = payloadJson(query);
  const verification = verifyCallback('IPN', query);
  if (!verification.isVerified) {
    await paymentRepository.createCallback({
      provider: 'VNPAY',
      callbackType: 'IPN',
      eventKey: callbackEventKey('IPN', query),
      payloadJson: serialized,
      verificationStatus: 'REJECTED',
      processingStatus: 'IGNORED',
      processingError: 'Invalid secure hash'
    });
    return { RspCode: '97', Message: 'Invalid signature' };
  }

  const txnRef = transactionReference(query);
  return paymentRepository.withTransaction(async (connection) => {
    const order = txnRef
      ? await paymentRepository.findOrderByCode(txnRef, connection, true)
      : null;
    if (!order) {
      await paymentRepository.createCallback({
        provider: 'VNPAY',
        callbackType: 'IPN',
        eventKey: callbackEventKey('IPN', query),
        payloadJson: serialized,
        verificationStatus: 'VERIFIED',
        processingStatus: 'FAILED',
        processingError: 'Order not found'
      }, connection);
      return { RspCode: '01', Message: 'Order not found' };
    }

    const transaction = await paymentRepository.findLatestTransactionByOrderId(
      order.id,
      connection,
      true
    );
    if (order.provider !== 'VNPAY') {
      await paymentRepository.createCallback({
        orderId: order.id,
        transactionId: transaction?.id,
        provider: 'VNPAY',
        callbackType: 'IPN',
        eventKey: callbackEventKey('IPN', query),
        payloadJson: serialized,
        verificationStatus: 'VERIFIED',
        processingStatus: 'FAILED',
        processingError: 'Order provider is not VNPAY'
      }, connection);
      return { RspCode: '01', Message: 'Order not found' };
    }
    if (Number(verification.vnp_Amount) !== Number(order.amount)) {
      await paymentRepository.createCallback({
        orderId: order.id,
        transactionId: transaction?.id,
        provider: 'VNPAY',
        callbackType: 'IPN',
        eventKey: callbackEventKey('IPN', query),
        payloadJson: serialized,
        verificationStatus: 'VERIFIED',
        processingStatus: 'FAILED',
        processingError: 'Amount does not match local order'
      }, connection);
      return { RspCode: '04', Message: 'Invalid amount' };
    }
    if (order.status !== 'PENDING') {
      await paymentRepository.createCallback({
        orderId: order.id,
        transactionId: transaction?.id,
        provider: 'VNPAY',
        callbackType: 'IPN',
        eventKey: callbackEventKey('IPN', query),
        payloadJson: serialized,
        verificationStatus: 'VERIFIED',
        processingStatus: 'IGNORED',
        processingError: `Order already ${order.status}`
      }, connection);
      return { RspCode: '02', Message: 'Order already confirmed' };
    }
    if (!transaction || transaction.status !== 'PENDING') {
      await paymentRepository.createCallback({
        orderId: order.id,
        transactionId: transaction?.id,
        provider: 'VNPAY',
        callbackType: 'IPN',
        eventKey: callbackEventKey('IPN', query),
        payloadJson: serialized,
        verificationStatus: 'VERIFIED',
        processingStatus: 'IGNORED',
        processingError: 'Transaction already confirmed or missing'
      }, connection);
      return { RspCode: '02', Message: 'Order already confirmed' };
    }

    const metadata = transactionMetadata(query);
    if (isSuccessful(verification)) {
      const providerReference = query.vnp_TransactionNo || query.vnp_TxnRef;
      await paymentRepository.markOrderPaid(order.id, providerReference, connection);
      await paymentRepository.updateVnpayTransaction(transaction.id, {
        status: 'SUCCEEDED',
        providerReference,
        metadata,
        failureReason: null
      }, connection);

      const existingSubscription = await paymentRepository.findSubscriptionByOrderId(
        order.id,
        connection
      );
      if (!existingSubscription) {
        await paymentRepository.cancelActiveSubscriptions(order.user_id, connection);
        await paymentRepository.createSubscription({
          userId: order.user_id,
          planId: order.plan_id,
          sourceOrderId: order.id,
          durationDays: order.duration_days,
          providerReference
        }, connection);
      }
    } else {
      const reason = `VNPay response ${query.vnp_ResponseCode || 'unknown'}`
        + ` / status ${query.vnp_TransactionStatus || 'unknown'}`;
      await paymentRepository.markOrderFailed(order.id, reason, connection);
      await paymentRepository.updateVnpayTransaction(transaction.id, {
        status: 'FAILED',
        providerReference: query.vnp_TransactionNo || null,
        metadata,
        failureReason: reason
      }, connection);
    }

    await paymentRepository.createCallback({
      orderId: order.id,
      transactionId: transaction.id,
      provider: 'VNPAY',
      callbackType: 'IPN',
      eventKey: callbackEventKey('IPN', query),
      payloadJson: serialized,
      verificationStatus: 'VERIFIED',
      processingStatus: 'PROCESSED'
    }, connection);

    return { RspCode: '00', Message: 'Confirm success' };
  });
}

module.exports = {
  createPaymentUrl,
  handleReturn,
  handleIpn
};
