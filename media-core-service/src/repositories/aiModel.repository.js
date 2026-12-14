const pool = require('../config/db');
const { MOOD_LABELS } = require('../constants/smartMood.constants');

const MODEL_METADATA_COLUMNS = `
  id, version, file_name, algorithm_name, sklearn_version, accuracy, f1_macro,
  feature_schema_json, confusion_matrix_json, model_sha256, file_size_bytes,
  is_active, notes, created_by, created_at, activated_at
`;

async function listModels() {
  const [rows] = await pool.execute(
    `SELECT ${MODEL_METADATA_COLUMNS}
     FROM ai_model_versions
     ORDER BY is_active DESC, created_at DESC, id DESC`
  );
  return rows;
}

async function findById(id, { includeBlob = false } = {}) {
  const columns = includeBlob ? `${MODEL_METADATA_COLUMNS}, model_blob` : MODEL_METADATA_COLUMNS;
  const [rows] = await pool.execute(
    `SELECT ${columns}
     FROM ai_model_versions
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function findActiveModel({ includeBlob = true } = {}) {
  const columns = includeBlob ? `${MODEL_METADATA_COLUMNS}, model_blob` : MODEL_METADATA_COLUMNS;
  const [rows] = await pool.execute(
    `SELECT ${columns}
     FROM ai_model_versions
     WHERE is_active = 1
     ORDER BY activated_at DESC, id DESC
     LIMIT 1`
  );
  return rows[0] || null;
}

async function createModel(record) {
  const [result] = await pool.execute(
    `INSERT INTO ai_model_versions (
       version, file_name, algorithm_name, sklearn_version, accuracy, f1_macro,
       feature_schema_json, confusion_matrix_json, model_sha256, file_size_bytes,
       model_blob, is_active, notes, created_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      record.version,
      record.fileName,
      record.algorithmName,
      record.sklearnVersion,
      record.accuracy,
      record.f1Macro,
      JSON.stringify(record.featureSchema),
      record.confusionMatrix === null ? null : JSON.stringify(record.confusionMatrix),
      record.modelSha256,
      record.fileSizeBytes,
      record.modelBlob,
      record.notes,
      record.createdBy
    ]
  );
  return findById(result.insertId, { includeBlob: false });
}

async function activateModelTransaction(id) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('UPDATE ai_model_versions SET is_active = 0 WHERE is_active = 1');
    const [result] = await connection.execute(
      'UPDATE ai_model_versions SET is_active = 1, activated_at = UTC_TIMESTAMP() WHERE id = ?',
      [id]
    );
    if (!result.affectedRows) {
      await connection.rollback();
      return null;
    }
    await connection.commit();
    return findById(id, { includeBlob: false });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getSegmentStats() {
  const [feedbackRows] = await pool.execute(
    `SELECT
       mood_context,
       SUM(CASE WHEN is_poison_suspect = 0 AND feedback_type = 'LIKE' THEN 1 ELSE 0 END) AS clean_likes,
       SUM(CASE WHEN is_poison_suspect = 0 AND feedback_type = 'DISLIKE' THEN 1 ELSE 0 END) AS clean_dislikes,
       SUM(CASE WHEN is_poison_suspect = 1 THEN 1 ELSE 0 END) AS poison_suspect_count
     FROM recommendation_feedback
     GROUP BY mood_context`
  );

  const [catalogRows] = await pool.execute(
    `SELECT mood_label, COUNT(*) AS media_count
     FROM media_items
     WHERE status <> 'DELETED' AND media_type = 'AUDIO'
     GROUP BY mood_label`
  );

  const feedbackByMood = new Map(feedbackRows.map((row) => [row.mood_context, row]));
  const catalogByMood = new Map(catalogRows.map((row) => [row.mood_label, Number(row.media_count || 0)]));

  const segments = MOOD_LABELS.map((mood) => {
    const fb = feedbackByMood.get(mood) || {};
    const likes = Number(fb.clean_likes || 0);
    const dislikes = Number(fb.clean_dislikes || 0);
    const totalClean = likes + dislikes;
    return {
      mood_label: mood,
      media_count: catalogByMood.get(mood) || 0,
      likes,
      dislikes,
      total_clean_feedback: totalClean,
      like_rate: totalClean > 0 ? Number((likes / totalClean).toFixed(4)) : null,
      poison_suspect_count: Number(fb.poison_suspect_count || 0)
    };
  });

  const uncategorizedAudioCount = catalogByMood.get(null) || 0;
  return { segments, uncategorized_audio_count: uncategorizedAudioCount };
}

async function listCleanFeedbackForExport(limit = 5000) {
  const safeLimit = Math.min(Math.max(Number(limit) || 5000, 1), 10000);
  const [rows] = await pool.execute(
    `SELECT
       rf.id AS feedback_id,
       rf.user_id,
       rf.media_item_id,
       rf.mood_context,
       rf.prompt_text,
       rf.strategy_used,
       rf.feedback_type,
       rf.created_at,
       m.title AS media_title,
       m.mood_label AS predicted_mood_label,
       m.mood_confidence,
       m.audio_features_json
     FROM recommendation_feedback rf
     JOIN media_items m ON m.id = rf.media_item_id
     WHERE rf.is_poison_suspect = 0
     ORDER BY rf.created_at DESC, rf.id DESC
     LIMIT ${safeLimit}`
  );
  return rows;
}

async function optimizeSmartTables() {
  const tables = ['media_items', 'recommendation_feedback', 'ai_model_versions'];
  await pool.query(`ANALYZE TABLE ${tables.join(', ')}`);
  return tables;
}

module.exports = {
  listModels,
  findById,
  findActiveModel,
  createModel,
  activateModelTransaction,
  getSegmentStats,
  listCleanFeedbackForExport,
  optimizeSmartTables
};
