const pool = require('../config/db');

const mediaColumns = `
  m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
  m.cover_url, m.duration_seconds, m.release_date, m.visibility, m.status,
  m.access_tier, m.play_count, m.last_played_at, m.created_at, m.updated_at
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

async function addFavorite(userId, mediaId, executor = pool) {
  await executor.execute(
    `INSERT INTO user_favorites (user_id, media_item_id)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE created_at = created_at`,
    [userId, mediaId]
  );
}

async function removeFavorite(userId, mediaId, executor = pool) {
  await executor.execute(
    'DELETE FROM user_favorites WHERE user_id = ? AND media_item_id = ?',
    [userId, mediaId]
  );
}

async function favoriteIds(userId) {
  const [rows] = await pool.execute(
    `SELECT media_item_id
     FROM user_favorites
     WHERE user_id = ?
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  return rows.map((row) => Number(row.media_item_id));
}

async function listFavorites(userId, filters) {
  const mediaTypeSql = filters.mediaType ? ' AND m.media_type = ?' : '';
  const parameters = filters.mediaType
    ? [userId, filters.mediaType]
    : [userId];
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM user_favorites f
     JOIN media_items m ON m.id = f.media_item_id
     WHERE f.user_id = ?
       AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'${mediaTypeSql}`,
    parameters
  );
  const [items] = await pool.execute(
    `SELECT ${mediaColumns}
     FROM user_favorites f
     JOIN media_items m ON m.id = f.media_item_id
     WHERE f.user_id = ?
       AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'${mediaTypeSql}
     ORDER BY f.created_at DESC, f.id DESC
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    parameters
  );
  return { items, total: Number(countRows[0]?.total || 0) };
}

async function countPlaylists(userId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT COUNT(*) AS total FROM playlists WHERE user_id = ?',
    [userId]
  );
  return Number(rows[0]?.total || 0);
}

async function createPlaylist(userId, values, executor = pool) {
  const [result] = await executor.execute(
    `INSERT INTO playlists (user_id, name, description, visibility)
     VALUES (?, ?, ?, ?)`,
    [userId, values.name, values.description, values.visibility]
  );
  return findPlaylistById(result.insertId, executor);
}

async function findPlaylistById(id, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT id, user_id, name, description, visibility, created_at, updated_at
     FROM playlists
     WHERE id = ?
     LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return rows[0] || null;
}

async function listPlaylists(userId, filters) {
  const [countRows] = await pool.execute(
    'SELECT COUNT(*) AS total FROM playlists WHERE user_id = ?',
    [userId]
  );
  const [items] = await pool.execute(
    `SELECT
       p.id, p.user_id, p.name, p.description, p.visibility,
       p.created_at, p.updated_at,
       (SELECT COUNT(*)
        FROM playlist_items counted
        WHERE counted.playlist_id = p.id) AS item_count,
       (SELECT first_media.cover_url
        FROM playlist_items first_item
        JOIN media_items first_media ON first_media.id = first_item.media_item_id
        WHERE first_item.playlist_id = p.id
          AND first_media.status = 'ACTIVE'
          AND first_media.visibility = 'PUBLIC'
        ORDER BY first_item.position ASC, first_item.id ASC
        LIMIT 1) AS cover_url
     FROM playlists p
     WHERE p.user_id = ?
     ORDER BY p.updated_at DESC, p.id DESC
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    [userId]
  );
  return { items, total: Number(countRows[0]?.total || 0) };
}

async function updatePlaylist(id, values, executor = pool) {
  const columns = {
    name: 'name',
    description: 'description',
    visibility: 'visibility'
  };
  const assignments = [];
  const parameters = [];
  for (const [key, value] of Object.entries(values)) {
    assignments.push(`${columns[key]} = ?`);
    parameters.push(value);
  }
  parameters.push(id);
  await executor.execute(
    `UPDATE playlists SET ${assignments.join(', ')} WHERE id = ?`,
    parameters
  );
  return findPlaylistById(id, executor);
}

async function deletePlaylist(id, executor = pool) {
  await executor.execute('DELETE FROM playlists WHERE id = ?', [id]);
}

async function playlistItems(playlistId, executor = pool, forUpdate = false) {
  const [rows] = await executor.execute(
    `SELECT pi.id AS playlist_item_id, pi.playlist_id,
            pi.media_item_id, pi.position, pi.added_at,
            ${mediaColumns}
     FROM playlist_items pi
     JOIN media_items m ON m.id = pi.media_item_id
     WHERE pi.playlist_id = ?
       AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'
     ORDER BY pi.position ASC, pi.id ASC${forUpdate ? ' FOR UPDATE' : ''}`,
    [playlistId]
  );
  return rows;
}

async function countPlaylistItems(playlistId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT COUNT(*) AS total FROM playlist_items WHERE playlist_id = ?',
    [playlistId]
  );
  return Number(rows[0]?.total || 0);
}

async function addPlaylistItem(playlistId, mediaId, executor) {
  const [rows] = await executor.execute(
    `SELECT COALESCE(MAX(position), 0) + 1 AS next_position
     FROM playlist_items
     WHERE playlist_id = ?`,
    [playlistId]
  );
  const position = Number(rows[0].next_position);
  await executor.execute(
    `INSERT INTO playlist_items (playlist_id, media_item_id, position)
     VALUES (?, ?, ?)`,
    [playlistId, mediaId, position]
  );
  return position;
}

async function removePlaylistItem(playlistId, mediaId, executor) {
  const [result] = await executor.execute(
    'DELETE FROM playlist_items WHERE playlist_id = ? AND media_item_id = ?',
    [playlistId, mediaId]
  );
  return result.affectedRows > 0;
}

async function reorderPlaylistItems(playlistId, mediaIds, executor) {
  if (!mediaIds.length) return;
  const [rows] = await executor.execute(
    `SELECT COALESCE(MAX(position), 0) AS max_position
     FROM playlist_items
     WHERE playlist_id = ?`,
    [playlistId]
  );
  const temporaryOffset = Number(rows[0].max_position) + mediaIds.length + 1;
  await executor.execute(
    `UPDATE playlist_items
     SET position = position + ?
     WHERE playlist_id = ?`,
    [temporaryOffset, playlistId]
  );
  for (let index = 0; index < mediaIds.length; index += 1) {
    await executor.execute(
      `UPDATE playlist_items
       SET position = ?
       WHERE playlist_id = ? AND media_item_id = ?`,
      [index + 1, playlistId, mediaIds[index]]
    );
  }
}

module.exports = {
  withTransaction,
  addFavorite,
  removeFavorite,
  favoriteIds,
  listFavorites,
  countPlaylists,
  createPlaylist,
  findPlaylistById,
  listPlaylists,
  updatePlaylist,
  deletePlaylist,
  playlistItems,
  countPlaylistItems,
  addPlaylistItem,
  removePlaylistItem,
  reorderPlaylistItems
};
