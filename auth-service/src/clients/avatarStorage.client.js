const Minio = require('minio');

const bucket = process.env.AUTH_AVATAR_BUCKET || 'profile-assets';
const client = new Minio.Client({
  endPoint: process.env.MINIO_ENDPOINT || 'localhost',
  port: Number(process.env.MINIO_PORT || 9000),
  useSSL: String(process.env.MINIO_USE_SSL || 'false').toLowerCase() === 'true',
  accessKey: process.env.MINIO_ACCESS_KEY || '',
  secretKey: process.env.MINIO_SECRET_KEY || ''
});

function storageError() {
  const error = new Error('Avatar storage is unavailable');
  error.statusCode = 503;
  error.code = 'AVATAR_STORAGE_UNAVAILABLE';
  error.expose = true;
  return error;
}

async function putObject(objectKey, buffer, mimeType) {
  try {
    await client.putObject(bucket, objectKey, buffer, buffer.length, { 'Content-Type': mimeType });
  } catch (_) {
    throw storageError();
  }
}
async function getObject(objectKey) {
  try { return await client.getObject(bucket, objectKey); } catch (error) {
    if (error?.code === 'NoSuchKey' || error?.statusCode === 404) return null;
    throw storageError();
  }
}
async function statObject(objectKey) {
  try { return await client.statObject(bucket, objectKey); } catch (error) {
    if (error?.code === 'NoSuchKey' || error?.statusCode === 404) return null;
    throw storageError();
  }
}
async function deleteObject(objectKey) {
  if (!objectKey) return false;
  try { await client.removeObject(bucket, objectKey); return true; } catch (_) { throw storageError(); }
}

module.exports = { bucket, putObject, getObject, statObject, deleteObject };
