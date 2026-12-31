import apiClient from './apiClient';

const dataOf = (response) => response.data.data;

export async function getFavoriteIds() {
  const response = await apiClient.get('/api/media/favorites/ids');
  return dataOf(response).mediaIds || [];
}

export async function favoriteMedia(mediaId) {
  const response = await apiClient.post(`/api/media/${mediaId}/favorite`);
  return dataOf(response);
}

export async function unfavoriteMedia(mediaId) {
  const response = await apiClient.delete(`/api/media/${mediaId}/favorite`);
  return dataOf(response);
}

export async function getFavoriteAlbumIds() {
  const response = await apiClient.get('/api/media/albums/favorites/ids');
  return dataOf(response).albumIds || [];
}

export async function favoriteAlbum(albumId) {
  const response = await apiClient.post(`/api/media/albums/${albumId}/favorite`);
  return dataOf(response);
}

export async function unfavoriteAlbum(albumId) {
  const response = await apiClient.delete(`/api/media/albums/${albumId}/favorite`);
  return dataOf(response);
}

export async function getFollowedArtistIds() {
  const response = await apiClient.get('/api/media/artists/follows/ids');
  return dataOf(response).artistIds || [];
}

export async function listFollowedArtists(params = {}) {
  const response = await apiClient.get('/api/media/artists/following', {
    params: {
      limit: params.limit || 24,
      offset: params.offset || 0,
      page: params.page || undefined
    }
  });
  return dataOf(response);
}

export async function followArtist(artistId) {
  const response = await apiClient.post(`/api/media/artists/${artistId}/follow`);
  return dataOf(response);
}

export async function unfollowArtist(artistId) {
  const response = await apiClient.delete(`/api/media/artists/${artistId}/follow`);
  return dataOf(response);
}

export async function getSavedPlaylistIds() {
  const response = await apiClient.get('/api/media/playlists/saved/ids');
  return dataOf(response).playlistIds || [];
}

export async function listSavedPlaylists(params = {}) {
  const response = await apiClient.get('/api/media/playlists/saved', {
    params: {
      limit: params.limit || 20,
      offset: params.offset || 0,
      page: params.page || undefined
    }
  });
  return dataOf(response);
}

export async function savePublicPlaylist(playlistId) {
  const response = await apiClient.post(`/api/media/playlists/${playlistId}/save`);
  return dataOf(response);
}

export async function unsavePublicPlaylist(playlistId) {
  const response = await apiClient.delete(`/api/media/playlists/${playlistId}/save`);
  return dataOf(response);
}

export async function listMyPlaylists(params = {}) {
  const response = await apiClient.get('/api/media/playlists/me', {
    params: {
      limit: params.limit || 20,
      offset: params.offset || 0,
      page: params.page || undefined
    }
  });
  return dataOf(response);
}

export async function listFavorites(params = {}) {
  const response = await apiClient.get('/api/media/favorites', {
    params: {
      limit: params.limit || 20,
      offset: params.offset || 0,
      page: params.page || undefined
    }
  });
  return dataOf(response);
}

export async function listRecentlyPlayed(limit = 20) {
  const response = await apiClient.get('/api/media/history/recent', { params: { limit } });
  return dataOf(response);
}

export async function recordPlayHistory(mediaId) {
  const response = await apiClient.post('/api/media/history/recent', { mediaId });
  return dataOf(response);
}

export async function getPlaylist(playlistId) {
  const response = await apiClient.get(`/api/media/playlists/${playlistId}`);
  return dataOf(response);
}

export async function createPlaylist(payload) {
  const response = await apiClient.post('/api/media/playlists', payload);
  return dataOf(response).playlist || dataOf(response);
}

export async function updatePlaylist(playlistId, payload) {
  const response = await apiClient.patch(`/api/media/playlists/${playlistId}`, payload);
  return dataOf(response).playlist || dataOf(response);
}

export async function deletePlaylist(playlistId) {
  const response = await apiClient.delete(`/api/media/playlists/${playlistId}`);
  return dataOf(response);
}

export async function addPlaylistItem(playlistId, mediaId) {
  const response = await apiClient.post(`/api/media/playlists/${playlistId}/items`, { mediaId });
  return dataOf(response);
}

export async function removePlaylistItem(playlistId, mediaId) {
  const response = await apiClient.delete(`/api/media/playlists/${playlistId}/items/${mediaId}`);
  return dataOf(response);
}

export async function addMediaToDefaultPlaylist(mediaId) {
  const result = await listMyPlaylists({ limit: 1 });
  let playlist = (result.items || result.playlists || [])[0];

  if (!playlist) {
    playlist = await createPlaylist({
      name: 'My Playlist',
      description: 'Created from KSQUARE web player',
      visibility: 'PRIVATE'
    });
  }

  return addPlaylistItem(playlist.id, mediaId);
}
