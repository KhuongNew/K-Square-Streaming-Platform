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

export async function listAdminMedia(params = {}, config = {}) {
  const response = await apiClient.get('/api/admin/media', { params, ...config });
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

export async function listAdminArtists(params = {}, config = {}) {
  const response = await apiClient.get('/api/admin/artists', { params, ...config });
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

export async function listAdminAlbums(params = {}, config = {}) {
  const response = await apiClient.get('/api/admin/albums', { params, ...config });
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

/* ═══════════════════════════════════════════════════════════════════
   SMART MOOD — Quản trị mô hình AI (.sav LONGBLOB), thống kê 4 phân khúc,
   Bảo trì & Phân tích lại tâm trạng.
   Tất cả đi qua api-gateway (:4000) với guard requireAdmin.
   ═══════════════════════════════════════════════════════════════════ */

/**
 * GET /api/admin/ai-models
 * -> { models: [ { id, version, file_name, algorithm_name, sklearn_version,
 *                  accuracy, f1_macro, feature_schema, confusion_matrix,
 *                  model_sha256, file_size_bytes, is_active, notes,
 *                  created_at, activated_at } ],
 *      runtime: { reachable, loaded, version, algorithm, loaded_at, sha256 } }
 * `runtime` là trạng thái model đang nằm trong RAM của ai-media-service.
 */
export async function listAiModels() {
  const response = await apiClient.get('/api/admin/ai-models');
  const data = dataOf(response);
  return {
    models: Array.isArray(data?.models) ? data.models : [],
    runtime: data?.runtime || { reachable: false, loaded: false }
  };
}

/**
 * POST /api/admin/ai-models/upload  (multipart/form-data, tối đa 25 MB)
 * Lưu .sav dạng LONGBLOB + SHA-256 với is_active = 0 (KHÔNG tự ghi đè model đang chạy).
 *
 * @param {object} fields  { file, version, algorithmName, accuracy, f1Macro,
 *                           featureSchemaJson, confusionMatrixJson, sklearnVersion, notes }
 * @param {(percent:number)=>void} [onProgress] callback tiến độ upload 0..100
 */
export async function uploadAiModel(fields, onProgress) {
  const formData = new FormData();
  // Các trường text phải được append TRƯỚC file để multer/busboy đọc đủ field.
  formData.append('version', String(fields.version || '').trim());
  formData.append('algorithm_name', String(fields.algorithmName || '').trim());
  formData.append('accuracy', String(fields.accuracy));
  if (fields.f1Macro !== undefined && fields.f1Macro !== null && fields.f1Macro !== '') {
    formData.append('f1_macro', String(fields.f1Macro));
  }
  if (fields.sklearnVersion) formData.append('sklearn_version', String(fields.sklearnVersion).trim());
  formData.append('feature_schema_json', fields.featureSchemaJson);
  if (fields.confusionMatrixJson) {
    formData.append('confusion_matrix_json', fields.confusionMatrixJson);
  }
  if (fields.notes) formData.append('notes', String(fields.notes).trim());
  formData.append('model_file', fields.file);

  const response = await apiClient.post('/api/admin/ai-models/upload', formData, {
    timeout: 120000,
    onUploadProgress: (event) => {
      if (typeof onProgress === 'function' && event.total) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    }
  });
  return dataOf(response).model;
}

/**
 * POST /api/admin/ai-models/:id/activate
 * Kích hoạt nóng / Rollback: đẩy binary sang ai-media-service nạp vào RAM thành công
 * rồi mới chuyển is_active = 1 (transaction). Không cần restart container.
 * -> { model, runtime }
 */
export async function activateAiModel(id) {
  const response = await apiClient.post(`/api/admin/ai-models/${id}/activate`, {}, { timeout: 60000 });
  return dataOf(response);
}

/**
 * GET /api/admin/ai-models/segment-stats
 * -> { segments: [ { mood_label, media_count, likes, dislikes,
 *                    total_clean_feedback, like_rate, poison_suspect_count } x4 ],
 *      uncategorized_audio_count }
 * Công cụ đo lường từ xa — LIKE/DISLIKE tách riêng 4 phân khúc (đã loại cờ poison).
 */
export async function getAiSegmentStats() {
  const response = await apiClient.get('/api/admin/ai-models/segment-stats');
  const data = dataOf(response);
  return {
    segments: Array.isArray(data?.segments) ? data.segments : [],
    uncategorized_audio_count: Number(data?.uncategorized_audio_count || 0)
  };
}

/**
 * GET /api/admin/ai-models/feedback-export?format=csv|json
 * Chỉ gồm bản ghi is_poison_suspect = 0 — dữ liệu sạch cho Người 1 retrain .sav v2.
 * Trả về { blob, filename } để UI tự kích hoạt tải xuống.
 */
export async function downloadAiFeedbackExport(format = 'csv') {
  const normalized = format === 'json' ? 'json' : 'csv';
  const response = await apiClient.get('/api/admin/ai-models/feedback-export', {
    params: { format: normalized },
    responseType: 'blob'
  });
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; // ngày theo múi giờ máy Admin
  // BOM UTF-8 để Excel hiển thị đúng tiếng Việt trong file CSV.
  const parts = normalized === 'csv' ? ['\uFEFF', response.data] : [response.data];
  const mime = normalized === 'csv' ? 'text/csv;charset=utf-8' : 'application/json';
  return {
    blob: new Blob(parts, { type: mime }),
    filename: `ksquare-clean-feedback-${stamp}.${normalized}`
  };
}

/**
 * POST /api/admin/ai-models/maintenance
 * Bảo trì (Maintenance): dọn file tạm + xoay log AI + ANALYZE/OPTIMIZE bảng media_core_db.
 * KHÁC với Sửa lỗi (vá mã nguồn) và Cập nhật tri thức (nạp .sav v2).
 * -> { executed_at, media_core_temp_files_removed, analyzed_tables, ai_service_cleanup }
 */
export async function runAiMaintenance() {
  const response = await apiClient.post('/api/admin/ai-models/maintenance', {}, { timeout: 120000 });
  return dataOf(response);
}

/**
 * POST /api/admin/media/:id/analyze-mood
 * Phân tích lại tâm trạng của file AUDIO chính (dùng sau khi kích hoạt .sav v2
 * hoặc cho bài cũ chưa có nhãn). Dùng ở AdminMediaForm (nút "Phân tích lại").
 * -> { status, media_id, media_file_id, mood_label, mood_confidence, mood_model_version }
 */
export async function analyzeAdminMediaMood(id) {
  const response = await apiClient.post(`/api/admin/media/${id}/analyze-mood`, {}, { timeout: 120000 });
  return dataOf(response);
}
