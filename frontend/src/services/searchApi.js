import apiClient from './apiClient';

export async function searchMedia({ q, type, types = 'MEDIA,ARTIST,ALBUM', limit = 20, offset = 0 } = {}) {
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
  return response.data.data.suggestions;
}
