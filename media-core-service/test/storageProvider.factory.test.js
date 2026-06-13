const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createProvider,
  resolveStorageDescriptor
} = require('../src/storage/storageProvider.factory');

test('factory creates local and MinIO providers without leaking provider details', () => {
  const local = createProvider('local', { root: process.cwd() });
  const minio = createProvider('minio', {
    client: {},
    bucket: 'test-bucket'
  });

  assert.equal(local.driver, 'local');
  assert.equal(local.storageType, 'LOCAL');
  assert.equal(minio.driver, 'minio');
  assert.equal(minio.storageType, 'OBJECT_STORAGE');
  assert.equal(minio.bucket, 'test-bucket');
});

test('legacy local rows continue to use storage_path', () => {
  assert.deepEqual(
    resolveStorageDescriptor({
      storage_type: 'LOCAL',
      storage_driver: null,
      object_key: null,
      storage_path: 'audio/legacy.mp3'
    }),
    {
      driver: 'local',
      objectKey: 'audio/legacy.mp3'
    }
  );
});

test('factory rejects unsupported drivers and unsafe legacy paths', () => {
  assert.throws(() => createProvider('ftp'), /Unsupported media storage driver/);
  assert.throws(
    () => resolveStorageDescriptor({
      storage_type: 'LOCAL',
      storage_path: '../outside.mp3'
    }),
    /Invalid storage object key/
  );
});
