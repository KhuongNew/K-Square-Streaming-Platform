const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

const MinioStorageProvider = require('../src/storage/minioStorage.provider');

test('MinIO provider maps upload, stat, full/ranged reads, and delete to SDK boundary', async (t) => {
  const tempDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-minio-'));
  const sourcePath = path.join(tempDirectory, 'source.tmp');
  await fs.promises.writeFile(sourcePath, Buffer.from('abcdef'));
  t.after(() => fs.promises.rm(tempDirectory, { recursive: true, force: true }));

  const calls = [];
  const client = {
    async putObject(bucket, key, stream, size, metadata) {
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      calls.push(['put', bucket, key, size, metadata, Buffer.concat(chunks).toString()]);
    },
    async statObject(bucket, key) {
      calls.push(['stat', bucket, key]);
      return { size: 6, etag: 'etag-1', metaData: { 'content-type': 'audio/mpeg' } };
    },
    async getObject(bucket, key) {
      calls.push(['get', bucket, key]);
      return Readable.from(Buffer.from('abcdef'));
    },
    async getPartialObject(bucket, key, offset, length) {
      calls.push(['range', bucket, key, offset, length]);
      return Readable.from(Buffer.from('bcd'));
    },
    async removeObject(bucket, key) {
      calls.push(['delete', bucket, key]);
    }
  };
  const provider = new MinioStorageProvider({
    client,
    bucket: 'media',
    region: 'us-east-1'
  });

  await provider.putObject({
    sourcePath,
    objectKey: 'audio/example.mp3',
    size: 6,
    contentType: 'audio/mpeg'
  });
  assert.equal((await provider.statObject('audio/example.mp3')).size, 6);
  await provider.getObjectStream('audio/example.mp3');
  await provider.getRangedObjectStream('audio/example.mp3', 1, 3);
  await provider.deleteObject('audio/example.mp3');

  assert.deepEqual(calls[0], [
    'put',
    'media',
    'audio/example.mp3',
    6,
    { 'Content-Type': 'audio/mpeg' },
    'abcdef'
  ]);
  assert.deepEqual(calls.find((call) => call[0] === 'range'), [
    'range',
    'media',
    'audio/example.mp3',
    1,
    3
  ]);
  assert.equal(provider.storageUrl('audio/example.mp3'), 'minio://media/audio/example.mp3');
});

test('MinIO provider treats missing objects as safe false existence results', async () => {
  const provider = new MinioStorageProvider({
    bucket: 'media',
    client: {
      async statObject() {
        const error = new Error('missing');
        error.code = 'NoSuchKey';
        throw error;
      }
    }
  });

  assert.equal(await provider.exists('audio/missing.mp3'), false);
});

test('MinIO provider normalizes infrastructure failures without leaking SDK details', async () => {
  const provider = new MinioStorageProvider({
    bucket: 'media',
    client: {
      async statObject() {
        throw new Error('connect ECONNREFUSED minio:9000 with secret context');
      }
    }
  });

  await assert.rejects(
    provider.statObject('audio/unavailable.mp3'),
    (error) => error.statusCode === 503
      && error.code === 'STORAGE_UNAVAILABLE'
      && !error.message.includes('secret')
  );
});
