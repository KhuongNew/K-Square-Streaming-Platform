const fs = require('fs');
const path = require('path');

const { StorageObjectNotFoundError } = require('./storage.errors');
const { assertSafeObjectKey } = require('./objectKey');

class LocalStorageProvider {
  constructor({ root }) {
    this.driver = 'local';
    this.storageType = 'LOCAL';
    this.root = path.resolve(root);
  }

  resolvePath(objectKey) {
    const safeKey = assertSafeObjectKey(objectKey);
    const absolutePath = path.resolve(this.root, ...safeKey.split('/'));
    const relative = path.relative(this.root, absolutePath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Invalid local storage object key');
    }
    return absolutePath;
  }

  async putObject({ sourcePath, objectKey }) {
    const destination = this.resolvePath(objectKey);
    await fs.promises.mkdir(path.dirname(destination), { recursive: true });
    try {
      await fs.promises.rename(sourcePath, destination);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      await fs.promises.copyFile(sourcePath, destination);
      await fs.promises.unlink(sourcePath);
    }
    return { objectKey: assertSafeObjectKey(objectKey) };
  }

  async statObject(objectKey) {
    try {
      const stat = await fs.promises.stat(this.resolvePath(objectKey));
      if (!stat.isFile()) throw new StorageObjectNotFoundError(objectKey);
      return { size: stat.size, lastModified: stat.mtime };
    } catch (error) {
      if (error.code === 'ENOENT') throw new StorageObjectNotFoundError(objectKey);
      throw error;
    }
  }

  async getObjectStream(objectKey) {
    await this.statObject(objectKey);
    return fs.createReadStream(this.resolvePath(objectKey));
  }

  async getRangedObjectStream(objectKey, start, end) {
    await this.statObject(objectKey);
    return fs.createReadStream(this.resolvePath(objectKey), { start, end });
  }

  async deleteObject(objectKey) {
    try {
      await fs.promises.unlink(this.resolvePath(objectKey));
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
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
    return this.resolvePath(objectKey);
  }
}

module.exports = LocalStorageProvider;
