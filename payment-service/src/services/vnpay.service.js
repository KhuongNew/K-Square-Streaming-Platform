const crypto = require('crypto');

const vnpayConfig = require('../config/vnpay');
const paymentRepository = require('../repositories/payment.repository');
const { validateOrderId } = require('../validators/payment.validator');
const {
  buildSignedUrl,
  verifySignature
} = require('../utils/vnpaySignature');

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

    const parts = normalized.split('.');
    const isValidIpv4 = parts.length === 4
      && parts.every((part) => {
        if (!/^\d{1,3}$/.test(part)) {
          return false;
        }

        const number = Number(part);
        return number >= 0 && number <= 255;
      });

    if (isValidIpv4) {
      return normalized;
    }
  }

  // Giá trị ổn định cho môi trường phát triển/Sandbox.
  return '127.0.0.1';
}

function vnpayAmount(order) {
  return Math.round(Number(order.amount) * 100);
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
  return query.vnp_ResponseCode === '00' && query.vnp_TransactionStatus === '00';
}

function providerReference(query) {
  return query.vnp_TransactionNo || query.vnp_TxnRef;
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

function amountMatchesOrder(query, order) {
  return Boolean(order) && Number(query.vnp_Amount) === vnpayAmount(order);
}

async function finalizeSuccessfulVnpayOrder(order, transaction, query, connection) {
  if (!order || order.provider !== 'VNPAY') {
    return { finalized: false, reason: 'Order provider is not VNPAY' };
  }
  if (!amountMatchesOrder(query, order)) {
    return { finalized: false, reason: 'Amount does not match local order' };
  }
  if (!isSuccessful(query)) {
    return { finalized: false, reason: 'VNPay callback was not successful' };
  }
  if (order.status === 'PAID') {
    return { finalized: false, alreadyFinalized: true };
  }
  if (order.status !== 'PENDING') {
    return { finalized: false, reason: `Order already ${order.status}` };
  }
  if (!transaction || transaction.status !== 'PENDING') {
    return { finalized: false, reason: 'Transaction already confirmed or missing' };
  }

  const reference = providerReference(query);
  await paymentRepository.markOrderPaid(order.id, reference, connection);
  await paymentRepository.updateVnpayTransaction(transaction.id, {
    status: 'SUCCEEDED',
    providerReference: reference,
    metadata: transactionMetadata(query),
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
      providerReference: reference
    }, connection);
  }

  return { finalized: true };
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
    if (vnpayAmount(order) <= 0) {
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
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: vnpayConfig.tmnCode,
      vnp_Amount: String(vnpayAmount(order)),
      vnp_CurrCode: vnpayConfig.currencyCode,
      vnp_TxnRef: order.order_code,
      vnp_OrderInfo: `Thanh toan don hang ${order.order_code}`,
      vnp_OrderType: vnpayConfig.orderType,
      vnp_Locale: vnpayConfig.locale,
      vnp_ReturnUrl: vnpayConfig.returnUrl,
      vnp_IpAddr: normalizeIpAddress(ipAddress),
      vnp_CreateDate: vietnamDate(createdAt),
      vnp_ExpireDate: vietnamDate(expiresAt)
    };

    await paymentRepository.updateOrderExpiry(orderId, expiresAt, connection);
    await paymentRepository.updatePendingTransactionMetadata(
      transaction.id,
      {
        provider: 'VNPAY',
        action: 'PAYMENT_URL_CREATED',
        txnRef: order.order_code,
        amount: params.vnp_Amount,
        createDate: params.vnp_CreateDate,
        expireDate: params.vnp_ExpireDate,
        returnUrl: vnpayConfig.returnUrl,
        ipnUrl: vnpayConfig.ipnUrl
      },
      connection
    );

    return {
      paymentUrl: buildSignedUrl(
        vnpayConfig.paymentUrl,
        params,
        vnpayConfig.hashSecret
      ),
      order: await paymentRepository.findOrderById(orderId, connection)
    };
  });
}

async function handleReturn(query) {
  assertConfigured();
  const serialized = payloadJson(query);
  const verified = verifySignature(query, vnpayConfig.hashSecret);

  if (!verified) {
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
  const amountMatches = amountMatchesOrder(query, order);
  const transaction = order
    ? await paymentRepository.findLatestTransactionByOrderId(order.id)
    : null;
  let status = 'FAILED';
  let processingStatus = 'PROCESSED';
  let processingError = null;
  let callbackType = 'RETURN';
  let eventType = 'RETURN';

  if (!order) {
    status = 'ORDER_NOT_FOUND';
    processingStatus = 'FAILED';
    processingError = 'Order not found';
  } else if (!amountMatches) {
    status = 'AMOUNT_MISMATCH';
    processingStatus = 'FAILED';
    processingError = 'Amount does not match local order';
  } else if (order.provider !== 'VNPAY') {
    status = 'ORDER_NOT_FOUND';
    processingStatus = 'FAILED';
    processingError = 'Order provider is not VNPAY';
  } else if (isSuccessful(query)) {
    if (order.status === 'PAID') {
      status = 'SUCCESS';
    } else if (vnpayConfig.demoConfirmOnReturn) {
      const result = await paymentRepository.withTransaction(async (connection) => {
        const lockedOrder = await paymentRepository.findOrderByCode(txnRef, connection, true);
        const lockedTransaction = lockedOrder
          ? await paymentRepository.findLatestTransactionByOrderId(lockedOrder.id, connection, true)
          : null;
        if (!lockedOrder) {
          return { status: 'ORDER_NOT_FOUND', processingStatus: 'FAILED', processingError: 'Order not found' };
        }
        const finalization = await finalizeSuccessfulVnpayOrder(
          lockedOrder,
          lockedTransaction,
          query,
          connection
        );
        if (finalization.finalized || finalization.alreadyFinalized) {
          await paymentRepository.createCallback({
            orderId: lockedOrder.id,
            transactionId: lockedTransaction?.id,
            provider: 'VNPAY',
            callbackType: 'RETURN',
            eventKey: callbackEventKey('RETURN_DEMO_FALLBACK', query),
            payloadJson: serialized,
            verificationStatus: 'VERIFIED',
            processingStatus: finalization.finalized ? 'PROCESSED' : 'IGNORED',
            processingError: finalization.alreadyFinalized ? 'Order already PAID' : null
          }, connection);
          return { status: 'SUCCESS', demoCallbackRecorded: true };
        }
        return {
          status: 'PENDING_CONFIRMATION',
          processingStatus: 'IGNORED',
          processingError: finalization.reason || 'Return fallback did not finalize order'
        };
      });
      status = result.status;
      if (result.demoCallbackRecorded) {
        return frontendRedirect(status, order.id);
      }
      processingStatus = result.processingStatus || processingStatus;
      processingError = result.processingError || processingError;
    } else {
      status = 'PENDING_CONFIRMATION';
    }
  }

  await paymentRepository.createCallback({
    orderId: order?.id,
    transactionId: transaction?.id,
    provider: 'VNPAY',
    callbackType,
    eventKey: callbackEventKey(eventType, query),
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
  if (!verifySignature(query, vnpayConfig.hashSecret)) {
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
    if (Number(query.vnp_Amount) !== vnpayAmount(order)) {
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
      const alreadyConfirmedSuccess = order.status === 'PAID' && isSuccessful(query);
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
      return alreadyConfirmedSuccess
        ? { RspCode: '00', Message: 'Confirm success' }
        : { RspCode: '02', Message: 'Order already confirmed' };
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

    if (isSuccessful(query)) {
      await finalizeSuccessfulVnpayOrder(order, transaction, query, connection);
    } else {
      const reason = `VNPay response ${query.vnp_ResponseCode || 'unknown'}`
        + ` / status ${query.vnp_TransactionStatus || 'unknown'}`;
      await paymentRepository.markOrderFailed(order.id, reason, connection);
      await paymentRepository.updateVnpayTransaction(transaction.id, {
        status: 'FAILED',
        providerReference: query.vnp_TransactionNo || null,
        metadata: transactionMetadata(query),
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
