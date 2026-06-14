const assert = require('node:assert/strict');
const test = require('node:test');

const mediaRepository = require('../src/repositories/media.repository');
const mediaFileRepository = require('../src/repositories/mediaFile.repository');
const playbackService = require('../src/services/playback.service');
const mediaFileService = require('../src/services/mediaFile.service');

const originals = {
  findMedia: mediaRepository.findById,
  findFile: mediaFileRepository.findById,
  listFiles: mediaFileRepository.listByMediaId,
  enforceAccess: playbackService.enforceAccess
};

test.afterEach(() => {
  mediaRepository.findById = originals.findMedia;
  mediaFileRepository.findById = originals.findFile;
  mediaFileRepository.listByMediaId = originals.listFiles;
  playbackService.enforceAccess = originals.enforceAccess;
});

test('file listing enforces the same catalog access policy as playback', async () => {
  mediaRepository.findById = async () => ({
    id: 7,
    status: 'ACTIVE',
    visibility: 'PRIVATE',
    access_tier: 'FREE'
  });
  mediaFileRepository.listByMediaId = async () => {
    assert.fail('files must not be queried before access is granted');
  };
  playbackService.enforceAccess = async () => {
    const error = new Error('Media is not available for playback');
    error.statusCode = 403;
    error.code = 'MEDIA_NOT_PLAYABLE';
    throw error;
  };

  await assert.rejects(
    () => mediaFileService.listMediaFiles(7, {}),
    (error) => error.statusCode === 403 && error.code === 'MEDIA_NOT_PLAYABLE'
  );
});

test('file download checks media entitlement before opening storage', async () => {
  mediaFileRepository.findById = async () => ({
    id: 9,
    media_item_id: 7,
    status: 'ACTIVE'
  });
  mediaRepository.findById = async () => ({
    id: 7,
    status: 'ACTIVE',
    visibility: 'PUBLIC',
    access_tier: 'PREMIUM'
  });
  playbackService.enforceAccess = async (media, headers) => {
    assert.equal(media.id, 7);
    assert.deepEqual(headers, {});
    const error = new Error('Authentication required for premium media');
    error.statusCode = 401;
    error.code = 'PREMIUM_AUTH_REQUIRED';
    throw error;
  };

  await assert.rejects(
    () => mediaFileService.getDownload(9, {}),
    (error) => error.statusCode === 401 && error.code === 'PREMIUM_AUTH_REQUIRED'
  );
});

test('trusted ADMIN may manage files for non-public catalog items', async () => {
  mediaRepository.findById = async () => ({
    id: 7,
    status: 'DRAFT',
    visibility: 'PRIVATE',
    access_tier: 'PREMIUM'
  });
  mediaFileRepository.listByMediaId = async () => [];
  playbackService.enforceAccess = async () => {
    assert.fail('trusted ADMIN should not use normal playback access');
  };
  const files = await mediaFileService.listMediaFiles(7, {
    'x-user-id': '1',
    'x-user-roles': 'ADMIN',
    'x-gateway-auth': 'true',
    'x-auth-context-secret': 'dev_gateway_internal_secret'
  });
  assert.deepEqual(files, []);
});

test('file links default to the caller origin instead of a downstream host port', async () => {
  mediaRepository.findById = async () => ({
    id: 7,
    status: 'ACTIVE',
    visibility: 'PUBLIC',
    access_tier: 'FREE'
  });
  mediaFileRepository.listByMediaId = async () => [{
    id: 9,
    media_item_id: 7,
    file_type: 'AUDIO',
    mime_type: 'audio/mpeg',
    storage_type: 'LOCAL',
    storage_driver: 'local',
    file_size: 128,
    is_default: 1,
    status: 'ACTIVE'
  }];
  playbackService.enforceAccess = async () => {};

  const [file] = await mediaFileService.listMediaFiles(7, {});
  assert.equal(file.access_url, '/api/media/files/9/download');
  assert.equal(file.download_url, '/api/media/files/9/download');
});
