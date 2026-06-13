class StorageObjectNotFoundError extends Error {
  constructor(objectKey) {
    super('Storage object not found');
    this.name = 'StorageObjectNotFoundError';
    this.code = 'STORAGE_OBJECT_NOT_FOUND';
    this.objectKey = objectKey;
  }
}

class StorageUnavailableError extends Error {
  constructor() {
    super('Media storage is temporarily unavailable');
    this.name = 'StorageUnavailableError';
    this.code = 'STORAGE_UNAVAILABLE';
    this.statusCode = 503;
  }
}

module.exports = {
  StorageObjectNotFoundError,
  StorageUnavailableError
};
