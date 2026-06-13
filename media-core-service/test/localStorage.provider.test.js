const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LocalStorageProvider = require('../src/storage/localStorage.provider');

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test('local provider stores, stats, ranges, and deletes without escaping its root', async (t) => {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ksquare-local-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));

  const sourcePath = path.join(root, 'source.tmp');
  await fs.promises.writeFile(sourcePath, Buffer.from('0123456789'));
  const provider = new LocalStorageProvider({ root });
  const objectKey = 'audio/2026/06/example.mp3';

  await provider.putObject({ sourcePath, objectKey });
  assert.equal(await provider.exists(objectKey), true);
  assert.equal((await provider.statObject(objectKey)).size, 10);
  assert.equal(
    (await streamToBuffer(await provider.getObjectStream(objectKey))).toString(),
    '0123456789'
  );
  assert.equal(
    (await streamToBuffer(await provider.getRangedObjectStream(objectKey, 2, 5))).toString(),
    '2345'
  );

  assert.equal(await provider.deleteObject(objectKey), true);
  assert.equal(await provider.deleteObject(objectKey), false);
  assert.equal(await provider.exists(objectKey), false);
  assert.throws(() => provider.resolvePath('../outside'), /Invalid storage object key/);
});
