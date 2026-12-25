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

export async function listPopularMedia(filters = {}) {
  const response = await apiClient.get('/api/media/popular', {
    params: {
      limit: filters.limit || 10,
      mediaType: filters.mediaType || undefined,
      genre: filters.genre || undefined
    }
  });
  return response.data.data;
}

export async function listTrendingMedia(filters = {}) {
  const response = await apiClient.get('/api/media/trending', {
    params: {
      window: filters.window || '7d',
      limit: filters.limit || 10,
      mediaType: filters.mediaType || undefined,
      genre: filters.genre || undefined
    }
  });
  return response.data.data;
}

/**
 * Lấy danh sách gợi ý.
 *
 * - Không truyền mood/seedMediaId/prompt  -> gợi ý cá nhân hóa hoặc Ghi đè tri thức
 *   Cold Start (cả khách vãng lai nhờ optionalAuth ở api-gateway).
 * - Có mood / prompt / seedMediaId        -> kNN Euclidean (AI_PROACTIVE_KNN) hoặc
 *   rơi về một trong các kịch bản Knowledge Override.
 *
 * Trả về nguyên `data` của backend để UI hiển thị được tính "thông minh":
 *   { strategy, targetMood, overrideReason, items: [...], pagination }
 * Mỗi item có thêm: mood_label, mood_confidence, similarity_score, explanation.
 *
 * Lưu ý tương thích ngược: các nơi cũ chỉ đọc `.items` (Home.jsx) vẫn chạy bình thường.
 */
export async function listRecommendations(filters = {}) {
  const prompt = String(filters.prompt || '').trim().slice(0, 255);
  const response = await apiClient.get('/api/media/recommendations', {
    params: {
      limit: filters.limit || 10,
      mood: filters.mood || undefined,
      seedMediaId: filters.seedMediaId || undefined,
      prompt: prompt || undefined
    }
  });
  return response.data.data;
}

/** Nút "Tìm bài tương đồng": xếp hạng kNN Euclidean quanh bài gốc (seedMediaId). */
export async function listSimilarMedia(seedMediaId, filters = {}) {
  return listRecommendations({
    seedMediaId,
    limit: filters.limit || 10
  });
}

/**
 * Phép đo từ xa (Telemetry): ghi nhận bộ ba (Ngữ cảnh -> Hành động -> Kết quả)
 * khi người nghe bấm 👍 Hợp gu (LIKE) / 👎 Không hợp gu (DISLIKE).
 *
 * Yêu cầu đăng nhập (requireAuth). Backend tự gắn cờ is_poison_suspect nếu spam
 * (cooldown 60s/bài, > 15 phản hồi/phút, đảo chiều < 2s) — UI không cần xử lý.
 */
export async function submitRecommendationFeedback(mediaId, payload = {}) {
  const response = await apiClient.post(`/api/media/${mediaId}/recommendation-feedback`, {
    feedback_type: payload.feedbackType,
    mood_context: payload.moodContext || undefined,
    prompt_text: payload.promptText ? String(payload.promptText).trim().slice(0, 255) : undefined,
    strategy_used: payload.strategyUsed || undefined
  });
  return response.data.data.feedback;
}

export async function recordMediaInteraction(id, payload) {
  const response = await apiClient.post(`/api/media/${id}/interactions`, payload);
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

export async function getMediaTimedLyrics(id, params = {}) {
  const response = await apiClient.get(`/api/media/${id}/lyrics/timed`, { params });
  return response.data.data;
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
