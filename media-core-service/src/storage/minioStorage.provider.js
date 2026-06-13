const fs = require('fs');

const {
  StorageObjectNotFoundError,
  StorageUnavailableError
} = require('./storage.errors');
const { assertSafeObjectKey } = require('./objectKey');

const NOT_FOUND_CODES = new Set(['NoSuchKey', 'NoSuchObject', 'NotFound']);

class MinioStorageProvider {
  constructor({ client, bucket, region }) {
    this.driver = 'minio';
    this.storageType = 'OBJECT_STORAGE';
    this.client = client;
    this.bucket = bucket;
    this.region = region;
  }

  normalizeError(error, objectKey) {
    if (NOT_FOUND_CODES.has(error?.code) || error?.statusCode === 404) {
      return new StorageObjectNotFoundError(objectKey);
    }
    return new StorageUnavailableError();
  }

  async putObject({ sourcePath, objectKey, size, contentType }) {
    const safeKey = assertSafeObjectKey(objectKey);
    const stream = fs.createReadStream(sourcePath);
    try {
      await this.client.putObject(
        this.bucket,
        safeKey,
        stream,
        size,
        { 'Content-Type': contentType }
      );
      return { objectKey: safeKey };
    } catch (error) {
      stream.destroy();
      throw this.normalizeError(error, safeKey);
    }
  }

  async statObject(objectKey) {
    const safeKey = assertSafeObjectKey(objectKey);
    try {
      const stat = await this.client.statObject(this.bucket, safeKey);
      return {
        size: Number(stat.size),
        etag: stat.etag,
        lastModified: stat.lastModified,
        metadata: stat.metaData || {}
      };
    } catch (error) {
      throw this.normalizeError(error, safeKey);
    }
  }

  async getObjectStream(objectKey) {
    const safeKey = assertSafeObjectKey(objectKey);
    try {
      return await this.client.getObject(this.bucket, safeKey);
    } catch (error) {
      throw this.normalizeError(error, safeKey);
    }
  }

  async getRangedObjectStream(objectKey, start, end) {
    const safeKey = assertSafeObjectKey(objectKey);
    try {
      return await this.client.getPartialObject(
        this.bucket,
        safeKey,
        start,
        end - start + 1
      );
    } catch (error) {
      throw this.normalizeError(error, safeKey);
    }
  }

  async deleteObject(objectKey) {
    const safeKey = assertSafeObjectKey(objectKey);
    try {
      await this.client.removeObject(this.bucket, safeKey);
      return true;
    } catch (error) {
      const normalized = this.normalizeError(error, safeKey);
      if (normalized instanceof StorageObjectNotFoundError) return false;
      throw normalized;
    }
  }

  async exists(objectKey) {
    try {
      await this.statObject(objectKey);
      return true;
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) return false;
      throw error;
    }
  }

  storageUrl(objectKey) {
    return `minio://${this.bucket}/${assertSafeObjectKey(objectKey)}`;
  }
}

module.exports = MinioStorageProvider;
