const pool = require('../config/db');

const mediaColumns = `
  m.id, m.title, m.slug, m.description, m.media_type, m.mood_label,
  m.mood_confidence, m.mood_model_version, m.mood_analyzed_at, m.album_id,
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
    const pattern = `%${filters.q}%`;
    const numericId = /^\d+$/.test(filters.q) ? Number(filters.q) : null;
    const searchParts = [
      'm.title LIKE ?',
      'm.slug LIKE ?',
      'a.title LIKE ?',
      `EXISTS (
        SELECT 1 FROM media_artists ma_s
        JOIN artists ar_s ON ar_s.id = ma_s.artist_id
        WHERE ma_s.media_item_id = m.id AND ar_s.name LIKE ?
      )`,
      `EXISTS (
        SELECT 1 FROM media_genres mg_s
        JOIN genres g_s ON g_s.id = mg_s.genre_id
        WHERE mg_s.media_item_id = m.id AND g_s.name LIKE ?
      )`
    ];
    params.push(pattern, pattern, pattern, pattern, pattern);
    if (numericId) {
      searchParts.push('m.id = ?');
      params.push(numericId);
    }
    conditions.push(`(${searchParts.join(' OR ')})`);
  }
  for (const [field, column] of Object.entries({
    status: 'm.status',
    visibility: 'm.visibility',
    mediaType: 'm.media_type',
    moodLabel: 'm.mood_label',
    accessTier: 'm.access_tier'
  })) {
    if (filters[field]) {
      conditions.push(`${column} = ?`);
      params.push(filters[field]);
    }
  }
  if (filters.albumId) {
    conditions.push('m.album_id = ?');
    params.push(filters.albumId);
  }
  if (filters.artistId) {
    conditions.push(`EXISTS (
      SELECT 1 FROM media_artists ma_filter
      WHERE ma_filter.media_item_id = m.id AND ma_filter.artist_id = ?
    )`);
    params.push(filters.artistId);
  }
  if (!filters.status) {
    conditions.push("m.status <> 'DELETED'");
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sortColumns = {
    title: 'm.title',
    createdAt: 'm.created_at',
    updatedAt: 'm.updated_at',
    duration: 'm.duration_seconds',
    playCount: 'm.play_count'
  };
  const orderColumn = sortColumns[filters.sortBy] || 'm.updated_at';
  const orderDirection = filters.sortDir === 'asc' ? 'ASC' : 'DESC';
  const [rows, countResult, summaryResult] = await Promise.all([
    pool.execute(
      `SELECT ${mediaListColumns}, a.title AS album_title
       FROM media_items m LEFT JOIN albums a ON a.id = m.album_id
       ${where}
       ORDER BY ${orderColumn} ${orderDirection}, m.id ${orderDirection}
       LIMIT ${filters.limit} OFFSET ${filters.offset}`,
      params
    ).then(([r]) => r),
    pool.execute(
      `SELECT COUNT(*) AS total
       FROM media_items m LEFT JOIN albums a ON a.id = m.album_id
       ${where}`,
      params
    ).then(([r]) => r),
    pool.execute(
      `SELECT
         COUNT(*) AS allCount,
         SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS draftCount,
         SUM(CASE WHEN visibility = 'PUBLIC' THEN 1 ELSE 0 END) AS publicCount,
         SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS activeCount
       FROM media_items
       WHERE status <> 'DELETED'`
    ).then(([r]) => r)
  ]);
  const s = summaryResult[0] || {};
  return {
    rows,
    total: Number(countResult[0].total),
    summary: {
      all: Number(s.allCount || 0),
      draft: Number(s.draftCount || 0),
      public: Number(s.publicCount || 0),
      active: Number(s.activeCount || 0)
    }
  };
}

async function createMedia(values) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO media_items (
         title, slug, description, media_type, album_id, cover_url,
         duration_seconds, release_date, visibility, status, access_tier,
         created_by_user_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        values.title,
        values.slug,
        values.description,
        values.mediaType,
        values.albumId,
        values.coverUrl,
        values.durationSeconds,
        values.releaseDate,
        values.visibility,
        values.status,
        values.accessTier,
        values.createdByUserId
      ]
    );
    const mediaId = result.insertId;
    if (values.artistIds !== undefined) {
      for (let index = 0; index < values.artistIds.length; index += 1) {
        await connection.execute(
          `INSERT INTO media_artists
           (media_item_id, artist_id, credit_role, display_order)
           VALUES (?, ?, 'PRIMARY', ?)`,
          [mediaId, values.artistIds[index], index]
        );
      }
    }
    if (values.genreIds !== undefined) {
      for (const genreId of values.genreIds) {
        await connection.execute(
          'INSERT INTO media_genres (media_item_id, genre_id) VALUES (?, ?)',
          [mediaId, genreId]
        );
      }
    }
    if (values.trackNumber !== undefined && values.albumId) {
      await connection.execute(
        `DELETE at FROM album_tracks at
         JOIN media_items m ON m.id = at.media_item_id
         WHERE at.album_id = ? AND at.disc_number = 1 AND at.track_number = ?
           AND m.status = 'DELETED'`,
        [values.albumId, values.trackNumber]
      );
      await connection.execute(
        `INSERT INTO album_tracks (album_id, media_item_id, disc_number, track_number)
         VALUES (?, ?, 1, ?)`,
        [values.albumId, mediaId, values.trackNumber]
      );
    }
    await connection.commit();
    return findMedia(mediaId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function findMedia(id) {
  const [rows] = await pool.execute(
    `SELECT ${mediaColumns}, m.audio_features_json, a.title AS album_title, a.slug AS album_slug,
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
    async list(filters) {
      const conditions = [];
      const params = [];
      const { q, limit, offset, artistId, status, sortBy, sortDir, minTrackCount, maxTrackCount, minMediaCount, maxMediaCount, minAlbumCount, maxAlbumCount } = filters;
      if (q) {
        if (typeof columns.buildSearch === 'function') {
          conditions.push(columns.buildSearch(q, params));
        } else {
          const searchParts = columns.search.map((column) => `${column} LIKE ?`);
          columns.search.forEach(() => params.push(`%${q}%`));
          if (/^\d+$/.test(q)) {
            searchParts.push(`${table}.id = ?`);
            params.push(Number(q));
          }
          conditions.push(`(${searchParts.join(' OR ')})`);
        }
      }
      if (artistId) {
        conditions.push(`EXISTS (
          SELECT 1 FROM album_artists aa_filter
          WHERE aa_filter.album_id = ${table}.id AND aa_filter.artist_id = ?
        )`);
        params.push(artistId);
      }
      if (status && columns.map.status) {
        conditions.push(`${table}.status = ?`);
        params.push(status);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const having = [];
      const havingParams = [];
      if (minTrackCount !== null && minTrackCount !== undefined) { having.push('trackCount >= ?'); havingParams.push(minTrackCount); }
      if (maxTrackCount !== null && maxTrackCount !== undefined) { having.push('trackCount <= ?'); havingParams.push(maxTrackCount); }
      if (minMediaCount !== null && minMediaCount !== undefined) { having.push('mediaCount >= ?'); havingParams.push(minMediaCount); }
      if (maxMediaCount !== null && maxMediaCount !== undefined) { having.push('mediaCount <= ?'); havingParams.push(maxMediaCount); }
      if (minAlbumCount !== null && minAlbumCount !== undefined) { having.push('albumCount >= ?'); havingParams.push(minAlbumCount); }
      if (maxAlbumCount !== null && maxAlbumCount !== undefined) { having.push('albumCount <= ?'); havingParams.push(maxAlbumCount); }
      const havingClause = having.length ? `HAVING ${having.join(' AND ')}` : '';
      const sortable = columns.sort || {};
      const orderBy = sortable[sortBy] || orderColumn;
      const direction = sortDir === 'desc' ? 'DESC' : 'ASC';
      const countSql = having.length
        ? `SELECT COUNT(*) AS total FROM (
            SELECT ${columns.countSelect || columns.select} FROM ${table} ${where}
            ${havingClause}
          ) counted`
        : `SELECT COUNT(*) AS total FROM ${table} ${where}`;
      const countParams = having.length ? [...params, ...havingParams] : params;
      const [rows, countRows] = await Promise.all([
        pool.execute(
          `SELECT ${columns.select} FROM ${table} ${where}
           ${havingClause}
           ORDER BY ${orderBy} ${direction}, ${table}.id ${direction} LIMIT ${limit} OFFSET ${offset}`,
          [...params, ...havingParams]
        ).then(([r]) => r),
        pool.execute(countSql, countParams).then(([r]) => r)
      ]);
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
    (SELECT COUNT(*) FROM user_artist_follows uaf WHERE uaf.artist_id = artists.id) AS followerCount,
    (SELECT COUNT(DISTINCT ma.media_item_id)
     FROM media_artists ma
     JOIN media_items m ON m.id = ma.media_item_id
     WHERE ma.artist_id = artists.id AND m.status <> 'DELETED') AS mediaCount,
    (SELECT COUNT(DISTINCT aa.album_id)
     FROM album_artists aa
     JOIN albums al ON al.id = aa.album_id
     WHERE aa.artist_id = artists.id) AS albumCount`,
  countSelect: `id,
    (SELECT COUNT(DISTINCT ma.media_item_id)
     FROM media_artists ma
     JOIN media_items m ON m.id = ma.media_item_id
     WHERE ma.artist_id = artists.id AND m.status <> 'DELETED') AS mediaCount,
    (SELECT COUNT(DISTINCT aa.album_id)
     FROM album_artists aa
     JOIN albums al ON al.id = aa.album_id
     WHERE aa.artist_id = artists.id) AS albumCount`,
  search: ['name', 'slug'],
  sort: {
    name: 'artists.name',
    createdAt: 'artists.created_at',
    followerCount: 'followerCount',
    mediaCount: 'mediaCount',
    albumCount: 'albumCount'
  },
  map: { name: 'name', slug: 'slug', biography: 'biography', imageUrl: 'image_url', status: 'status' }
}, 'name');

const albums = resourceRepository('albums', {
  select: `id, title, slug, primary_artist_id, description, cover_url AS coverUrl,
    release_date AS releaseDate, album_type AS albumType, status, created_at, updated_at,
    (SELECT GROUP_CONCAT(a.name ORDER BY aa.position, a.name SEPARATOR ', ')
     FROM album_artists aa
     JOIN artists a ON a.id = aa.artist_id
     WHERE aa.album_id = albums.id) AS artistNames,
    (SELECT COUNT(DISTINCT at.media_item_id)
     FROM album_tracks at
     JOIN media_items m ON m.id = at.media_item_id
     WHERE at.album_id = albums.id AND m.status <> 'DELETED') AS trackCount`,
  countSelect: `id,
    (SELECT COUNT(DISTINCT at.media_item_id)
     FROM album_tracks at
     JOIN media_items m ON m.id = at.media_item_id
     WHERE at.album_id = albums.id AND m.status <> 'DELETED') AS trackCount`,
  search: ['title', 'slug'],
  buildSearch(q, params) {
    const pattern = `%${q}%`;
    const parts = [
      'albums.title LIKE ?',
      'albums.slug LIKE ?',
      `EXISTS (
        SELECT 1 FROM album_artists aa_s
        JOIN artists ar_s ON ar_s.id = aa_s.artist_id
        WHERE aa_s.album_id = albums.id AND ar_s.name LIKE ?
      )`
    ];
    params.push(pattern, pattern, pattern);
    if (/^\d+$/.test(q)) {
      parts.push('albums.id = ?');
      params.push(Number(q));
    }
    return `(${parts.join(' OR ')})`;
  },
  sort: {
    title: 'albums.title',
    releaseDate: 'albums.release_date',
    createdAt: 'albums.created_at',
    trackCount: 'trackCount'
  },
  map: {
    title: 'title', slug: 'slug', primaryArtistId: 'primary_artist_id',
    description: 'description', coverUrl: 'cover_url', releaseDate: 'release_date', status: 'status'
  }
}, 'title');

const genres = resourceRepository('genres', {
  select: 'id, name, slug, created_at',
  search: ['name', 'slug'],
  map: { name: 'name', slug: 'slug' }
}, 'name');

module.exports = {
  listMedia,
  createMedia,
  findMedia,
  updateMedia,
  syncMediaAlbumTrack,
  listRelatedMediaIds,
  artists,
  albums,
  genres
};
