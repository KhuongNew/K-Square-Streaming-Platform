const pool = require('../config/db');

async function invalidateActiveRequests(userId) {
  await pool.execute(
    `UPDATE password_reset_requests
     SET invalidated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND used_at IS NULL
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
    `INSERT INTO password_reset_requests
       (user_id, otp_hash, otp_expires_at, request_ip)
     VALUES (?, ?, ?, ?)`,
    [userId, otpHash, otpExpiresAt, requestIp || null]
  );
  return result.insertId;
}

async function findLatestRequestByUserId(userId) {
  const [rows] = await pool.execute(
    `SELECT id, user_id, otp_hash, otp_expires_at, otp_attempts,
            otp_verified_at, reset_token_hash, reset_token_expires_at,
            used_at, invalidated_at, created_at
     FROM password_reset_requests
     WHERE user_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function recordFailedAttempt(requestId, maxAttempts) {
  await pool.execute(
    `UPDATE password_reset_requests
     SET otp_attempts = otp_attempts + 1,
         invalidated_at = CASE
           WHEN otp_attempts + 1 >= ? THEN CURRENT_TIMESTAMP
           ELSE invalidated_at
         END
     WHERE id = ?
       AND used_at IS NULL
       AND invalidated_at IS NULL`,
    [maxAttempts, requestId]
  );
}

async function markOtpVerified({
  requestId,
  resetTokenHash,
  resetTokenExpiresAt
}) {
  const [result] = await pool.execute(
    `UPDATE password_reset_requests
     SET otp_verified_at = CURRENT_TIMESTAMP,
         reset_token_hash = ?,
         reset_token_expires_at = ?
     WHERE id = ?
       AND otp_verified_at IS NULL
       AND used_at IS NULL
       AND invalidated_at IS NULL
       AND otp_expires_at > CURRENT_TIMESTAMP`,
    [resetTokenHash, resetTokenExpiresAt, requestId]
  );
  return result.affectedRows === 1;
}

async function invalidateRequest(requestId) {
  await pool.execute(
    `UPDATE password_reset_requests
     SET invalidated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND invalidated_at IS NULL`,
    [requestId]
  );
}

async function resetPasswordWithTokenUsingPool(db, { tokenHash, passwordHash }) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, user_id, reset_token_expires_at, used_at, invalidated_at
       FROM password_reset_requests
       WHERE reset_token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [tokenHash]
    );
    const request = rows[0];
    if (
      !request
      || request.used_at
      || request.invalidated_at
      || !request.reset_token_expires_at
      || new Date(request.reset_token_expires_at) <= new Date()
    ) {
      await connection.rollback();
      return false;
    }

    await connection.execute(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      [passwordHash, request.user_id]
    );
    await connection.execute(
      `UPDATE refresh_tokens
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND revoked_at IS NULL`,
      [request.user_id]
    );
    await connection.execute(
      `UPDATE password_reset_requests
       SET used_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [request.id]
    );
    await connection.execute(
      `UPDATE password_reset_requests
       SET invalidated_at = CURRENT_TIMESTAMP
       WHERE user_id = ?
         AND id <> ?
         AND used_at IS NULL
         AND invalidated_at IS NULL`,
      [request.user_id, request.id]
    );
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function resetPasswordWithToken(value) {
  return resetPasswordWithTokenUsingPool(pool, value);
}

module.exports = {
  invalidateActiveRequests,
  createRequest,
  findLatestRequestByUserId,
  recordFailedAttempt,
  markOtpVerified,
  invalidateRequest,
  resetPasswordWithToken,
  resetPasswordWithTokenUsingPool
};
