const pool = require('../config/db');

const fileColumns = `
  id, media_item_id, file_type, quality, bitrate, codec, mime_type,
  storage_type, storage_driver, object_key, storage_path, storage_url,
  file_size, duration_seconds,
  checksum, original_name, is_default, status, created_at, updated_at
`;

async function hasDefaultAudio(mediaId) {
  return hasDefaultFileType(mediaId, 'AUDIO');
}

async function hasDefaultFileType(mediaId, fileType) {
  const [rows] = await pool.execute(
    `SELECT id
     FROM media_files
     WHERE media_item_id = ?
       AND file_type = ?
       AND status = 'ACTIVE'
       AND is_default = TRUE
     LIMIT 1`,
    [mediaId, fileType]
  );
  return Boolean(rows[0]);
}

async function create(values) {
  const [result] = await pool.execute(
    `INSERT INTO media_files (
       media_item_id, file_type, quality, mime_type, storage_type,
       storage_driver, object_key, storage_path, storage_url,
       file_size, checksum, original_name,
       is_default, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
    [
      values.mediaId,
      values.fileType,
      values.quality,
      values.mimeType,
      values.storageType,
      values.storageDriver,
      values.objectKey,
      values.storagePath,
      values.storageUrl,
      values.fileSize,
      values.checksum,
      values.originalName,
      values.isDefault
    ]
  );
  return findById(result.insertId);
}

async function findById(id) {
  const [rows] = await pool.execute(
    `SELECT ${fileColumns}
     FROM media_files
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function findByMediaAndId(mediaId, id) {
  const [rows] = await pool.execute(
    `SELECT ${fileColumns}
     FROM media_files
     WHERE id = ? AND media_item_id = ?
     LIMIT 1`,
    [id, mediaId]
  );
  return rows[0] || null;
}

async function listByMediaId(mediaId) {
  const [rows] = await pool.execute(
    `SELECT ${fileColumns}
     FROM media_files
     WHERE media_item_id = ? AND status = 'ACTIVE'
     ORDER BY file_type ASC, is_default DESC, created_at DESC`,
    [mediaId]
  );
  return rows;
}

async function findPrimaryPlayableByMediaId(mediaId, mediaType = 'AUDIO') {
  const preferredType = mediaType === 'VIDEO' ? 'VIDEO' : 'AUDIO';
  const [rows] = await pool.execute(
    `SELECT ${fileColumns}
     FROM media_files
     WHERE media_item_id = ?
       AND file_type = ?
       AND status = 'ACTIVE'
     ORDER BY is_default DESC,
       quality = 'ORIGINAL' DESC,
       created_at ASC
     LIMIT 1`,
    [mediaId, preferredType]
  );
  return rows[0] || null;
}

async function remove(id) {
  const [result] = await pool.execute(
    'DELETE FROM media_files WHERE id = ?',
    [id]
  );
  return result.affectedRows > 0;
}

module.exports = {
  hasDefaultAudio,
  hasDefaultFileType,
  create,
  findById,
  findByMediaAndId,
  listByMediaId,
  findPrimaryPlayableByMediaId,
  remove
};
