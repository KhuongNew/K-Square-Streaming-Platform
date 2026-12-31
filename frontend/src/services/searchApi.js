import apiClient from './apiClient';

export async function searchMedia({
  q,
  type,
  types = 'MEDIA,ARTIST,ALBUM,PLAYLIST',
  limit = 48,
  offset = 0
} = {}) {
  const response = await apiClient.get('/api/search', {
    params: {
      q: q || undefined,
      type: type || undefined,
      types: type ? undefined : types,
      limit,
      offset
    }
  });
  return response.data.data;
}

export async function getSearchSuggestions({ q, limit = 10 }) {
  const response = await apiClient.get('/api/search/suggestions', {
    params: { q, limit }
  });
  return response.data.data.suggestions || [];
}

export async function getTrendingKeywords(limit = 6) {
  const response = await apiClient.get('/api/search/trending', {
    params: { limit }
  });
  return response.data.data.items || [];
}

export async function getSearchHistory(limit = 8) {
  const response = await apiClient.get('/api/search/history', {
    params: { limit }
  });
  return response.data.data.items || [];
}

export async function recordSearchHistory(query) {
  const response = await apiClient.post('/api/search/history', { query });
  return response.data.data;
}

export async function clearSearchHistory() {
  const response = await apiClient.delete('/api/search/history');
  return response.data.data;
}

export async function deleteSearchHistoryItem(id) {
  const response = await apiClient.delete(`/api/search/history/${id}`);
  return response.data.data;
}
