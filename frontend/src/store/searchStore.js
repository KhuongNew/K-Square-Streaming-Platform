import { create } from 'zustand';

import {
  getSearchSuggestions,
  searchMedia
} from '../services/searchApi';

const initialState = {
  query: '',
  results: [],
  suggestions: [],
  pagination: null,
  isLoading: false,
  isSuggesting: false,
  error: null
};

const useSearchStore = create((set, get) => ({
  ...initialState,

  setQuery(query) {
    set({ query });
  },

  async search(options = {}) {
    const query = options.q === undefined ? get().query : options.q;
    set({
      query,
      isLoading: true,
      error: null,
      suggestions: []
    });

    try {
      const result = await searchMedia({
        q: query,
        type: options.type,
        types: options.types || 'MEDIA,ARTIST,ALBUM',
        limit: options.limit || 20,
        offset: options.offset || 0
      });
      set({
        results: result.items,
        pagination: result.pagination,
        isLoading: false
      });
      return result;
    } catch (error) {
      set({
        results: [],
        pagination: null,
        isLoading: false,
        error
      });
      throw error;
    }
  },

  async fetchSuggestions(options = {}) {
    const query = (options.q === undefined ? get().query : options.q).trim();
    if (!query) {
      set({ suggestions: [], isSuggesting: false });
      return [];
    }

    set({ isSuggesting: true });
    try {
      const suggestions = await getSearchSuggestions({
        q: query,
        limit: options.limit || 10
      });
      if (get().query.trim() === query) {
        set({ suggestions, isSuggesting: false });
      }
      return suggestions;
    } catch {
      if (get().query.trim() === query) {
        set({ suggestions: [], isSuggesting: false });
      }
      return [];
    }
  },

  clearSearch() {
    set(initialState);
  },

  clearSuggestions() {
    set({ suggestions: [], isSuggesting: false });
  }
}));

export default useSearchStore;
