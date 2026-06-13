const { Client } = require('minio');

const { storageDriver, storageRoot } = require('../config/storage');
const LocalStorageProvider = require('./localStorage.provider');
const MinioStorageProvider = require('./minioStorage.provider');
const { assertSafeObjectKey } = require('./objectKey');

const providers = new Map();

function booleanValue(value, fallback = false) {
  if (value === undefined) return fallback;
  return String(value).trim().toLowerCase() === 'true';
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function createProvider(driver, overrides = {}) {
  const normalized = String(driver || '').trim().toLowerCase();
  if (normalized === 'local') {
    return new LocalStorageProvider({
      root: overrides.root || storageRoot
    });
  }
  if (normalized === 'minio') {
    const bucket = overrides.bucket || process.env.MINIO_BUCKET || 'ksquare-media';
    const client = overrides.client || new Client({
      endPoint: process.env.MINIO_ENDPOINT || 'localhost',
      port: positiveInteger(process.env.MINIO_PORT, 9000),
      useSSL: booleanValue(process.env.MINIO_USE_SSL),
      accessKey: process.env.MINIO_ACCESS_KEY || 'ksquare_minio_dev',
      secretKey: process.env.MINIO_SECRET_KEY || 'ksquare_minio_dev_secret',
      region: process.env.MINIO_REGION || 'us-east-1'
    });
    return new MinioStorageProvider({
      client,
      bucket,
      region: process.env.MINIO_REGION || 'us-east-1'
    });
  }
  throw new Error(`Unsupported media storage driver: ${normalized || '(empty)'}`);
}

function getStorageProvider(driver = storageDriver) {
  const normalized = String(driver).trim().toLowerCase();
  if (!providers.has(normalized)) {
    providers.set(normalized, createProvider(normalized));
  }
  return providers.get(normalized);
}

function resolveStorageDescriptor(file) {
  const driver = String(
    file.storage_driver
      || (file.storage_type === 'LOCAL' ? 'local' : '')
  ).trim().toLowerCase();
  if (!driver) {
    throw new Error('Media file storage driver is missing');
  }
  const objectKey = assertSafeObjectKey(file.object_key || file.storage_path);
  return { driver, objectKey };
}

function getStorageProviderForFile(file) {
  const descriptor = resolveStorageDescriptor(file);
  return {
    ...descriptor,
    provider: getStorageProvider(descriptor.driver)
  };
}

function clearStorageProviderCache() {
  providers.clear();
}

module.exports = {
  createProvider,
  getStorageProvider,
  getStorageProviderForFile,
  resolveStorageDescriptor,
  clearStorageProviderCache
};
