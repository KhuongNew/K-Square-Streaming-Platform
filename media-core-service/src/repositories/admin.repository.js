const pool = require('../config/db');

const mediaColumns = `
  m.id, m.title, m.slug, m.description, m.media_type, m.album_id,
  m.cover_url, m.duration_seconds, m.release_date, m.visibility, m.status,
  m.access_tier, m.created_by_user_id, m.play_count, m.created_at, m.updated_at
`;

const mediaListColumns = `
  ${mediaColumns},
  (SELECT GROUP_CONCAT(ar.name ORDER BY ma.display_order, ar.name SEPARATOR ', ')
   FROM media_artists ma
   JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = m.id) AS artist_names,
  (SELECT GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR ', ')
   FROM media_genres mg
   JOIN genres g ON g.id = mg.genre_id
   WHERE mg.media_item_id = m.id) AS genre_names
`;

async function listMedia(filters) {
  const conditions = [];
  const params = [];
  if (filters.q) {
    conditions.push('(m.title LIKE ? OR m.slug LIKE ? OR m.description LIKE ?)');
    const pattern = `%${filters.q}%`;
    params.push(pattern, pattern, pattern);
  }
  for (const [field, column] of Object.entries({
    status: 'm.status',
    visibility: 'm.visibility',
    mediaType: 'm.media_type',
    accessTier: 'm.access_tier'
  })) {
    if (filters[field]) {
      conditions.push(`${column} = ?`);
      params.push(filters[field]);
    }
  }
  if (!filters.status) {
    conditions.push("m.status <> 'DELETED'");
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT ${mediaListColumns}, a.title AS album_title
     FROM media_items m LEFT JOIN albums a ON a.id = m.album_id
     ${where}
     ORDER BY m.updated_at DESC
     LIMIT ${filters.limit} OFFSET ${filters.offset}`,
    params
  );
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM media_items m ${where}`,
    params
  );
  return { rows, total: Number(countRows[0].total) };
}

async function findMedia(id) {
  const [rows] = await pool.execute(
    `SELECT ${mediaColumns}, a.title AS album_title, a.slug AS album_slug,
       (SELECT at.track_number
        FROM album_tracks at
        WHERE at.media_item_id = m.id AND at.album_id = m.album_id
        LIMIT 1) AS track_number
     FROM media_items m LEFT JOIN albums a ON a.id = m.album_id
     WHERE m.id = ? LIMIT 1`,
    [id]
  );
  if (!rows[0]) return null;
  const [artists] = await pool.execute(
    `SELECT ar.id, ar.name, ar.slug, ma.credit_role, ma.display_order
     FROM media_artists ma JOIN artists ar ON ar.id = ma.artist_id
     WHERE ma.media_item_id = ? ORDER BY ma.display_order, ar.name`,
    [id]
  );
  const [genres] = await pool.execute(
    `SELECT g.id, g.name, g.slug
     FROM media_genres mg JOIN genres g ON g.id = mg.genre_id
     WHERE mg.media_item_id = ? ORDER BY g.name`,
    [id]
  );
  return { ...rows[0], artists, genres };
}

async function syncMediaAlbumTrack(mediaId, albumId, trackNumber) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('DELETE FROM album_tracks WHERE media_item_id = ?', [mediaId]);
    if (albumId) {
      await connection.execute(
        `DELETE at FROM album_tracks at
         JOIN media_items m ON m.id = at.media_item_id
         WHERE at.album_id = ? AND at.disc_number = 1 AND at.track_number = ?
           AND m.status = 'DELETED'`,
        [albumId, trackNumber]
      );
      await connection.execute(
        `INSERT INTO album_tracks (album_id, media_item_id, disc_number, track_number)
         VALUES (?, ?, 1, ?)`,
        [albumId, mediaId, trackNumber]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function updateMedia(id, values) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const columns = {
      title: 'title', slug: 'slug', description: 'description',
      mediaType: 'media_type', albumId: 'album_id', coverUrl: 'cover_url',
      durationSeconds: 'duration_seconds', releaseDate: 'release_date', visibility: 'visibility',
      status: 'status', accessTier: 'access_tier'
    };
    const assignments = [];
    const params = [];
    Object.entries(values).forEach(([key, value]) => {
      if (columns[key]) {
        assignments.push(`${columns[key]} = ?`);
        params.push(value);
      }
    });
    if (assignments.length) {
      await connection.execute(
        `UPDATE media_items SET ${assignments.join(', ')} WHERE id = ?`,
        [...params, id]
      );
    }
    if (values.artistIds !== undefined) {
      await connection.execute('DELETE FROM media_artists WHERE media_item_id = ?', [id]);
      for (let index = 0; index < values.artistIds.length; index += 1) {
        await connection.execute(
          `INSERT INTO media_artists
           (media_item_id, artist_id, credit_role, display_order)
           VALUES (?, ?, 'PRIMARY', ?)`,
          [id, values.artistIds[index], index]
        );
      }
    }
    if (values.genreIds !== undefined) {
      await connection.execute('DELETE FROM media_genres WHERE media_item_id = ?', [id]);
      for (const genreId of values.genreIds) {
        await connection.execute(
          'INSERT INTO media_genres (media_item_id, genre_id) VALUES (?, ?)',
          [id, genreId]
        );
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listRelatedMediaIds(resource, id) {
  const queries = {
    artists: `SELECT DISTINCT media_item_id AS id
              FROM media_artists WHERE artist_id = ?`,
    albums: 'SELECT id FROM media_items WHERE album_id = ?',
    genres: `SELECT DISTINCT media_item_id AS id
             FROM media_genres WHERE genre_id = ?`
  };
  const [rows] = await pool.execute(queries[resource], [id]);
  return rows.map((row) => Number(row.id));
}

function resourceRepository(table, columns, orderColumn) {
  return {
    async list({ q, limit, offset, artistId }) {
      const conditions = [];
      const params = [];
      if (q) {
        conditions.push(`(${columns.search.map((column) => `${column} LIKE ?`).join(' OR ')})`);
        columns.search.forEach(() => params.push(`%${q}%`));
      }
      if (artistId) {
        conditions.push('primary_artist_id = ?');
        params.push(artistId);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [rows] = await pool.execute(
        `SELECT ${columns.select} FROM ${table} ${where}
         ORDER BY ${orderColumn} LIMIT ${limit} OFFSET ${offset}`,
        params
      );
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM ${table} ${where}`,
        params
      );
      return { rows, total: Number(countRows[0].total) };
    },
    async find(id) {
      const [rows] = await pool.execute(
        `SELECT ${columns.select} FROM ${table} WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async create(values) {
      const keys = Object.keys(values);
      const [result] = await pool.execute(
        `INSERT INTO ${table} (${keys.map((key) => columns.map[key]).join(', ')})
         VALUES (${keys.map(() => '?').join(', ')})`,
        keys.map((key) => values[key])
      );
      return this.find(result.insertId);
    },
    async update(id, values) {
      const keys = Object.keys(values);
      await pool.execute(
        `UPDATE ${table} SET ${keys.map((key) => `${columns.map[key]} = ?`).join(', ')}
         WHERE id = ?`,
        [...keys.map((key) => values[key]), id]
      );
      return this.find(id);
    },
    async remove(id) {
      const [result] = await pool.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
      return result.affectedRows > 0;
    }
  };
}

const artists = resourceRepository('artists', {
  select: `id, name, slug, biography AS bio, image_url AS avatarUrl,
    cover_url AS coverUrl, status, created_at, updated_at,
    (SELECT COUNT(*) FROM media_artists ma WHERE ma.artist_id = artists.id) AS mediaCount`,
  search: ['name', 'slug'],
  map: { name: 'name', slug: 'slug', biography: 'biography', imageUrl: 'image_url' }
}, 'name');

const albums = resourceRepository('albums', {
  select: `id, title, slug, primary_artist_id, description, cover_url AS coverUrl,
    release_date AS releaseDate, album_type AS albumType, status, created_at, updated_at,
    (SELECT GROUP_CONCAT(a.name ORDER BY aa.position, a.name SEPARATOR ', ')
     FROM album_artists aa
     JOIN artists a ON a.id = aa.artist_id
     WHERE aa.album_id = albums.id) AS artistNames,
    (SELECT COUNT(*) FROM album_tracks at WHERE at.album_id = albums.id) AS trackCount`,
  search: ['title', 'slug'],
  map: {
    title: 'title', slug: 'slug', primaryArtistId: 'primary_artist_id',
    description: 'description', coverUrl: 'cover_url', releaseDate: 'release_date'
  }
}, 'title');

const genres = resourceRepository('genres', {
  select: 'id, name, slug, created_at',
  search: ['name', 'slug'],
  map: { name: 'name', slug: 'slug' }
}, 'name');

module.exports = {
  listMedia,
  findMedia,
  updateMedia,
  syncMediaAlbumTrack,
  listRelatedMediaIds,
  artists,
  albums,
  genres
};
