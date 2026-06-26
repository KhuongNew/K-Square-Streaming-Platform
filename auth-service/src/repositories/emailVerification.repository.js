const pool = require('../config/db');

async function invalidateActiveRequests(userId) {
  await pool.execute(
    `UPDATE email_verification_requests
     SET invalidated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND verified_at IS NULL
       AND invalidated_at IS NULL`,
    [userId]
  );
}

async function createRequest({
  userId,
  otpHash,
  otpExpiresAt,
  requestIp
}) {
  const [result] = await pool.execute(
    `INSERT INTO email_verification_requests
       (user_id, otp_hash, otp_expires_at, request_ip)
     VALUES (?, ?, ?, ?)`,
    [userId, otpHash, otpExpiresAt, requestIp || null]
  );
  return result.insertId;
}

async function findLatestRequestByUserId(userId) {
  const [rows] = await pool.execute(
    `SELECT id, user_id, otp_hash, otp_expires_at, otp_attempts,
            verified_at, invalidated_at, created_at
     FROM email_verification_requests
     WHERE user_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function recordFailedAttempt(requestId, maxAttempts) {
  await pool.execute(
    `UPDATE email_verification_requests
     SET otp_attempts = otp_attempts + 1,
         invalidated_at = CASE
           WHEN otp_attempts + 1 >= ? THEN CURRENT_TIMESTAMP
           ELSE invalidated_at
         END
     WHERE id = ?
       AND verified_at IS NULL
       AND invalidated_at IS NULL`,
    [maxAttempts, requestId]
  );
}

async function markVerified(requestId) {
  const [result] = await pool.execute(
    `UPDATE email_verification_requests
     SET verified_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND verified_at IS NULL
       AND invalidated_at IS NULL
       AND otp_expires_at > CURRENT_TIMESTAMP`,
    [requestId]
  );
  return result.affectedRows === 1;
}

async function invalidateRequest(requestId) {
  await pool.execute(
    `UPDATE email_verification_requests
     SET invalidated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND invalidated_at IS NULL`,
    [requestId]
  );
}

module.exports = {
  invalidateActiveRequests,
  createRequest,
  findLatestRequestByUserId,
  recordFailedAttempt,
  markVerified,
  invalidateRequest
};
