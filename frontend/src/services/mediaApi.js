import apiClient from './apiClient';

export async function listMedia(filters = {}) {
  const response = await apiClient.get('/api/media', {
    params: {
      q: filters.q || undefined,
      type: filters.type || undefined,
      limit: filters.limit || 20,
      offset: filters.offset || 0
    }
  });
  return response.data.data;
}

export async function getMedia(id) {
  const response = await apiClient.get(`/api/media/${id}`);
  return response.data.data.mediaItem;
}

export async function getMediaAiJobs(id) {
  const response = await apiClient.get(`/api/media/${id}/ai-jobs`);
  return response.data.data.jobs;
}

export async function getMediaLyrics(id) {
  const response = await apiClient.get(`/api/media/${id}/lyrics`);
  return response.data.data.lyrics;
}

export async function getMediaSubtitles(id) {
  const response = await apiClient.get(`/api/media/${id}/subtitles`);
  return response.data.data.subtitles;
}

export async function generateLyrics(id, payload) {
  const response = await apiClient.post(`/api/media/${id}/lyrics/generate`, payload);
  return response.data.data;
}

export async function syncAiJob(id, jobId) {
  const response = await apiClient.get(`/api/media/${id}/ai-jobs/${jobId}/sync`);
  return response.data.data;
}

export async function downloadAiJobOutput(mediaId, jobId, format) {
  const response = await apiClient.get(
    `/api/media/${mediaId}/ai-jobs/${jobId}/outputs/${format}`,
    { responseType: 'blob' }
  );
  return {
    blob: response.data,
    filename: `media-${mediaId}-job-${jobId}.${format}`
  };
}
