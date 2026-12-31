const pool = require('../config/db');

const mediaSelect = `m.id, m.title, m.slug, m.description, m.media_type, m.album_id, m.cover_url,
  m.duration_seconds, m.release_date, m.visibility, m.status, m.access_tier,
  m.mood_label, m.mood_confidence, m.mood_model_version,
  m.play_count, m.created_at, m.updated_at,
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
   WHERE mg.media_item_id = m.id) AS genre_names,
  (SELECT COUNT(*) FROM user_favorites uf WHERE uf.media_item_id = m.id) AS favorite_count`;

async function uniqueSlug(table, base, excludeId = null) {
  const [rows] = await pool.execute(
    `SELECT slug FROM ${table} WHERE (slug = ? OR slug LIKE ?) ${excludeId ? 'AND id <> ?' : ''}`,
    excludeId ? [base, `${base}-%`, excludeId] : [base, `${base}-%`]
  );
  const used = new Set(rows.map((row) => row.slug));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

async function listArtists({ page, limit, query, sort = 'popular' }) {
  const params = [];
  const search = query ? 'AND (a.name LIKE ? OR a.slug LIKE ?)' : '';
  if (query) params.push(`%${query}%`, `%${query}%`);
  const orderSql = sort === 'name'
    ? 'a.name, a.id'
    : 'followerCount DESC, mediaCount DESC, a.name, a.id';
  const [rows] = await pool.execute(
    `SELECT a.id, a.name, a.slug, a.biography AS bio, a.image_url AS avatarUrl,
       a.cover_url AS coverUrl, a.status,
       COUNT(DISTINCT CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN ma.media_item_id END) AS mediaCount,
       COUNT(DISTINCT CASE WHEN al.status='ACTIVE' THEN aa.album_id END) AS albumCount,
       (SELECT COUNT(*) FROM user_artist_follows uaf WHERE uaf.artist_id=a.id) AS followerCount
     FROM artists a
     LEFT JOIN media_artists ma ON ma.artist_id=a.id
     LEFT JOIN media_items m ON m.id=ma.media_item_id
     LEFT JOIN album_artists aa ON aa.artist_id=a.id
     LEFT JOIN albums al ON al.id=aa.album_id
     WHERE a.status='ACTIVE' ${search}
     GROUP BY a.id ORDER BY ${orderSql} LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    params
  );
  const [count] = await pool.execute(
    `SELECT COUNT(*) total FROM artists a WHERE a.status='ACTIVE' ${search}`,
    params
  );
  return { rows, total: Number(count[0].total) };
}

async function findArtist(id, publicOnly = true) {
  const [rows] = await pool.execute(
    `SELECT a.id, a.name, a.slug, a.biography AS bio, a.image_url AS avatarUrl,
       a.cover_url AS coverUrl, a.status,
       (SELECT COUNT(DISTINCT ma.media_item_id) FROM media_artists ma JOIN media_items m
        ON m.id=ma.media_item_id WHERE ma.artist_id=a.id AND m.status='ACTIVE' AND m.visibility='PUBLIC') mediaCount,
       (SELECT COUNT(DISTINCT aa.album_id) FROM album_artists aa JOIN albums al
        ON al.id=aa.album_id WHERE aa.artist_id=a.id AND al.status='ACTIVE') albumCount,
       (SELECT COUNT(*) FROM user_artist_follows uaf WHERE uaf.artist_id=a.id) followerCount,
       (SELECT COALESCE(SUM(pm.popularity_score),0)
        FROM media_items mi JOIN media_popularity_metrics pm ON pm.media_item_id=mi.id
        WHERE mi.status='ACTIVE' AND mi.visibility='PUBLIC'
          AND EXISTS (SELECT 1 FROM media_artists mx WHERE mx.media_item_id=mi.id
            AND mx.artist_id=a.id AND mx.credit_role IN ('PRIMARY','FEATURED'))) popularityScore
     FROM artists a WHERE a.id=? ${publicOnly ? "AND a.status='ACTIVE'" : ''} LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function findArtistAsset(id) {
  const [rows] = await pool.execute(
    `SELECT id, status, image_url, avatar_object_key, avatar_mime_type, avatar_size_bytes,
            cover_url, cover_object_key, cover_mime_type, cover_size_bytes
     FROM artists WHERE id=? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function artistMedia(id) {
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect}, MIN(ma.credit_role) AS artistRole, MIN(ma.display_order) AS artistPosition
     FROM media_artists ma JOIN media_items m ON m.id=ma.media_item_id
     WHERE ma.artist_id=? AND m.status='ACTIVE' AND m.visibility='PUBLIC'
     GROUP BY m.id
     ORDER BY m.release_date DESC, m.id DESC`,
    [id]
  );
  return rows;
}

async function listAlbums({ page, limit, artistId, albumType, sort, publicOnly = true }) {
  const conditions = publicOnly ? ["al.status='ACTIVE'"] : [];
  const params = [];
  if (artistId) { conditions.push('aa.artist_id=?'); params.push(artistId); }
  if (albumType) { conditions.push('al.album_type=?'); params.push(albumType); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const order = sort === 'title' ? 'al.title, al.id' : 'al.release_date DESC, al.id DESC';
  const [rows] = await pool.execute(
    `SELECT al.id, al.title, al.slug, al.description, al.cover_url AS coverUrl,
       al.release_date AS releaseDate, al.album_type AS albumType, al.status,
       GROUP_CONCAT(DISTINCT a.id ORDER BY aa.position) artistIds,
       GROUP_CONCAT(DISTINCT a.name ORDER BY aa.position SEPARATOR '||') artistNames,
       COUNT(DISTINCT CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN at.media_item_id END) trackCount,
       COALESCE(SUM(DISTINCT CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN m.duration_seconds END),0) totalDuration,
       (SELECT COUNT(*) FROM album_favorites af WHERE af.album_id=al.id) favoriteCount
     FROM albums al LEFT JOIN album_artists aa ON aa.album_id=al.id
     LEFT JOIN artists a ON a.id=aa.artist_id
     LEFT JOIN album_tracks at ON at.album_id=al.id LEFT JOIN media_items m ON m.id=at.media_item_id
     ${where} GROUP BY al.id ORDER BY ${order}
     LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    params
  );
  const [count] = await pool.execute(
    `SELECT COUNT(DISTINCT al.id) total FROM albums al LEFT JOIN album_artists aa ON aa.album_id=al.id ${where}`,
    params
  );
  for (const row of rows) {
    const ids = String(row.artistIds || '').split(',').filter(Boolean);
    const names = String(row.artistNames || '').split('||').filter(Boolean);
    row.artists = ids.map((artistId, index) => ({ id: Number(artistId), name: names[index] || null }));
    delete row.artistIds;
    delete row.artistNames;
  }
  return { rows, total: Number(count[0].total) };
}

async function findAlbum(id, publicOnly = true) {
  const [rows] = await pool.execute(
    `SELECT al.id, al.title, al.slug, al.description, al.cover_url AS coverUrl,
       al.release_date AS releaseDate, al.album_type AS albumType, al.status,
       COUNT(DISTINCT CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN at.media_item_id END) trackCount,
       COALESCE(SUM(CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN m.duration_seconds ELSE 0 END),0) totalDuration,
       COALESCE(SUM(CASE WHEN m.status='ACTIVE' AND m.visibility='PUBLIC' THEN pm.popularity_score ELSE 0 END),0) popularityScore,
       (SELECT COUNT(*) FROM album_favorites af WHERE af.album_id=al.id) favoriteCount
     FROM albums al LEFT JOIN album_tracks at ON at.album_id=al.id
     LEFT JOIN media_items m ON m.id=at.media_item_id
     LEFT JOIN media_popularity_metrics pm ON pm.media_item_id=m.id
     WHERE al.id=? ${publicOnly ? "AND al.status='ACTIVE'" : ''} GROUP BY al.id`,
    [id]
  );
  if (!rows[0]) return null;
  const [artists] = await pool.execute(
    `SELECT a.id, a.name, a.slug, aa.role, aa.position FROM album_artists aa
     JOIN artists a ON a.id=aa.artist_id WHERE aa.album_id=?
     ORDER BY aa.position, a.id`,
    [id]
  );
  return { ...rows[0], artists };
}

async function findAlbumAsset(id) {
  const [rows] = await pool.execute(
    `SELECT id, status, cover_url, cover_object_key, cover_mime_type, cover_size_bytes
     FROM albums WHERE id=? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function albumTracks(id, publicOnly = true) {
  const [rows] = await pool.execute(
    `SELECT ${mediaSelect}, at.disc_number AS discNumber, at.track_number AS trackNumber
     FROM album_tracks at JOIN media_items m ON m.id=at.media_item_id
     WHERE at.album_id=? ${publicOnly ? "AND m.status='ACTIVE' AND m.visibility='PUBLIC'" : ''}
     ORDER BY at.disc_number, at.track_number, m.id`,
    [id]
  );
  return rows;
}

async function createArtist(values) {
  const [result] = await pool.execute(
    `INSERT INTO artists (name,slug,biography,image_url,cover_url,status) VALUES (?,?,?,?,?,?)`,
    [values.name, values.slug, values.bio ?? null, values.avatarUrl ?? null, values.coverUrl ?? null, values.status]
  );
  return findArtist(result.insertId, false);
}

async function updateArtist(id, values) {
  const map = { name:'name', slug:'slug', bio:'biography', avatarUrl:'image_url', coverUrl:'cover_url', status:'status' };
  const keys = Object.keys(values);
  await pool.execute(`UPDATE artists SET ${keys.map((key) => `${map[key]}=?`).join(',')} WHERE id=?`,
    [...keys.map((key) => values[key]), id]);
  return findArtist(id, false);
}

async function updateArtistAsset(id, assetType, values) {
  const fields = assetType === 'avatar'
    ? ['image_url=?', 'avatar_object_key=?', 'avatar_mime_type=?', 'avatar_size_bytes=?']
    : ['cover_url=?', 'cover_object_key=?', 'cover_mime_type=?', 'cover_size_bytes=?'];
  await pool.execute(
    `UPDATE artists SET ${fields.join(',')} WHERE id=?`,
    [values.url, values.objectKey, values.mimeType, values.size, id]
  );
  return findArtist(id, false);
}

async function clearArtistAsset(id, assetType) {
  const fields = assetType === 'avatar'
    ? ['image_url=NULL', 'avatar_object_key=NULL', 'avatar_mime_type=NULL', 'avatar_size_bytes=NULL']
    : ['cover_url=NULL', 'cover_object_key=NULL', 'cover_mime_type=NULL', 'cover_size_bytes=NULL'];
  await pool.execute(`UPDATE artists SET ${fields.join(',')} WHERE id=?`, [id]);
  return findArtist(id, false);
}

async function artistReferenceCount(id) {
  const [rows] = await pool.execute(
    `SELECT (SELECT COUNT(*) FROM media_artists WHERE artist_id=?)
      +(SELECT COUNT(*) FROM album_artists WHERE artist_id=?) total`, [id,id]);
  return Number(rows[0].total);
}
async function deleteArtist(id) { const [r] = await pool.execute('DELETE FROM artists WHERE id=?',[id]); return r.affectedRows; }

async function assertIds(connection, table, ids) {
  if (!ids.length) return;
  const [rows] = await connection.query(`SELECT id FROM ${table} WHERE id IN (?)`, [ids]);
  if (rows.length !== new Set(ids).size) { const e=new Error(`One or more ${table} references do not exist`); e.statusCode=400; e.code='INVALID_REFERENCE'; throw e; }
}

async function createAlbum(values) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertIds(connection, 'artists', values.artistIds);
    const [result] = await connection.execute(
      `INSERT INTO albums (title,slug,description,cover_url,release_date,album_type,status,primary_artist_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [values.title,values.slug,values.description ?? null,values.coverUrl ?? null,values.releaseDate ?? null,values.albumType,values.status,values.artistIds[0]||null]
    );
    for (let i=0;i<values.artistIds.length;i+=1) await connection.execute(
      `INSERT INTO album_artists (album_id,artist_id,role,position) VALUES (?,?,'PRIMARY',?)`,
      [result.insertId, values.artistIds[i], i]
    );
    await connection.commit();
    return findAlbum(result.insertId, false);
  } catch (e) { await connection.rollback(); throw e; } finally { connection.release(); }
}

async function updateAlbum(id, values) {
  const connection=await pool.getConnection();
  try {
    await connection.beginTransaction();
    const artistIds=values.artistIds;
    if (artistIds) await assertIds(connection,'artists',artistIds);
    const map={title:'title',slug:'slug',description:'description',coverUrl:'cover_url',releaseDate:'release_date',albumType:'album_type',status:'status'};
    const keys=Object.keys(values).filter((key)=>map[key]);
    if (keys.length) await connection.execute(`UPDATE albums SET ${keys.map((key)=>`${map[key]}=?`).join(',')} WHERE id=?`,[...keys.map((key)=>values[key]),id]);
    if (artistIds) {
      await connection.execute('DELETE FROM album_artists WHERE album_id=?',[id]);
      for(let i=0;i<artistIds.length;i+=1) await connection.execute(`INSERT INTO album_artists (album_id,artist_id,role,position) VALUES (?,?,'PRIMARY',?)`,[id,artistIds[i],i]);
      await connection.execute('UPDATE albums SET primary_artist_id=? WHERE id=?',[artistIds[0]||null,id]);
    }
    await connection.commit();
    return findAlbum(id,false);
  } catch(e){await connection.rollback();throw e;} finally{connection.release();}
}
async function updateAlbumAsset(id, values) {
  await pool.execute(
    'UPDATE albums SET cover_url=?,cover_object_key=?,cover_mime_type=?,cover_size_bytes=? WHERE id=?',
    [values.url, values.objectKey, values.mimeType, values.size, id]
  );
  return findAlbum(id,false);
}
async function clearAlbumAsset(id) {
  await pool.execute('UPDATE albums SET cover_url=NULL,cover_object_key=NULL,cover_mime_type=NULL,cover_size_bytes=NULL WHERE id=?',[id]);
  return findAlbum(id,false);
}
async function deleteAlbum(id){const [r]=await pool.execute('DELETE FROM albums WHERE id=?',[id]);return r.affectedRows;}
async function allArtists(){const [rows]=await pool.execute('SELECT id FROM artists ORDER BY id');return rows;}
async function allAlbums(){const [rows]=await pool.execute('SELECT id FROM albums ORDER BY id');return rows;}
async function mediaArtistIds(mediaId){const [rows]=await pool.execute('SELECT DISTINCT artist_id id FROM media_artists WHERE media_item_id=?',[mediaId]);return rows.map((r)=>Number(r.id));}

async function replaceMediaArtists(mediaId, artists) {
  const connection=await pool.getConnection();
  try{await connection.beginTransaction();await assertIds(connection,'media_items',[mediaId]);await assertIds(connection,'artists',artists.map((a)=>a.artistId));
    await connection.execute('DELETE FROM media_artists WHERE media_item_id=?',[mediaId]);
    for(const a of artists) await connection.execute('INSERT INTO media_artists (media_item_id,artist_id,credit_role,display_order) VALUES (?,?,?,?)',[mediaId,a.artistId,a.role,a.position]);
    await connection.commit();
  }catch(e){await connection.rollback();throw e;}finally{connection.release();}
}

async function addTrack(albumId, track) {
  await pool.execute('INSERT INTO album_tracks (album_id,media_item_id,disc_number,track_number) VALUES (?,?,?,?)',[albumId,track.mediaId,track.discNumber,track.trackNumber]);
}
async function removeTrack(albumId,mediaId){const [r]=await pool.execute('DELETE FROM album_tracks WHERE album_id=? AND media_item_id=?',[albumId,mediaId]);return r.affectedRows;}
async function reorderTracks(albumId, tracks) {
  const connection=await pool.getConnection();
  try{await connection.beginTransaction();
    const [current]=await connection.execute('SELECT media_item_id FROM album_tracks WHERE album_id=? FOR UPDATE',[albumId]);
    const currentIds=current.map((r)=>Number(r.media_item_id)).sort((a,b)=>a-b);
    const ids=tracks.map((t)=>t.mediaId);
    if(ids.length!==new Set(ids).size||ids.slice().sort((a,b)=>a-b).join(',')!==currentIds.join(',')){const e=new Error('tracks must contain exactly all current album media IDs');e.statusCode=400;e.code='INVALID_TRACK_ORDER';throw e;}
    const positions=new Set(tracks.map((t)=>`${t.discNumber}:${t.trackNumber}`));
    if(positions.size!==tracks.length){const e=new Error('Track positions must be unique');e.statusCode=400;e.code='INVALID_TRACK_ORDER';throw e;}
    await connection.execute('UPDATE album_tracks SET track_number=track_number+10000 WHERE album_id=?',[albumId]);
    for(const t of tracks) await connection.execute('UPDATE album_tracks SET disc_number=?,track_number=? WHERE album_id=? AND media_item_id=?',[t.discNumber,t.trackNumber,albumId,t.mediaId]);
    await connection.commit();
  }catch(e){await connection.rollback();throw e;}finally{connection.release();}
}

async function popularArtists(metric, limit) {
  const score = { popular:'popularity_score','24h':'trending_score_24h','7d':'trending_score_7d','30d':'trending_score_30d' }[metric];
  const [rows]=await pool.execute(
    `SELECT a.id,a.name,a.slug,a.biography AS bio,a.image_url AS avatarUrl,a.cover_url AS coverUrl,a.status,
       SUM(pm.${score}) score, COUNT(DISTINCT links.media_item_id) mediaCount,
       MAX(pm.calculated_at) calculatedAt
     FROM artists a
     JOIN (SELECT DISTINCT artist_id,media_item_id FROM media_artists
           WHERE credit_role IN ('PRIMARY','FEATURED')) links ON links.artist_id=a.id
     JOIN media_items m ON m.id=links.media_item_id AND m.status='ACTIVE' AND m.visibility='PUBLIC'
     JOIN media_popularity_metrics pm ON pm.media_item_id=m.id
     WHERE a.status='ACTIVE' AND pm.${score}>0
     GROUP BY a.id ORDER BY score DESC,a.name ASC,a.id ASC LIMIT ${limit}`
  ); return rows;
}
async function popularAlbums(metric, limit) {
  const score = { popular:'popularity_score','24h':'trending_score_24h','7d':'trending_score_7d','30d':'trending_score_30d' }[metric];
  const [rows]=await pool.execute(
    `SELECT al.id,al.title,al.slug,al.description,al.cover_url AS coverUrl,
       al.release_date AS releaseDate,al.album_type AS albumType,al.status,
       stats.score,stats.trackCount,stats.totalDuration,stats.calculatedAt,
       (SELECT COUNT(*) FROM album_favorites af WHERE af.album_id=al.id) favoriteCount,
       GROUP_CONCAT(DISTINCT a.id ORDER BY aa.position) artistIds,
       GROUP_CONCAT(DISTINCT a.name ORDER BY aa.position SEPARATOR '||') artistNames
     FROM albums al
     JOIN (
       SELECT at.album_id,SUM(pm.${score}) score,COUNT(*) trackCount,
         SUM(COALESCE(m.duration_seconds,0)) totalDuration,MAX(pm.calculated_at) calculatedAt
       FROM album_tracks at
       JOIN media_items m ON m.id=at.media_item_id AND m.status='ACTIVE' AND m.visibility='PUBLIC'
       JOIN media_popularity_metrics pm ON pm.media_item_id=m.id AND pm.${score}>0
       GROUP BY at.album_id
     ) stats ON stats.album_id=al.id
     LEFT JOIN album_artists aa ON aa.album_id=al.id LEFT JOIN artists a ON a.id=aa.artist_id
     WHERE al.status='ACTIVE'
     GROUP BY al.id,stats.score,stats.trackCount,stats.totalDuration,stats.calculatedAt
     ORDER BY stats.score DESC,al.release_date DESC,al.id ASC LIMIT ${limit}`
  );
  for(const row of rows){const ids=String(row.artistIds||'').split(',').filter(Boolean);const names=String(row.artistNames||'').split('||').filter(Boolean);row.artists=ids.map((artistId,index)=>({id:Number(artistId),name:names[index]||null}));delete row.artistIds;delete row.artistNames;}
  return rows;
}

module.exports={uniqueSlug,listArtists,findArtist,findArtistAsset,artistMedia,listAlbums,findAlbum,findAlbumAsset,albumTracks,createArtist,updateArtist,updateArtistAsset,clearArtistAsset,artistReferenceCount,deleteArtist,createAlbum,updateAlbum,updateAlbumAsset,clearAlbumAsset,deleteAlbum,allArtists,allAlbums,mediaArtistIds,replaceMediaArtists,addTrack,removeTrack,reorderTracks,popularArtists,popularAlbums};
