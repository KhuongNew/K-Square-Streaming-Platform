const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  assertSafeObjectKey,
  buildObjectKey,
  buildCatalogImageObjectKey,
  sanitizeOriginalName
} = require('../src/storage/objectKey');
const { putAndPersist } = require('../src/storage/persistedUpload');
const { parseRange } = require('../src/utils/httpRange');
const { inspectMediaFile } = require('../src/utils/mediaFileInspection');

test('object keys are collision-resistant, normalized, and independent of client paths', () => {
  const key = buildObjectKey({
    fileType: 'AUDIO',
    extension: '.MP3',
    id: 'fixed-id',
    now: new Date('2026-06-13T00:00:00Z')
  });
  assert.equal(key, 'audio/2026/06/fixed-id.mp3');
  assert.equal(sanitizeOriginalName('..\\unsafe:<song>.mp3'), 'unsafe_song_.mp3');
  assert.throws(() => assertSafeObjectKey('/absolute/file.mp3'));
  assert.throws(() => assertSafeObjectKey('audio/../file.mp3'));
});

test('catalog image and video object keys use isolated namespaces', () => {
  assert.equal(
    buildCatalogImageObjectKey({
      entityType: 'artists',
      entityId: 7,
      assetType: 'avatar',
      extension: '.PNG',
      id: 'fixed'
    }),
    'images/catalog/artists/7/avatar/fixed.png'
  );
  assert.equal(
    buildObjectKey({
      fileType: 'VIDEO',
      extension: '.mp4',
      id: 'video-id',
      now: new Date('2026-06-13T00:00:00Z')
    }),
    'video/2026/06/video-id.mp4'
  );
});

test('range parser supports full, bounded, open-ended, suffix, and invalid ranges', () => {
  assert.equal(parseRange(undefined, 100), null);
  assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.throws(
    () => parseRange('bytes=100-110', 100),
    (error) => error.statusCode === 416 && error.details.size === 100
  );
});

test('failed metadata persistence removes the stored object and temporary file', async (t) => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-cleanup-'));
  const sourcePath = path.join(directory, 'upload.tmp');
  await fs.promises.writeFile(sourcePath, 'temporary');
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));

  const calls = [];
  const provider = {
    driver: 'minio',
    async putObject() {
      calls.push('put');
    },
    async deleteObject() {
      calls.push('delete');
    }
  };

  await assert.rejects(
    putAndPersist({
      provider,
      sourcePath,
      objectKey: 'audio/failure.mp3',
      size: 9,
      contentType: 'audio/mpeg',
      async persist() {
        throw new Error('database failed');
      }
    }),
    /database failed/
  );
  assert.deepEqual(calls, ['put', 'delete']);
  assert.equal(fs.existsSync(sourcePath), false);
});

test('media inspection uses file signatures instead of client MIME values', async (t) => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-inspect-'));
  const wavPath = path.join(directory, 'not-really-client-name.bin');
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(16000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  await fs.promises.writeFile(wavPath, header);
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));

  assert.deepEqual(await inspectMediaFile(wavPath), {
    mimeType: 'audio/wav',
    extension: '.wav',
    category: 'AUDIO'
  });
});

test('media inspection does not treat ftyp alone as proven video', async (t) => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-video-inspect-'));
  const mp4Path = path.join(directory, 'sample.bin');
  const header = Buffer.alloc(32);
  header.writeUInt32BE(24, 0);
  header.write('ftyp', 4, 'ascii');
  header.write('isom', 8, 'ascii');
  await fs.promises.writeFile(mp4Path, header);
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));

  assert.deepEqual(await inspectMediaFile(mp4Path), {
    mimeType: 'audio/mp4',
    extension: '.m4a',
    category: 'AUDIO'
  });
  assert.deepEqual(await inspectMediaFile(mp4Path, 'VIDEO'), {
    mimeType: 'audio/mp4',
    extension: '.m4a',
    category: 'AUDIO'
  });
});

test('media inspection recognizes WebM video bytes', async (t) => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-webm-inspect-'));
  const webmPath = path.join(directory, 'sample.bin');
  await fs.promises.writeFile(webmPath, Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x86]));
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));

  assert.deepEqual(await inspectMediaFile(webmPath, 'VIDEO'), {
    mimeType: 'video/webm',
    extension: '.webm',
    category: 'VIDEO'
  });
});
