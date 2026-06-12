import { create } from 'zustand';

import {
  deleteMediaFile,
  getMediaFiles,
  uploadMediaFile
} from '../services/mediaFileApi';

const initialState = {
  files: [],
  isLoading: false,
  isUploading: false,
  error: null
};

const useMediaFileStore = create((set) => ({
  ...initialState,

  async fetchFiles(mediaId) {
    set({ isLoading: true, error: null });
    try {
      const files = await getMediaFiles(mediaId);
      set({ files, isLoading: false });
      return files;
    } catch (error) {
      set({ files: [], isLoading: false, error });
      throw error;
    }
  },

  async uploadFile(mediaId, file, fileType) {
    set({ isUploading: true, error: null });
    try {
      const uploadedFile = await uploadMediaFile(mediaId, { file, fileType });
      const files = await getMediaFiles(mediaId);
      set({ files, isUploading: false });
      return uploadedFile;
    } catch (error) {
      set({ isUploading: false, error });
      throw error;
    }
  },

  async deleteFile(mediaId, fileId) {
    set({ isLoading: true, error: null });
    try {
      const result = await deleteMediaFile(mediaId, fileId);
      const files = await getMediaFiles(mediaId);
      set({ files, isLoading: false });
      return result;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  clearFiles() {
    set(initialState);
  }
}));

export default useMediaFileStore;
