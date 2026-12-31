const pool = require('../config/db');

const mediaColumns = `
  m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
  m.cover_url, m.duration_seconds, m.release_date, m.visibility, m.status,
  m.access_tier, m.play_count, m.last_played_at, m.created_at, m.updated_at,
  (SELECT GROUP_CONCAT(ar.id ORDER BY ma2.display_order, ar.name SEPARATOR ',')
   FROM media_artists ma2
   JOIN artists ar ON ar.id = ma2.artist_id
   WHERE ma2.media_item_id = m.id) AS artist_ids,
  (SELECT GROUP_CONCAT(ar.name ORDER BY ma2.display_order, ar.name SEPARATOR '||')
   FROM media_artists ma2
   JOIN artists ar ON ar.id = ma2.artist_id
   WHERE ma2.media_item_id = m.id) AS artist_names,
  (SELECT GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR ', ')
   FROM media_genres mg
   JOIN genres g ON g.id = mg.genre_id
   WHERE mg.media_item_id = m.id) AS genre_names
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

async function countMediaFavorites(mediaId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT COUNT(*) AS total FROM user_favorites WHERE media_item_id = ?',
    [mediaId]
  );
  return Number(rows[0]?.total || 0);
}

async function addAlbumFavorite(userId, albumId, executor = pool) {
  await executor.execute(
    `INSERT INTO album_favorites (user_id, album_id)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE created_at = created_at`,
    [userId, albumId]
  );
}

async function removeAlbumFavorite(userId, albumId, executor = pool) {
  await executor.execute(
    'DELETE FROM album_favorites WHERE user_id = ? AND album_id = ?',
    [userId, albumId]
  );
}

async function countAlbumFavorites(albumId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT COUNT(*) AS total FROM album_favorites WHERE album_id = ?',
    [albumId]
  );
  return Number(rows[0]?.total || 0);
}

async function favoriteAlbumIds(userId) {
  const [rows] = await pool.execute(
    `SELECT album_id
     FROM album_favorites
     WHERE user_id = ?
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  return rows.map((row) => Number(row.album_id));
}

async function addArtistFollow(userId, artistId, executor = pool) {
  await executor.execute(
    `INSERT INTO user_artist_follows (user_id, artist_id)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE created_at = created_at`,
    [userId, artistId]
  );
}

async function removeArtistFollow(userId, artistId, executor = pool) {
  await executor.execute(
    'DELETE FROM user_artist_follows WHERE user_id = ? AND artist_id = ?',
    [userId, artistId]
  );
}

async function countArtistFollowers(artistId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT COUNT(*) AS total FROM user_artist_follows WHERE artist_id = ?',
    [artistId]
  );
  return Number(rows[0]?.total || 0);
}

async function followedArtistIds(userId) {
  const [rows] = await pool.execute(
    `SELECT artist_id
     FROM user_artist_follows
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );
  return rows.map((row) => Number(row.artist_id));
}

async function listFollowedArtists(userId, filters) {
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM user_artist_follows f
     JOIN artists a ON a.id = f.artist_id
     WHERE f.user_id = ? AND a.status = 'ACTIVE'`,
    [userId]
  );
  const [items] = await pool.execute(
    `SELECT a.id, a.name, a.slug, a.biography AS bio, a.image_url AS avatarUrl,
            a.cover_url AS coverUrl, f.created_at AS followedAt,
            (SELECT COUNT(*) FROM user_artist_follows uaf WHERE uaf.artist_id = a.id) AS followerCount,
            (SELECT COUNT(DISTINCT ma.media_item_id) FROM media_artists ma
             JOIN media_items m ON m.id = ma.media_item_id
             WHERE ma.artist_id = a.id AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC') AS mediaCount,
            (SELECT COUNT(DISTINCT aa.album_id) FROM album_artists aa
             JOIN albums al ON al.id = aa.album_id
             WHERE aa.artist_id = a.id AND al.status = 'ACTIVE') AS albumCount
     FROM user_artist_follows f
     JOIN artists a ON a.id = f.artist_id
     WHERE f.user_id = ? AND a.status = 'ACTIVE'
     ORDER BY f.created_at DESC
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    [userId]
  );
  return { items, total: Number(countRows[0]?.total || 0) };
}

async function savePlaylist(userId, playlistId, executor = pool) {
  await executor.execute(
    `INSERT INTO user_saved_playlists (user_id, playlist_id)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE saved_at = saved_at`,
    [userId, playlistId]
  );
}

async function unsavePlaylist(userId, playlistId, executor = pool) {
  await executor.execute(
    'DELETE FROM user_saved_playlists WHERE user_id = ? AND playlist_id = ?',
    [userId, playlistId]
  );
}

async function isPlaylistSaved(userId, playlistId, executor = pool) {
  const [rows] = await executor.execute(
    'SELECT 1 FROM user_saved_playlists WHERE user_id = ? AND playlist_id = ? LIMIT 1',
    [userId, playlistId]
  );
  return rows.length > 0;
}

async function savedPlaylistIds(userId) {
  const [rows] = await pool.execute(
    `SELECT playlist_id
     FROM user_saved_playlists
     WHERE user_id = ?
     ORDER BY saved_at DESC`,
    [userId]
  );
  return rows.map((row) => Number(row.playlist_id));
}

async function listSavedPlaylists(userId, filters) {
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM user_saved_playlists sp
     JOIN playlists p ON p.id = sp.playlist_id
     WHERE sp.user_id = ? AND p.visibility = 'PUBLIC'`,
    [userId]
  );
  const [items] = await pool.execute(
    `SELECT
       p.id, p.user_id, p.name, p.description, p.visibility,
       p.created_at, p.updated_at, sp.saved_at AS saved_at,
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
     FROM user_saved_playlists sp
     JOIN playlists p ON p.id = sp.playlist_id
     WHERE sp.user_id = ? AND p.visibility = 'PUBLIC'
     ORDER BY sp.saved_at DESC, p.id DESC
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    [userId]
  );
  return { items, total: Number(countRows[0]?.total || 0) };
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

async function listRecentlyPlayed(userId, limit = 20) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const [countRows] = await pool.execute(
    `SELECT COUNT(DISTINCT ph.media_item_id) AS total
     FROM play_history ph
     JOIN media_items m ON m.id = ph.media_item_id
     WHERE ph.user_id = ? AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'`,
    [userId]
  );
  const [items] = await pool.execute(
    `SELECT ${mediaColumns}, recent.last_played_at AS played_at
     FROM (
       SELECT media_item_id, MAX(played_at) AS last_played_at
       FROM play_history
       WHERE user_id = ?
       GROUP BY media_item_id
       ORDER BY last_played_at DESC
       LIMIT ${safeLimit}
     ) recent
     JOIN media_items m ON m.id = recent.media_item_id
     WHERE m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'
     ORDER BY recent.last_played_at DESC`,
    [userId]
  );
  return { items, total: Number(countRows[0]?.total || 0) };
}

async function recordPlayHistory(userId, mediaId, durationSeconds = null) {
  await pool.execute(
    `INSERT INTO play_history (user_id, media_item_id, duration_seconds, progress_seconds, completed)
     VALUES (?, ?, ?, 0, 0)`,
    [userId, mediaId, durationSeconds]
  );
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
  countMediaFavorites,
  addAlbumFavorite,
  removeAlbumFavorite,
  countAlbumFavorites,
  favoriteAlbumIds,
  addArtistFollow,
  removeArtistFollow,
  countArtistFollowers,
  followedArtistIds,
  listFollowedArtists,
  savePlaylist,
  unsavePlaylist,
  isPlaylistSaved,
  savedPlaylistIds,
  listSavedPlaylists,
  favoriteIds,
  listFavorites,
  listRecentlyPlayed,
  recordPlayHistory,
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
