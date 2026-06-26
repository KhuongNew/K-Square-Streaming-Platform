const pool = require('../config/db');

async function findByEmail(email) {
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, display_name, status,
            email_verified_at, created_at, updated_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

async function findById(id) {
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, display_name, status,
            email_verified_at, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function createUser({ email, passwordHash, displayName, status = 'PENDING_EMAIL' }) {
  const [result] = await pool.execute(
    'INSERT INTO users (email, password_hash, display_name, status) VALUES (?, ?, ?, ?)',
    [email, passwordHash, displayName, status]
  );
  return findById(result.insertId);
}

async function findRolesByUserId(userId) {
  const [rows] = await pool.execute(
    `SELECT r.name
     FROM roles r
     INNER JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ?
     ORDER BY r.name`,
    [userId]
  );
  return rows.map((row) => row.name);
}

async function assignRoleByName(userId, roleName) {
  const [roles] = await pool.execute('SELECT id FROM roles WHERE name = ? LIMIT 1', [roleName]);
  if (!roles[0]) {
    throw new Error(`Role not found: ${roleName}`);
  }

  await pool.execute(
    'INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)',
    [userId, roles[0].id]
  );
}

async function createRefreshToken({ userId, tokenHash, expiresAt }) {
  await pool.execute(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
    [userId, tokenHash, expiresAt]
  );
}

async function findRefreshToken(tokenHash) {
  const [rows] = await pool.execute(
    'SELECT id, user_id, token_hash, expires_at, revoked_at, created_at FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
    [tokenHash]
  );
  return rows[0] || null;
}

async function revokeRefreshToken(tokenHash) {
  await pool.execute(
    'UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = ? AND revoked_at IS NULL',
    [tokenHash]
  );
}

async function revokeRefreshTokensForUser(userId) {
  await pool.execute(
    'UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL',
    [userId]
  );
}

async function markEmailVerified(userId) {
  await pool.execute(
    `UPDATE users
     SET status = 'ACTIVE',
         email_verified_at = COALESCE(email_verified_at, CURRENT_TIMESTAMP)
     WHERE id = ? AND status = 'PENDING_EMAIL'`,
    [userId]
  );
  return findById(userId);
}

async function updatePassword(userId, passwordHash) {
  await pool.execute(
    'UPDATE users SET password_hash = ? WHERE id = ?',
    [passwordHash, userId]
  );
  return findById(userId);
}

async function deleteById(userId) {
  await pool.execute('DELETE FROM users WHERE id = ?', [userId]);
}

module.exports = {
  findByEmail,
  findById,
  createUser,
  findRolesByUserId,
  assignRoleByName,
  createRefreshToken,
  findRefreshToken,
  revokeRefreshToken,
  revokeRefreshTokensForUser,
  markEmailVerified,
  updatePassword,
  deleteById
};
