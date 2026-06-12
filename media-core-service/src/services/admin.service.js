const repository = require('../repositories/admin.repository');
const mediaRepository = require('../repositories/media.repository');
const mediaService = require('./media.service');
const searchSyncService = require('./searchSync.service');
const validator = require('../validators/admin.validator');

function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function slugify(value) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizedSlug(value) {
  const slug = slugify(value);
  if (!slug) throw httpError(400, 'Slug must contain letters or numbers', 'VALIDATION_ERROR');
  return slug;
}

async function mediaDetail(id) {
  const mediaId = validator.validateId(id, 'mediaId');
  const item = await repository.findMedia(mediaId);
  if (!item) throw httpError(404, 'Media item not found', 'MEDIA_NOT_FOUND');
  return item;
}

async function listMedia(query) {
  const filters = validator.validateMediaList(query);
  const items = await repository.listMedia(filters);
  return { items, pagination: { limit: filters.limit, offset: filters.offset, count: items.length } };
}

async function createMedia(payload, userId) {
  const artistIds = payload.artistIds === undefined
    ? undefined
    : validator.validateMediaUpdate({ artistIds: payload.artistIds }).artistIds;
  const genreIds = payload.genreIds === undefined
    ? undefined
    : validator.validateMediaUpdate({ genreIds: payload.genreIds }).genreIds;
  const createPayload = { ...payload, createdByUserId: userId || null };
  delete createPayload.artistIds;
  delete createPayload.genreIds;

  const created = await mediaService.createMedia(createPayload);
  if (artistIds !== undefined || genreIds !== undefined) {
    await repository.updateMedia(created.mediaItem.id, { artistIds, genreIds });
  }
  const mediaItem = await repository.findMedia(created.mediaItem.id);
  const searchSync = await searchSyncService.syncMedia(mediaItem);
  return { mediaItem, searchSync };
}

async function updateMedia(id, payload) {
  const mediaId = validator.validateId(id, 'mediaId');
  await mediaDetail(mediaId);
  const values = validator.validateMediaUpdate(payload);
  if (values.slug !== undefined) values.slug = normalizedSlug(values.slug);
  if (values.slug) {
    const owner = await mediaRepository.findBySlug(values.slug);
    if (owner && Number(owner.id) !== mediaId) {
      throw httpError(409, 'Slug is already in use', 'SLUG_EXISTS');
    }
  }
  await repository.updateMedia(mediaId, values);
  const mediaItem = await repository.findMedia(mediaId);
  const searchSync = await searchSyncService.syncMedia(mediaItem);
  return { mediaItem, searchSync };
}

async function setMediaState(id, payload, field, allowed) {
  const value = validator.validateStatePayload(payload, field, allowed);
  return updateMedia(id, { [field]: value });
}

async function deleteMedia(id) {
  return {
    message: 'Media item deleted successfully',
    searchSync: await mediaService.deleteMedia(id)
  };
}

function resourceService(name, resource, validatePayload) {
  const singular = name.slice(0, -1);
  return {
    async list(query) {
      const filters = validator.validatePagination(query);
      if (name === 'albums' && query.artistId !== undefined) {
        filters.artistId = validator.validateId(query.artistId, 'artistId');
      }
      const items = await resource.list(filters);
      return { items, pagination: { limit: filters.limit, offset: filters.offset, count: items.length } };
    },
    async get(id) {
      const resourceId = validator.validateId(id, `${singular}Id`);
      const item = await resource.find(resourceId);
      if (!item) throw httpError(404, `${singular} not found`, `${singular.toUpperCase()}_NOT_FOUND`);
      return item;
    },
    async create(payload) {
      const values = validatePayload(payload, false);
      values.slug = normalizedSlug(values.slug);
      try {
        return await resource.create(values);
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          throw httpError(409, `${singular} slug or name already exists`, 'DUPLICATE_RESOURCE');
        }
        throw error;
      }
    },
    async update(id, payload) {
      const resourceId = validator.validateId(id, `${singular}Id`);
      await this.get(resourceId);
      const relatedMediaIds = await repository.listRelatedMediaIds(name, resourceId);
      const values = validatePayload(payload, true);
      if (values.slug !== undefined) values.slug = normalizedSlug(values.slug);
      try {
        const item = await resource.update(resourceId, values);
        await syncRelatedMedia(relatedMediaIds);
        return item;
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
          throw httpError(409, `${singular} slug or name already exists`, 'DUPLICATE_RESOURCE');
        }
        throw error;
      }
    },
    async remove(id) {
      const resourceId = validator.validateId(id, `${singular}Id`);
      await this.get(resourceId);
      const relatedMediaIds = await repository.listRelatedMediaIds(name, resourceId);
      await resource.remove(resourceId);
      await syncRelatedMedia(relatedMediaIds);
      return { message: `${singular} deleted successfully` };
    }
  };
}

async function syncRelatedMedia(mediaIds) {
  for (const mediaId of mediaIds) {
    const mediaItem = await repository.findMedia(mediaId);
    if (mediaItem) await searchSyncService.syncMedia(mediaItem);
  }
}

module.exports = {
  listMedia,
  createMedia,
  mediaDetail,
  updateMedia,
  setMediaState,
  deleteMedia,
  artists: resourceService('artists', repository.artists, validator.validateArtistPayload),
  albums: resourceService('albums', repository.albums, validator.validateAlbumPayload),
  genres: resourceService('genres', repository.genres, validator.validateGenrePayload),
  constants: {
    statuses: validator.STATUSES,
    visibilities: validator.VISIBILITIES,
    accessTiers: validator.ACCESS_TIERS
  }
};
