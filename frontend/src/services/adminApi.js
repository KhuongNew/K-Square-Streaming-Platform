import apiClient from './apiClient';

const dataOf = (response) => response.data.data;

export function slugify(value, fallback = 'item') {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || `${fallback}-${Date.now()}`;
}

export function unwrapItems(data) {
  return data?.items || data?.artists || data?.albums || data?.media || data || [];
}

export async function listAdminMedia(params = {}) {
  const response = await apiClient.get('/api/admin/media', { params });
  return dataOf(response);
}

export async function getAdminMedia(id) {
  const response = await apiClient.get(`/api/admin/media/${id}`);
  return dataOf(response).mediaItem;
}

export async function createAdminMedia(payload) {
  const response = await apiClient.post('/api/admin/media', payload);
  return dataOf(response).mediaItem;
}

export async function updateAdminMedia(id, payload) {
  const response = await apiClient.put(`/api/admin/media/${id}`, payload);
  return dataOf(response).mediaItem;
}

export async function updateAdminMediaStatus(id, status) {
  const response = await apiClient.patch(`/api/admin/media/${id}/status`, { status });
  return dataOf(response).mediaItem;
}

export async function updateAdminMediaVisibility(id, visibility) {
  const response = await apiClient.patch(`/api/admin/media/${id}/visibility`, { visibility });
  return dataOf(response).mediaItem;
}

export async function deleteAdminMedia(id) {
  const response = await apiClient.delete(`/api/admin/media/${id}`);
  return dataOf(response);
}

export async function listAdminArtists(params = {}) {
  const response = await apiClient.get('/api/admin/artists', { params });
  return dataOf(response);
}

export async function getAdminArtist(id) {
  const response = await apiClient.get(`/api/admin/artists/${id}`);
  return dataOf(response).artist || dataOf(response);
}

export async function createAdminArtist(payload) {
  const response = await apiClient.post('/api/media/admin/artists', payload);
  return dataOf(response).artist || dataOf(response);
}

export async function updateAdminArtist(id, payload) {
  const response = await apiClient.patch(`/api/media/admin/artists/${id}`, payload);
  return dataOf(response).artist || dataOf(response);
}

export async function deleteAdminArtist(id) {
  const response = await apiClient.delete(`/api/media/admin/artists/${id}`);
  return dataOf(response);
}

export async function uploadArtistAsset(id, assetType, file) {
  const formData = new FormData();
  formData.append('file', file);
  const response = await apiClient.post(`/api/media/admin/artists/${id}/${assetType}`, formData);
  return dataOf(response);
}

export async function listAdminAlbums(params = {}) {
  const response = await apiClient.get('/api/admin/albums', { params });
  return dataOf(response);
}

export async function getAdminAlbum(id) {
  const response = await apiClient.get(`/api/admin/albums/${id}`);
  return dataOf(response).album || dataOf(response);
}

export async function createAdminAlbum(payload) {
  const response = await apiClient.post('/api/media/admin/albums', payload);
  return dataOf(response).album || dataOf(response);
}

export async function updateAdminAlbum(id, payload) {
  const response = await apiClient.patch(`/api/media/admin/albums/${id}`, payload);
  return dataOf(response).album || dataOf(response);
}

export async function deleteAdminAlbum(id) {
  const response = await apiClient.delete(`/api/media/admin/albums/${id}`);
  return dataOf(response);
}

export async function uploadAlbumCover(id, file) {
  const formData = new FormData();
  formData.append('file', file);
  const response = await apiClient.post(`/api/media/admin/albums/${id}/cover`, formData);
  return dataOf(response);
}

export async function addAlbumTrack(albumId, payload) {
  const response = await apiClient.post(`/api/media/admin/albums/${albumId}/tracks`, payload);
  return dataOf(response);
}

export async function removeAlbumTrack(albumId, mediaId) {
  const response = await apiClient.delete(`/api/media/admin/albums/${albumId}/tracks/${mediaId}`);
  return dataOf(response);
}

export async function listAlbumTracks(albumId) {
  const response = await apiClient.get(`/api/media/admin/albums/${albumId}/tracks`);
  const data = dataOf(response);
  return data.tracks || data.items || data;
}

export async function reorderAlbumTracks(albumId, tracks) {
  const response = await apiClient.patch(`/api/media/admin/albums/${albumId}/tracks/reorder`, { tracks });
  return dataOf(response);
}

export async function listLyricsVersions(mediaId, params = {}) {
  const response = await apiClient.get(`/api/media/admin/${mediaId}/lyrics/versions`, { params });
  return dataOf(response).versions;
}

export async function getLyricsVersion(mediaId, versionId) {
  const response = await apiClient.get(`/api/media/admin/${mediaId}/lyrics/versions/${versionId}`);
  return dataOf(response).version;
}

export async function createManualLyricsDraft(mediaId, payload) {
  const response = await apiClient.post(`/api/media/admin/${mediaId}/lyrics/versions`, payload);
  return dataOf(response).version;
}

export async function saveLyricsDraft(mediaId, versionId, payload) {
  const response = await apiClient.put(`/api/media/admin/${mediaId}/lyrics/versions/${versionId}`, payload);
  return dataOf(response).version;
}

export async function transitionLyricsVersion(mediaId, versionId, action) {
  const response = await apiClient.post(`/api/media/admin/${mediaId}/lyrics/versions/${versionId}/${action}`);
  return dataOf(response).version;
}

export async function cloneLyricsDraft(mediaId, versionId) {
  const response = await apiClient.post(`/api/media/admin/${mediaId}/lyrics/versions/${versionId}/clone-draft`);
  return dataOf(response).version;
}

export async function getAiRemoteSession() {
  const response = await apiClient.get('/api/media/admin/ai/remote-session');
  return dataOf(response).remoteSession;
}

export async function updateAiRemoteSession(payload) {
  const response = await apiClient.put('/api/media/admin/ai/remote-session', payload);
  return dataOf(response).remoteSession;
}

export async function testAiRemoteSession(payload = {}) {
  const response = await apiClient.post('/api/media/admin/ai/remote-session/test', payload);
  return dataOf(response);
}

export async function clearAiRemoteSession() {
  const response = await apiClient.delete('/api/media/admin/ai/remote-session');
  return dataOf(response).remoteSession;
}
