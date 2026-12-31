const mediaRepository = require('../repositories/media.repository');
const repository = require('../repositories/userLibrary.repository');
const validator = require('../validators/userLibrary.validator');

const MAX_PLAYLISTS_PER_USER = 100;
const MAX_ITEMS_PER_PLAYLIST = 500;

function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function trustedUser(headers, required = true) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const id = Number(headers['x-user-id']);
  const trusted = headers['x-gateway-auth'] === 'true'
    && headers['x-auth-context-secret'] === expected
    && Number.isSafeInteger(id)
    && id > 0;
  if (!trusted) {
    if (!required) return null;
    throw httpError(401, 'Authentication required', 'UNAUTHORIZED');
  }
  return { id };
}

function mediaDto(row) {
  return {
    id: Number(row.id),
    title: row.title,
    slug: row.slug,
    description: row.description,
    media_type: row.media_type,
    album_id: row.album_id === null ? null : Number(row.album_id),
    cover_url: row.cover_url,
    duration_seconds: row.duration_seconds,
    release_date: row.release_date,
    visibility: row.visibility,
    status: row.status,
    access_tier: row.access_tier,
    artist_ids: row.artist_ids || null,
    artist_names: row.artist_names || null,
    genre_names: row.genre_names || null,
    play_count: Number(row.play_count || 0),
    last_played_at: row.last_played_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function pagination(filters, total) {
  return {
    page: filters.page,
    limit: filters.limit,
    total,
    totalPages: Math.ceil(total / filters.limit),
    hasMore: filters.offset + filters.limit < total
  };
}

function playlistSummary(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    itemCount: Number(row.item_count || 0),
    coverUrl: row.cover_url || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function eligibleMedia(mediaId) {
  const item = await mediaRepository.findPublicById(mediaId);
  if (!item) {
    throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }
  return item;
}

async function favorite(mediaIdValue, headers) {
  const user = trustedUser(headers);
  const mediaId = validator.positiveId(mediaIdValue, 'mediaId');
  await eligibleMedia(mediaId);
  await repository.addFavorite(user.id, mediaId);
  const favoriteCount = await repository.countMediaFavorites(mediaId);
  return { mediaId, isFavorite: true, favoriteCount };
}

async function unfavorite(mediaIdValue, headers) {
  const user = trustedUser(headers);
  const mediaId = validator.positiveId(mediaIdValue, 'mediaId');
  await repository.removeFavorite(user.id, mediaId);
  const favoriteCount = await repository.countMediaFavorites(mediaId);
  return { mediaId, isFavorite: false, favoriteCount };
}

async function favoriteAlbum(albumIdValue, headers) {
  const user = trustedUser(headers);
  const albumId = validator.positiveId(albumIdValue, 'albumId');
  await repository.addAlbumFavorite(user.id, albumId);
  const favoriteCount = await repository.countAlbumFavorites(albumId);
  return { albumId, isFavorite: true, favoriteCount };
}

async function unfavoriteAlbum(albumIdValue, headers) {
  const user = trustedUser(headers);
  const albumId = validator.positiveId(albumIdValue, 'albumId');
  await repository.removeAlbumFavorite(user.id, albumId);
  const favoriteCount = await repository.countAlbumFavorites(albumId);
  return { albumId, isFavorite: false, favoriteCount };
}

async function favoriteAlbumIds(headers) {
  const user = trustedUser(headers);
  const albumIds = await repository.favoriteAlbumIds(user.id);
  return { albumIds };
}

async function followArtist(artistIdValue, headers) {
  const user = trustedUser(headers);
  const artistId = validator.positiveId(artistIdValue, 'artistId');
  await repository.addArtistFollow(user.id, artistId);
  const followerCount = await repository.countArtistFollowers(artistId);
  return { artistId, isFollowing: true, followerCount };
}

async function unfollowArtist(artistIdValue, headers) {
  const user = trustedUser(headers);
  const artistId = validator.positiveId(artistIdValue, 'artistId');
  await repository.removeArtistFollow(user.id, artistId);
  const followerCount = await repository.countArtistFollowers(artistId);
  return { artistId, isFollowing: false, followerCount };
}

async function followedArtistIds(headers) {
  const user = trustedUser(headers);
  const artistIds = await repository.followedArtistIds(user.id);
  return { artistIds };
}

async function listFollowedArtists(query, headers) {
  const user = trustedUser(headers);
  const filters = validator.pagination(query);
  const result = await repository.listFollowedArtists(user.id, filters);
  return {
    items: result.items.map((row) => ({
      ...row,
      followerCount: Number(row.followerCount || 0),
      mediaCount: Number(row.mediaCount || 0),
      albumCount: Number(row.albumCount || 0),
      isFollowing: true
    })),
    pagination: pagination(filters, result.total)
  };
}

async function savePlaylist(playlistIdValue, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const playlist = await repository.findPlaylistById(playlistId);
  if (!playlist || (Number(playlist.user_id) !== user.id && playlist.visibility !== 'PUBLIC')) {
    throw httpError(404, 'Playlist not found', 'PLAYLIST_NOT_FOUND');
  }
  await repository.savePlaylist(user.id, playlistId);
  return { playlistId, isSaved: true };
}

async function unsavePlaylist(playlistIdValue, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  await repository.unsavePlaylist(user.id, playlistId);
  return { playlistId, isSaved: false };
}

async function savedPlaylistIds(headers) {
  const user = trustedUser(headers);
  return { playlistIds: await repository.savedPlaylistIds(user.id) };
}

async function listSavedPlaylists(query, headers) {
  const user = trustedUser(headers);
  const filters = validator.pagination(query);
  const result = await repository.listSavedPlaylists(user.id, filters);
  return {
    items: result.items.map((row) => ({ ...playlistSummary(row), isSaved: true })),
    pagination: pagination(filters, result.total)
  };
}

async function listRecentlyPlayed(query, headers) {
  const user = trustedUser(headers);
  const limit = Math.min(Math.max(Number(query?.limit) || 20, 1), 100);
  const result = await repository.listRecentlyPlayed(user.id, limit);
  return {
    items: result.items.map((row) => ({
      ...mediaDto(row),
      playedAt: row.played_at || row.last_played_at
    })),
    total: result.total
  };
}

async function recordPlayHistory(body, headers) {
  const user = trustedUser(headers);
  const mediaId = validator.positiveId(body?.mediaId, 'mediaId');
  const item = await eligibleMedia(mediaId);
  await repository.recordPlayHistory(user.id, mediaId, item.duration_seconds || null);
  return { mediaId, recorded: true };
}

async function listFavorites(query, headers) {
  const user = trustedUser(headers);
  const filters = validator.favoriteQuery(query);
  const result = await repository.listFavorites(user.id, filters);
  return {
    items: result.items.map(mediaDto),
    pagination: pagination(filters, result.total)
  };
}

async function favoriteIds(headers) {
  const user = trustedUser(headers);
  return { mediaIds: await repository.favoriteIds(user.id) };
}

async function createPlaylist(payload, headers) {
  const user = trustedUser(headers);
  const values = validator.createPlaylist(payload);
  return repository.withTransaction(async (connection) => {
    const count = await repository.countPlaylists(user.id, connection);
    if (count >= MAX_PLAYLISTS_PER_USER) {
      throw httpError(409, 'Playlist limit reached', 'PLAYLIST_LIMIT_REACHED');
    }
    return playlistSummary(await repository.createPlaylist(user.id, values, connection));
  });
}

async function listMyPlaylists(query, headers) {
  const user = trustedUser(headers);
  const filters = validator.pagination(query);
  const result = await repository.listPlaylists(user.id, filters);
  return {
    items: result.items.map(playlistSummary),
    pagination: pagination(filters, result.total)
  };
}

async function getPlaylist(playlistIdValue, headers) {
  const user = trustedUser(headers, false);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const playlist = await repository.findPlaylistById(playlistId);
  const owner = playlist && user && Number(playlist.user_id) === user.id;
  if (!playlist || (!owner && playlist.visibility !== 'PUBLIC')) {
    throw httpError(404, 'Playlist not found', 'PLAYLIST_NOT_FOUND');
  }
  const rows = await repository.playlistItems(playlistId);
  const isSaved = user && !owner ? await repository.isPlaylistSaved(user.id, playlistId) : false;
  return {
    ...playlistSummary({
      ...playlist,
      item_count: rows.length,
      cover_url: rows[0]?.cover_url || null
    }),
    isOwner: Boolean(owner),
    isSaved: Boolean(isSaved),
    items: rows.map((row) => ({
      position: Number(row.position),
      addedAt: row.added_at,
      mediaItem: mediaDto(row)
    }))
  };
}

async function requireOwnedPlaylist(playlistId, userId, connection, forUpdate = false) {
  const playlist = await repository.findPlaylistById(playlistId, connection, forUpdate);
  if (!playlist) {
    throw httpError(404, 'Playlist not found', 'PLAYLIST_NOT_FOUND');
  }
  if (Number(playlist.user_id) !== userId) {
    if (playlist.visibility === 'PRIVATE') {
      throw httpError(404, 'Playlist not found', 'PLAYLIST_NOT_FOUND');
    }
    throw httpError(403, 'You cannot modify this playlist', 'FORBIDDEN');
  }
  return playlist;
}

async function updatePlaylist(playlistIdValue, payload, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const values = validator.updatePlaylist(payload);
  await requireOwnedPlaylist(playlistId, user.id);
  return playlistSummary(await repository.updatePlaylist(playlistId, values));
}

async function deletePlaylist(playlistIdValue, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  await requireOwnedPlaylist(playlistId, user.id);
  await repository.deletePlaylist(playlistId);
  return { playlistId, deleted: true };
}

async function addPlaylistItem(playlistIdValue, payload, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const { mediaId } = validator.addItem(payload);
  await eligibleMedia(mediaId);

  return repository.withTransaction(async (connection) => {
    await requireOwnedPlaylist(playlistId, user.id, connection, true);
    const items = await repository.playlistItems(playlistId, connection, true);
    if (items.some((item) => Number(item.media_item_id) === mediaId)) {
      throw httpError(409, 'Media is already in this playlist', 'PLAYLIST_ITEM_EXISTS');
    }
    if (items.length >= MAX_ITEMS_PER_PLAYLIST) {
      throw httpError(409, 'Playlist item limit reached', 'PLAYLIST_ITEM_LIMIT_REACHED');
    }
    const position = await repository.addPlaylistItem(playlistId, mediaId, connection);
    return { playlistId, mediaId, position };
  });
}

async function removePlaylistItem(playlistIdValue, mediaIdValue, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const mediaId = validator.positiveId(mediaIdValue, 'mediaId');
  return repository.withTransaction(async (connection) => {
    await requireOwnedPlaylist(playlistId, user.id, connection, true);
    await repository.removePlaylistItem(playlistId, mediaId, connection);
    return { playlistId, mediaId, removed: true };
  });
}

async function reorderPlaylist(playlistIdValue, payload, headers) {
  const user = trustedUser(headers);
  const playlistId = validator.positiveId(playlistIdValue, 'playlistId');
  const { mediaIds } = validator.reorder(payload);
  return repository.withTransaction(async (connection) => {
    await requireOwnedPlaylist(playlistId, user.id, connection, true);
    const items = await repository.playlistItems(playlistId, connection, true);
    const existingIds = items.map((item) => Number(item.media_item_id)).sort((a, b) => a - b);
    const requestedIds = [...mediaIds].sort((a, b) => a - b);
    if (
      existingIds.length !== requestedIds.length
      || existingIds.some((id, index) => id !== requestedIds[index])
    ) {
      throw httpError(
        400,
        'mediaIds must contain exactly all current playlist media IDs',
        'PLAYLIST_REORDER_MISMATCH'
      );
    }
    await repository.reorderPlaylistItems(playlistId, mediaIds, connection);
    return { playlistId, mediaIds };
  });
}

module.exports = {
  favorite,
  unfavorite,
  favoriteAlbum,
  unfavoriteAlbum,
  favoriteAlbumIds,
  followArtist,
  unfollowArtist,
  followedArtistIds,
  listFollowedArtists,
  savePlaylist,
  unsavePlaylist,
  savedPlaylistIds,
  listSavedPlaylists,
  listFavorites,
  listRecentlyPlayed,
  recordPlayHistory,
  favoriteIds,
  createPlaylist,
  listMyPlaylists,
  getPlaylist,
  updatePlaylist,
  deletePlaylist,
  addPlaylistItem,
  removePlaylistItem,
  reorderPlaylist,
  constants: {
    MAX_PLAYLISTS_PER_USER,
    MAX_ITEMS_PER_PLAYLIST
  }
};
