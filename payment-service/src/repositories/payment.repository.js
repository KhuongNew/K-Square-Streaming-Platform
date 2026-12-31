const pool = require('../config/db');

const orderColumns = `
  o.id, o.order_code, o.user_id, o.plan_id, o.amount, o.currency,
  o.provider, o.status, o.provider_order_reference, o.expires_at,
  o.paid_at, o.failure_reason, o.created_at, o.updated_at,
  p.code AS plan_code, p.name AS plan_name, p.billing_interval,
  p.duration_days
`;

const subscriptionColumns = `
  s.id, s.user_id, s.plan_id, s.source_order_id, s.status,
  s.started_at, s.current_period_start, s.current_period_end,
  s.canceled_at, s.provider_reference, s.created_at, s.updated_at,
  p.code AS plan_code, p.name AS plan_name
`;

async function withTransaction(callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listActivePlans(executor = pool) {
  const [rows] = await executor.execute(
    `SELECT id, code, name, description, price, currency, billing_interval,
            duration_days, features_json, is_active, created_at, updated_at
     FROM plans
     WHERE is_active = TRUE
     ORDER BY price ASC, id ASC`
  );
  return rows;
}

async function findActivePlanByCode(code, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT id, code, name, description, price, currency, billing_interval,
            duration_days, features_json, is_active, created_at, updated_at
     FROM plans
     WHERE code = ? AND is_active = TRUE
     LIMIT 1`,
    [code]
  );
  return rows[0] || null;
}

async function createOrder(values, executor = pool) {
  const [result] = await executor.execute(
    `INSERT INTO payment_orders (
       order_code, user_id, plan_id, amount, currency, provider, status,
       expires_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))`,
    [
      values.orderCode,
      values.userId,
      values.planId,
      values.amount,
      values.currency,
      values.provider
    ]
  );
  return result.insertId;
}

async function createInitialTransaction(values, executor = pool) {
  const [result] = await executor.execute(
    `INSERT INTO payment_transactions (
       order_id, provider, transaction_type, status, amount, currency,
       attempt_number
     ) VALUES (?, ?, 'CHARGE', 'PENDING', ?, ?, 1)`,
    [values.orderId, values.provider, values.amount, values.currency]
  );
  return result.insertId;
}

async function findOrderById(id, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT ${orderColumns}
     FROM payment_orders o
     INNER JOIN plans p ON p.id = o.plan_id
     WHERE o.id = ?
     LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return rows[0] || null;
}

async function findOrderByCode(orderCode, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT ${orderColumns}
     FROM payment_orders o
     INNER JOIN plans p ON p.id = o.plan_id
     WHERE o.order_code = ?
     LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [orderCode]
  );
  return rows[0] || null;
}

async function findPendingTransactionByOrderId(orderId, executor) {
  const [rows] = await executor.execute(
    `SELECT id, order_id, provider, provider_transaction_reference,
            status, amount, currency, attempt_number, response_metadata
     FROM payment_transactions
     WHERE order_id = ? AND status = 'PENDING'
     ORDER BY attempt_number DESC, id DESC
     LIMIT 1
     FOR UPDATE`,
    [orderId]
  );
  return rows[0] || null;
}

async function findLatestTransactionByOrderId(orderId, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT id, order_id, provider, provider_transaction_reference,
            status, amount, currency, attempt_number, response_metadata
     FROM payment_transactions
     WHERE order_id = ?
     ORDER BY attempt_number DESC, id DESC
     LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [orderId]
  );
  return rows[0] || null;
}

async function updateOrderExpiry(orderId, expiresAt, executor = pool) {
  await executor.execute(
    'UPDATE payment_orders SET expires_at = ? WHERE id = ?',
    [expiresAt, orderId]
  );
}

async function updatePendingTransactionMetadata(transactionId, metadata, executor = pool) {
  await executor.execute(
    `UPDATE payment_transactions
     SET response_metadata = ?
     WHERE id = ? AND status = 'PENDING'`,
    [JSON.stringify(metadata), transactionId]
  );
}

async function markOrderPaid(orderId, providerReference, executor) {
  await executor.execute(
    `UPDATE payment_orders
     SET status = 'PAID',
         provider_order_reference = ?,
         paid_at = UTC_TIMESTAMP(),
         failure_reason = NULL
     WHERE id = ?`,
    [providerReference, orderId]
  );
}

async function markOrderFailed(orderId, reason, executor) {
  await executor.execute(
    `UPDATE payment_orders
     SET status = 'FAILED',
         failure_reason = ?
     WHERE id = ?`,
    [reason, orderId]
  );
}

async function markTransactionSucceeded(transactionId, providerReference, executor) {
  await executor.execute(
    `UPDATE payment_transactions
     SET status = 'SUCCEEDED',
         provider_transaction_reference = ?,
         response_metadata = JSON_OBJECT('mode', 'development', 'result', 'success'),
         paid_at = UTC_TIMESTAMP(),
         failed_at = NULL,
         failure_reason = NULL
     WHERE id = ?`,
    [providerReference, transactionId]
  );
}

async function markTransactionFailed(transactionId, reason, executor) {
  await executor.execute(
    `UPDATE payment_transactions
     SET status = 'FAILED',
         response_metadata = JSON_OBJECT('mode', 'development', 'result', 'failure'),
         failed_at = UTC_TIMESTAMP(),
         failure_reason = ?
     WHERE id = ?`,
    [reason, transactionId]
  );
}

async function updateVnpayTransaction(transactionId, values, executor) {
  await executor.execute(
    `UPDATE payment_transactions
     SET status = ?,
         provider_transaction_reference = COALESCE(?, provider_transaction_reference),
         response_metadata = ?,
         paid_at = CASE WHEN ? = 'SUCCEEDED' THEN UTC_TIMESTAMP() ELSE paid_at END,
         failed_at = CASE WHEN ? = 'FAILED' THEN UTC_TIMESTAMP() ELSE NULL END,
         failure_reason = ?
     WHERE id = ?`,
    [
      values.status,
      values.providerReference,
      JSON.stringify(values.metadata),
      values.status,
      values.status,
      values.failureReason,
      transactionId
    ]
  );
}

async function cancelActiveSubscriptions(userId, executor) {
  await executor.execute(
    `UPDATE subscriptions
     SET status = 'CANCELED',
         canceled_at = UTC_TIMESTAMP()
     WHERE user_id = ? AND status = 'ACTIVE'`,
    [userId]
  );
}

async function createSubscription(values, executor) {
  const [result] = await executor.execute(
    `INSERT INTO subscriptions (
       user_id, plan_id, source_order_id, status, started_at,
       current_period_start, current_period_end, provider_reference
     ) VALUES (
       ?, ?, ?, 'ACTIVE', UTC_TIMESTAMP(), UTC_TIMESTAMP(),
       CASE
         WHEN ? IS NULL THEN NULL
         ELSE DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? DAY)
       END,
       ?
     )`,
    [
      values.userId,
      values.planId,
      values.sourceOrderId,
      values.durationDays,
      values.durationDays,
      values.providerReference
    ]
  );
  return result.insertId;
}

async function findSubscriptionByOrderId(orderId, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT ${subscriptionColumns}
     FROM subscriptions s
     INNER JOIN plans p ON p.id = s.plan_id
     WHERE s.source_order_id = ?
     LIMIT 1`,
    [orderId]
  );
  return rows[0] || null;
}

async function findActiveSubscriptionByUserId(userId, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT ${subscriptionColumns}
     FROM subscriptions s
     INNER JOIN plans p ON p.id = s.plan_id
     WHERE s.user_id = ?
       AND s.status = 'ACTIVE'
       AND (s.current_period_end IS NULL OR s.current_period_end > UTC_TIMESTAMP())
     ORDER BY s.current_period_start DESC, s.id DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function createCallback(values, executor = pool) {
  const provider = values.provider || 'MOCK';
  const callbackType = values.callbackType || 'MOCK';
  const verificationStatus = values.verificationStatus || 'VERIFIED';
  const processingStatus = values.processingStatus || 'PROCESSED';
  await executor.execute(
    `INSERT INTO payment_callbacks (
       order_id, transaction_id, provider, callback_type, event_key, payload_hash,
       payload_json, verification_status, processing_status, processing_error,
       processed_at
     ) VALUES (?, ?, ?, ?, ?, SHA2(?, 256), ?, ?, ?, ?, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE
       order_id = COALESCE(VALUES(order_id), order_id),
       transaction_id = COALESCE(VALUES(transaction_id), transaction_id),
       verification_status = VALUES(verification_status),
       processing_status = VALUES(processing_status),
       processing_error = VALUES(processing_error),
       processed_at = UTC_TIMESTAMP()`,
    [
      values.orderId || null,
      values.transactionId || null,
      provider,
      callbackType,
      values.eventKey,
      values.payloadJson,
      values.payloadJson,
      verificationStatus,
      processingStatus,
      values.processingError || null
    ]
  );
}

async function listUserPaymentHistory(userId, limit = 50, executor = pool) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const [rows] = await executor.execute(
    `SELECT o.id, o.order_code, o.plan_id, p.code AS plan_code, p.name AS plan_name,
            o.amount, o.currency, o.provider, o.status,
            COALESCE(t.provider_transaction_reference, o.provider_order_reference) AS provider_reference,
            inv.invoice_number,
            o.paid_at, o.created_at
     FROM payment_orders o
     INNER JOIN plans p ON p.id = o.plan_id
     LEFT JOIN (
       SELECT order_id, MAX(provider_transaction_reference) AS provider_transaction_reference
       FROM payment_transactions
       GROUP BY order_id
     ) t ON t.order_id = o.id
     LEFT JOIN invoices inv ON inv.order_id = o.id
     WHERE o.user_id = ?
     ORDER BY COALESCE(o.paid_at, o.created_at) DESC, o.id DESC
     LIMIT ${safeLimit}`,
    [userId]
  );
  return rows;
}

module.exports = {
  withTransaction,
  listActivePlans,
  findActivePlanByCode,
  createOrder,
  createInitialTransaction,
  findOrderById,
  findOrderByCode,
  findPendingTransactionByOrderId,
  findLatestTransactionByOrderId,
  updateOrderExpiry,
  updatePendingTransactionMetadata,
  markOrderPaid,
  markOrderFailed,
  markTransactionSucceeded,
  markTransactionFailed,
  updateVnpayTransaction,
  cancelActiveSubscriptions,
  createSubscription,
  findSubscriptionByOrderId,
  findActiveSubscriptionByUserId,
  listUserPaymentHistory,
  createCallback
};
