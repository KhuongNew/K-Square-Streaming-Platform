const fs = require('fs');

async function removeTemporaryFile(sourcePath) {
  try {
    await fs.promises.unlink(sourcePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function putAndPersist({
  provider,
  sourcePath,
  objectKey,
  size,
  contentType,
  persist
}) {
  let objectStored = false;
  try {
    await provider.putObject({ sourcePath, objectKey, size, contentType });
    objectStored = true;
    return await persist();
  } catch (error) {
    if (objectStored) {
      try {
        await provider.deleteObject(objectKey);
      } catch (cleanupError) {
        console.error(
          `[storage] cleanup failed driver=${provider.driver} key=${objectKey}: ${cleanupError.message}`
        );
      }
    }
    throw error;
  } finally {
    await removeTemporaryFile(sourcePath);
  }
}

module.exports = {
  putAndPersist
};
