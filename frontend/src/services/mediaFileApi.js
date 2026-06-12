import apiClient from './apiClient';

export async function getMediaFiles(mediaId) {
  const response = await apiClient.get(`/api/media/${mediaId}/files`);
  return response.data.data.files;
}

export async function uploadMediaFile(mediaId, { file, fileType }) {
  const formData = new FormData();
  formData.append('fileType', fileType);
  formData.append('file', file);

  const response = await apiClient.post(`/api/media/${mediaId}/files`, formData);
  return response.data.data.file;
}

export async function deleteMediaFile(mediaId, fileId) {
  const response = await apiClient.delete(`/api/media/${mediaId}/files/${fileId}`);
  return response.data.data;
}

export function getMediaFileDownloadUrl(fileId) {
  const baseUrl = String(
    import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'
  ).replace(/\/+$/, '');
  return `${baseUrl}/api/media/files/${fileId}/download`;
}
