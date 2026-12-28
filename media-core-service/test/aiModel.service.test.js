const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const aiMediaClient = require('../src/clients/aiMedia.client');
const adminValidator = require('../src/validators/admin.validator');
const aiModelRepository = require('../src/repositories/aiModel.repository');
const mediaRepository = require('../src/repositories/media.repository');
const mediaFileRepository = require('../src/repositories/mediaFile.repository');
const aiModelService = require('../src/services/aiModel.service');
const mediaFileService = require('../src/services/mediaFile.service');
const searchSyncService = require('../src/services/searchSync.service');
const storageFactory = require('../src/storage/storageProvider.factory');

const originals = {
  createModel: aiModelRepository.createModel,
  findById: aiModelRepository.findById,
  findActiveModel: aiModelRepository.findActiveModel,
  activateModelTransaction: aiModelRepository.activateModelTransaction,
  getSegmentStats: aiModelRepository.getSegmentStats,
  listCleanFeedbackForExport: aiModelRepository.listCleanFeedbackForExport,
  optimizeSmartTables: aiModelRepository.optimizeSmartTables,
  loadMoodModel: aiMediaClient.loadMoodModel,
  predictMoodFromFile: aiMediaClient.predictMoodFromFile,
  cleanupMoodMaintenance: aiMediaClient.cleanupMoodMaintenance,
  mediaFindById: mediaRepository.findById,
  mediaUpdateMoodAnalysis: mediaRepository.updateMoodAnalysis,
  hasDefaultFileType: mediaFileRepository.hasDefaultFileType,
  fileCreate: mediaFileRepository.create,
  getStorageProvider: storageFactory.getStorageProvider,
  syncMedia: searchSyncService.syncMedia
};

test.afterEach(() => {
  aiModelRepository.createModel = originals.createModel;
  aiModelRepository.findById = originals.findById;
  aiModelRepository.findActiveModel = originals.findActiveModel;
  aiModelRepository.activateModelTransaction = originals.activateModelTransaction;
  aiModelRepository.getSegmentStats = originals.getSegmentStats;
  aiModelRepository.listCleanFeedbackForExport = originals.listCleanFeedbackForExport;
  aiModelRepository.optimizeSmartTables = originals.optimizeSmartTables;
  aiMediaClient.loadMoodModel = originals.loadMoodModel;
  aiMediaClient.predictMoodFromFile = originals.predictMoodFromFile;
  aiMediaClient.cleanupMoodMaintenance = originals.cleanupMoodMaintenance;
  mediaRepository.findById = originals.mediaFindById;
  mediaRepository.updateMoodAnalysis = originals.mediaUpdateMoodAnalysis;
  mediaFileRepository.hasDefaultFileType = originals.hasDefaultFileType;
  mediaFileRepository.create = originals.fileCreate;
  storageFactory.getStorageProvider = originals.getStorageProvider;
  searchSyncService.syncMedia = originals.syncMedia;
});

test('uploadModel hashes .sav to SHA-256, stores LONGBLOB inactive, and cleans temp upload', async () => {
  const tempPath = path.join(os.tmpdir(), `ksquare-test-${Date.now()}.sav`);
  const payloadBytes = Buffer.from('mock-sklearn-pipeline-bytes');
  await fs.promises.writeFile(tempPath, payloadBytes);
  const expectedHash = crypto.createHash('sha256').update(payloadBytes).digest('hex');

  let savedRecord;
  aiModelRepository.createModel = async (record) => {
    savedRecord = record;
    return {
      id: 1,
      version: record.version,
      file_name: record.fileName,
      algorithm_name: record.algorithmName,
      sklearn_version: record.sklearnVersion,
      accuracy: record.accuracy,
      f1_macro: record.f1Macro,
      feature_schema_json: JSON.stringify(record.featureSchema),
      confusion_matrix_json: null,
      model_sha256: record.modelSha256,
      file_size_bytes: record.fileSizeBytes,
      is_active: 0,
      notes: record.notes,
      created_by: record.createdBy,
      created_at: new Date().toISOString(),
      activated_at: null
    };
  };

  const result = await aiModelService.uploadModel(
    {
      version: 'mood-svm-v1',
      algorithm_name: 'SVM_RBF',
      accuracy: '0.885',
      f1_macro: '0.871',
      feature_schema_json: '["tempo","rms"]'
    },
    {
      originalname: 'mood-svm-v1.sav',
      size: payloadBytes.length,
      path: tempPath
    },
    { 'x-user-id': '42' }
  );

  assert.equal(savedRecord.modelSha256, expectedHash);
  assert.equal(savedRecord.createdBy, 42);
  assert.equal(result.model.is_active, false);
  assert.equal(result.model.model_sha256, expectedHash);
  assert.equal(fs.existsSync(tempPath), false);
});

test('activateModel pushes LONGBLOB to AI RAM before flipping is_active in DB', async () => {
  const blob = Buffer.from('sav-v2');
  const sha = crypto.createHash('sha256').update(blob).digest('hex');
  let txActivated = false;

  aiModelRepository.findById = async () => ({
    id: 2,
    version: 'mood-v2',
    file_name: 'mood-v2.sav',
    algorithm_name: 'SVM_RBF',
    sklearn_version: '1.5.2',
    accuracy: 0.9,
    feature_schema_json: '["tempo"]',
    model_sha256: sha,
    file_size_bytes: blob.length,
    model_blob: blob,
    is_active: 0
  });
  aiMediaClient.loadMoodModel = async () => {
    assert.equal(txActivated, false);
    throw Object.assign(new Error('AI down'), { statusCode: 502, code: 'AI_MEDIA_UNAVAILABLE' });
  };
  aiModelRepository.activateModelTransaction = async () => {
    txActivated = true;
  };

  await assert.rejects(() => aiModelService.activateModel(2), (err) => err.code === 'AI_MEDIA_UNAVAILABLE');
  assert.equal(txActivated, false);

  aiMediaClient.loadMoodModel = async ({ expectedSha256 }) => {
    assert.equal(expectedSha256, sha);
    return { loaded: true, version: 'mood-v2' };
  };
  aiModelRepository.activateModelTransaction = async (id) => {
    txActivated = true;
    return {
      id,
      version: 'mood-v2',
      file_name: 'mood-v2.sav',
      algorithm_name: 'SVM_RBF',
      sklearn_version: '1.5.2',
      accuracy: 0.9,
      feature_schema_json: '["tempo"]',
      model_sha256: sha,
      file_size_bytes: blob.length,
      is_active: 1,
      activated_at: new Date().toISOString()
    };
  };

  const activated = await aiModelService.activateModel(2);
  assert.equal(txActivated, true);
  assert.equal(activated.model.is_active, true);
  assert.equal(activated.runtime.loaded, true);
});

test('exportCleanFeedback anonymizes user_id as user_hash, neutralizes CSV formulas, and preserves only clean rows', async () => {
  aiModelRepository.listCleanFeedbackForExport = async () => [{
    feedback_id: 10,
    user_id: 3,
    media_item_id: 99,
    media_title: '=CMD("calc")',
    mood_context: 'FOCUS_ACOUSTIC',
    predicted_mood_label: 'FOCUS_ACOUSTIC',
    mood_confidence: 0.89,
    prompt_text: 'hoc bai',
    strategy_used: 'AI_PROACTIVE_KNN',
    feedback_type: 'LIKE',
    audio_features_json: JSON.stringify([0.1, 0.2]),
    created_at: new Date('2026-12-14T10:00:00.000Z')
  }];

  const csvResult = await aiModelService.exportCleanFeedback({ format: 'csv' });
  assert.equal(csvResult.count, 1);
  const [headerLine, dataLine] = csvResult.csv.trim().split('\n');
  assert.match(headerLine, /\buser_hash\b/);
  assert.doesNotMatch(headerLine, /\buser_id\b/);
  assert.match(dataLine, /"[0-9a-f]{16}"/);
  assert.match(csvResult.csv, /"'=CMD\(""calc""\)"/);
  assert.match(csvResult.csv, /FOCUS_ACOUSTIC/);

  const jsonResult = await aiModelService.exportCleanFeedback({ format: 'json' });
  assert.equal(jsonResult.count, 1);
  assert.equal(jsonResult.items[0].user_id, undefined);
  assert.match(jsonResult.items[0].user_hash, /^[0-9a-f]{16}$/);
});

test('analyzeMediaFileMood persists prediction and returns mood_analyzed_at and audio_features_count', async () => {
  const analyzedAt = '2026-12-28T15:00:00.000Z';
  const vector53 = Array.from({ length: 53 }, (_, idx) => Number((idx / 52).toFixed(4)));
  let capturedAnalysis;

  aiMediaClient.predictMoodFromFile = async ({ mediaFileId }) => {
    assert.equal(mediaFileId, 77);
    return {
      mood_label: 'energetic',
      mood_confidence: 0.91234,
      model_version: 'v1.0.0',
      audio_features: vector53
    };
  };
  mediaRepository.updateMoodAnalysis = async (mediaId, analysis) => {
    assert.equal(mediaId, 12);
    capturedAnalysis = analysis;
    return {
      id: mediaId,
      mood_label: analysis.moodLabel,
      mood_confidence: analysis.moodConfidence,
      mood_model_version: analysis.moodModelVersion,
      mood_analyzed_at: analyzedAt
    };
  };

  const result = await aiModelService.analyzeMediaFileMood(12, 77);
  assert.equal(capturedAnalysis.moodLabel, 'ENERGETIC');
  assert.equal(capturedAnalysis.moodConfidence, 0.9123);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.mood_label, 'ENERGETIC');
  assert.equal(result.mood_confidence, 0.9123);
  assert.equal(result.mood_model_version, 'v1.0.0');
  assert.equal(result.mood_analyzed_at, analyzedAt);
  assert.equal(result.audio_features_count, 53);
});

test('audio upload triggers best-effort mood analysis without failing upload when AI is offline', async () => {
  const tempMp3 = path.join(os.tmpdir(), `ksquare-audio-${Date.now()}.mp3`);
  await fs.promises.writeFile(tempMp3, Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]));

  mediaRepository.findById = async () => ({
    id: 15,
    title: 'Test Track',
    media_type: 'AUDIO',
    status: 'ACTIVE',
    visibility: 'PUBLIC'
  });
  mediaFileRepository.hasDefaultFileType = async () => false;
  mediaFileRepository.create = async (row) => ({
    id: 501,
    media_item_id: row.mediaId,
    file_type: row.fileType,
    quality: row.quality,
    mime_type: row.mimeType,
    storage_type: row.storageType,
    storage_driver: row.storageDriver,
    file_size: row.fileSize,
    checksum: row.checksum,
    original_name: row.originalName,
    is_default: true,
    status: 'ACTIVE'
  });
  storageFactory.getStorageProvider = () => ({
    driver: 'local',
    storageType: 'LOCAL',
    storageUrl: (key) => `/storage/${key}`,
    putObject: async () => {},
    deleteObject: async () => {}
  });
  aiMediaClient.predictMoodFromFile = async () => {
    throw Object.assign(new Error('AI disabled'), { statusCode: 503, code: 'AI_MEDIA_INTEGRATION_DISABLED' });
  };
  searchSyncService.syncMedia = async () => {};

  const uploaded = await mediaFileService.uploadMediaFile(
    15,
    { fileType: 'AUDIO' },
    {
      path: tempMp3,
      size: 10,
      mimetype: 'audio/mpeg',
      originalname: 'test.mp3'
    }
  );

  assert.equal(uploaded.id, 501);
  assert.equal(uploaded.mood_analysis.status, 'SKIPPED');
  assert.equal(uploaded.mood_analysis.reason, 'AI_MEDIA_INTEGRATION_DISABLED');
  await fs.promises.unlink(tempMp3).catch(() => {});
});

test('getSegmentStats and runMaintenance return segment breakdowns and cleanup summary', async () => {
  aiModelRepository.getSegmentStats = async () => ({
    segments: [{ mood_label: 'ENERGETIC', likes: 12, dislikes: 2, like_rate: 0.8571 }],
    uncategorized_audio_count: 1
  });
  aiModelRepository.optimizeSmartTables = async () => ['media_items', 'recommendation_feedback', 'ai_model_versions'];
  aiMediaClient.cleanupMoodMaintenance = async () => ({ removed_files: 3 });

  const stats = await aiModelService.getSegmentStats();
  assert.equal(stats.segments[0].mood_label, 'ENERGETIC');

  const maint = await aiModelService.runMaintenance();
  assert.deepEqual(maint.analyzed_tables, ['media_items', 'recommendation_feedback', 'ai_model_versions']);
  assert.equal(maint.ai_service_cleanup.status, 'COMPLETED');
  assert.equal(maint.ai_service_cleanup.removed_files, 3);
});

test('validateMediaList normalizes valid moodLabel and rejects invalid moodLabel with 400 VALIDATION_ERROR', () => {
  assert.equal(adminValidator.validateMediaList({ moodLabel: 'sad_ballad' }).moodLabel, 'SAD_BALLAD');
  assert.equal(adminValidator.validateMediaList({}).moodLabel, null);
  assert.throws(
    () => adminValidator.validateMediaList({ moodLabel: 'INVALID_MOOD' }),
    (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
  );
});
