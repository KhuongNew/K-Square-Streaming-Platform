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

export async function listMyPlaylists(params = {}) {
  const response = await apiClient.get('/api/media/playlists/me', {
    params: {
      limit: params.limit || 20,
      offset: params.offset || 0
    }
  });
  return dataOf(response);
}

export async function createPlaylist(payload) {
  const response = await apiClient.post('/api/media/playlists', payload);
  return dataOf(response).playlist || dataOf(response);
}

export async function addPlaylistItem(playlistId, mediaId) {
  const response = await apiClient.post(`/api/media/playlists/${playlistId}/items`, { mediaId });
  return dataOf(response);
}

export async function addMediaToDefaultPlaylist(mediaId) {
  const result = await listMyPlaylists({ limit: 1 });
  let playlist = (result.items || result.playlists || [])[0];

  if (!playlist) {
    playlist = await createPlaylist({
      name: 'My Playlist',
      description: 'Created from KQUARE web player',
      visibility: 'PRIVATE'
    });
  }

  return addPlaylistItem(playlist.id, mediaId);
}
