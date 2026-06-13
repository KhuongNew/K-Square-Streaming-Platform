const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  assertSafeObjectKey,
  buildObjectKey,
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
