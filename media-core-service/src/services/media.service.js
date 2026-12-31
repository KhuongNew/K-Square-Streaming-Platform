const mediaRepository = require('../repositories/media.repository');
const searchSyncService = require('./searchSync.service');
const {
  validateId,
  validateListQuery,
  validateCreatePayload,
  validateUpdatePayload
} = require('../validators/media.validator');

function createHttpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function slugify(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180);
}

async function createUniqueSlug(title, requestedSlug) {
  const baseSlug = slugify(requestedSlug || title) || `media-${Date.now()}`;
  let slug = baseSlug;
  let suffix = 2;

  while (await mediaRepository.findBySlug(slug)) {
    slug = `${baseSlug.slice(0, 174)}-${suffix}`;
    suffix += 1;
  }

  return slug;
}

async function listMedia(query) {
  const filters = validateListQuery(query);
  const { items, total } = await mediaRepository.list(filters);

  return {
    items,
    pagination: {
      limit: filters.limit,
      offset: filters.offset,
      count: items.length,
      total
    }
  };
}

async function getMediaById(id) {
  const mediaId = validateId(id);
  const mediaItem = await mediaRepository.findPublicById(mediaId);

  if (!mediaItem) {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }

  return mediaItem;
}

async function createMedia(payload) {
  const value = validateCreatePayload(payload);
  const slug = await createUniqueSlug(value.title, value.slug);

  const mediaItem = await mediaRepository.create({
    ...value,
    slug
  });
  const searchSync = await searchSyncService.syncMedia(mediaItem);

  return {
    mediaItem,
    searchSync
  };
}

async function updateMedia(id, payload) {
  const mediaId = validateId(id);
  const existing = await mediaRepository.findById(mediaId);

  if (!existing || existing.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }

  const value = validateUpdatePayload(payload);
  if (value.slug) {
    value.slug = slugify(value.slug);
    if (!value.slug) {
      throw createHttpError(400, 'Slug must contain letters or numbers', 'VALIDATION_ERROR');
    }

    const slugOwner = await mediaRepository.findBySlug(value.slug);
    if (slugOwner && Number(slugOwner.id) !== mediaId) {
      throw createHttpError(409, 'Slug is already in use', 'SLUG_EXISTS');
    }
  }

  await mediaRepository.update(mediaId, value);
  const mediaItem = await mediaRepository.findById(mediaId);
  const searchSync = await searchSyncService.syncMedia(mediaItem);

  return {
    mediaItem,
    searchSync
  };
}

async function deleteMedia(id) {
  const mediaId = validateId(id);
  const existing = await mediaRepository.findById(mediaId);

  if (!existing || existing.status === 'DELETED') {
    throw createHttpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  }

  await mediaRepository.softDelete(mediaId);
  return searchSyncService.removeMedia(mediaId);
}

module.exports = {
  listMedia,
  getMediaById,
  createMedia,
  updateMedia,
  deleteMedia
};
