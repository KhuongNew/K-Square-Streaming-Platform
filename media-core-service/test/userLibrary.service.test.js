const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const mediaRepository = require('../src/repositories/media.repository');
const repository = require('../src/repositories/userLibrary.repository');
const service = require('../src/services/userLibrary.service');

const originals = {
  media: { ...mediaRepository },
  library: { ...repository }
};

function headers(userId = 7) {
  return {
    'x-user-id': String(userId),
    'x-gateway-auth': 'true',
    'x-auth-context-secret': 'dev_gateway_internal_secret'
  };
}

function media(id, overrides = {}) {
  return {
    id,
    title: `Media ${id}`,
    slug: `media-${id}`,
    description: null,
    media_type: 'AUDIO',
    album_id: null,
    cover_url: null,
    duration_seconds: 100,
    release_date: null,
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    access_tier: 'FREE',
    play_count: 0,
    last_played_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides
  };
}

function playlist(id = 1, userId = 7, overrides = {}) {
  return {
    id,
    user_id: userId,
    name: 'Daily Music',
    description: null,
    visibility: 'PRIVATE',
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides
  };
}

test.afterEach(() => {
  Object.assign(mediaRepository, originals.media);
  Object.assign(repository, originals.library);
});

test('favorite and unfavorite are idempotent and use only trusted user identity', async () => {
  const favorites = new Set();
  mediaRepository.findPublicById = async (id) => media(id);
  repository.addFavorite = async (userId, mediaId) => {
    favorites.add(`${userId}:${mediaId}`);
  };
  repository.removeFavorite = async (userId, mediaId) => {
    favorites.delete(`${userId}:${mediaId}`);
  };
  repository.countMediaFavorites = async (mediaId) => (
    [...favorites].filter((entry) => entry.endsWith(`:${mediaId}`)).length
  );

  const fav1 = await service.favorite(12, headers(7));
  await service.favorite(12, headers(7));
  const fav2 = await service.favorite(12, headers(8));
  assert.deepEqual([...favorites].sort(), ['7:12', '8:12']);
  assert.equal(fav1.favoriteCount, 1);
  assert.equal(fav2.favoriteCount, 2);

  const unfav = await service.unfavorite(12, headers(7));
  await service.unfavorite(12, headers(7));
  assert.deepEqual([...favorites], ['8:12']);
  assert.equal(unfav.favoriteCount, 1);
});

test('favorites reject missing or non-public media', async () => {
  mediaRepository.findPublicById = async () => null;
  await assert.rejects(
    () => service.favorite(12, headers()),
    (error) => error.statusCode === 404 && error.code === 'MEDIA_NOT_FOUND'
  );
});

test('playlist owner can create, update, and delete within limits', async () => {
  repository.withTransaction = async (callback) => callback({});
  repository.countPlaylists = async () => 0;
  repository.createPlaylist = async (userId, values) => playlist(1, userId, values);
  repository.findPlaylistById = async () => playlist();
  repository.updatePlaylist = async (id, values) => playlist(id, 7, values);
  let deleted;
  repository.deletePlaylist = async (id) => {
    deleted = id;
  };

  const created = await service.createPlaylist({
    name: 'Daily Music',
    description: 'Personal',
    visibility: 'PRIVATE'
  }, headers());
  const updated = await service.updatePlaylist(1, {
    name: 'Updated',
    visibility: 'PUBLIC'
  }, headers());
  const removed = await service.deletePlaylist(1, headers());

  assert.equal(created.name, 'Daily Music');
  assert.equal(updated.visibility, 'PUBLIC');
  assert.equal(removed.deleted, true);
  assert.equal(deleted, 1);
});

test('another user cannot discover private playlists or modify public playlists', async () => {
  repository.findPlaylistById = async (id) => playlist(id, 8);
  await assert.rejects(
    () => service.getPlaylist(1, headers(7)),
    (error) => error.statusCode === 404 && error.code === 'PLAYLIST_NOT_FOUND'
  );
  await assert.rejects(
    () => service.updatePlaylist(1, { name: 'Hidden' }, headers(7)),
    (error) => error.statusCode === 404 && error.code === 'PLAYLIST_NOT_FOUND'
  );

  repository.findPlaylistById = async (id) => playlist(id, 8, { visibility: 'PUBLIC' });
  repository.playlistItems = async () => [];
  repository.isPlaylistSaved = async () => false;
  const readable = await service.getPlaylist(1, headers(7));
  assert.equal(readable.isOwner, false);
  assert.equal(readable.isSaved, false);
  await assert.rejects(
    () => service.updatePlaylist(1, { name: 'Hijacked' }, headers(7)),
    (error) => error.statusCode === 403 && error.code === 'FORBIDDEN'
  );
});

test('add item appends, rejects duplicates, and allows premium catalog media', async () => {
  const rows = [
    { media_item_id: 4, position: 1 },
    { media_item_id: 8, position: 2 }
  ];
  repository.withTransaction = async (callback) => callback({});
  repository.findPlaylistById = async () => playlist();
  repository.playlistItems = async () => rows;
  repository.addPlaylistItem = async (playlistId, mediaId) => {
    rows.push({ media_item_id: mediaId, position: rows.length + 1 });
    return rows.length;
  };
  mediaRepository.findPublicById = async (id) => media(id, { access_tier: 'PREMIUM' });

  const added = await service.addPlaylistItem(1, { mediaId: 12 }, headers());
  assert.equal(added.position, 3);
  assert.equal(rows[2].media_item_id, 12);
  await assert.rejects(
    () => service.addPlaylistItem(1, { mediaId: 12 }, headers()),
    (error) => error.statusCode === 409 && error.code === 'PLAYLIST_ITEM_EXISTS'
  );
});

test('reorder accepts the exact item set and rejects duplicate or missing IDs', async () => {
  const rows = [
    { media_item_id: 12 },
    { media_item_id: 8 },
    { media_item_id: 20 }
  ];
  let reordered;
  repository.withTransaction = async (callback) => callback({});
  repository.findPlaylistById = async () => playlist();
  repository.playlistItems = async () => rows;
  repository.reorderPlaylistItems = async (playlistId, mediaIds) => {
    reordered = mediaIds;
  };

  await service.reorderPlaylist(1, { mediaIds: [20, 12, 8] }, headers());
  assert.deepEqual(reordered, [20, 12, 8]);
  await assert.rejects(
    () => service.reorderPlaylist(1, { mediaIds: [12, 12, 8] }, headers()),
    (error) => error.statusCode === 400 && error.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => service.reorderPlaylist(1, { mediaIds: [12, 8] }, headers()),
    (error) => error.statusCode === 400 && error.code === 'PLAYLIST_REORDER_MISMATCH'
  );
});

test('migration declares cascade cleanup for playlist and media deletion', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../database/migrations/008_user_library.sql'),
    'utf8'
  );
  assert.match(migration, /fk_user_favorites_media[\s\S]*ON DELETE CASCADE/);
  const schema = fs.readFileSync(
    path.join(__dirname, '../database/schema.sql'),
    'utf8'
  );
  assert.match(schema, /fk_playlist_items_playlist[\s\S]*ON DELETE CASCADE/);
  assert.match(schema, /fk_playlist_items_media[\s\S]*ON DELETE CASCADE/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS album_favorites/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS user_artist_follows/);
});

test('repository reorder shifts sparse positions beyond the current maximum', async () => {
  const calls = [];
  const executor = {
    async execute(sql, parameters) {
      calls.push({ sql, parameters });
      if (sql.includes('MAX(position)')) {
        return [[{ max_position: 9 }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await repository.reorderPlaylistItems(3, [12, 8], executor);

  assert.deepEqual(calls[1].parameters, [12, 3]);
  assert.deepEqual(calls[2].parameters, [1, 3, 12]);
  assert.deepEqual(calls[3].parameters, [2, 3, 8]);
});
