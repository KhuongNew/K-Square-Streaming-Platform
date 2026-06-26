const pool = require('../config/db');

async function findByUserId(userId) {
  const [rows] = await pool.execute(
    `SELECT u.id, u.email, u.status, u.email_verified_at, u.created_at AS user_created_at,
       p.display_name, p.bio, p.avatar_object_key, p.avatar_mime_type,
       p.avatar_size_bytes, p.created_at, p.updated_at
     FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id
     WHERE u.id=? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function upsertProfile(userId, values) {
  const columns = Object.keys(values);
  await pool.execute(
    `INSERT INTO user_profiles (user_id,${columns.join(',')})
     VALUES (?,${columns.map(() => '?').join(',')})
     ON DUPLICATE KEY UPDATE ${columns.map((column) => `${column}=VALUES(${column})`).join(',')}`,
    [userId, ...columns.map((column) => values[column])]
  );
  return findByUserId(userId);
}

async function setAvatar(userId, avatar) {
  return upsertProfile(userId, {
    avatar_object_key: avatar.objectKey,
    avatar_mime_type: avatar.mimeType,
    avatar_size_bytes: avatar.size
  });
}

async function clearAvatar(userId) {
  await pool.execute(
    `INSERT INTO user_profiles (user_id,bio) VALUES (?,'')
     ON DUPLICATE KEY UPDATE avatar_object_key=NULL,avatar_mime_type=NULL,avatar_size_bytes=NULL`,
    [userId]
  );
  return findByUserId(userId);
}

module.exports = { findByUserId, upsertProfile, setAvatar, clearAvatar };
