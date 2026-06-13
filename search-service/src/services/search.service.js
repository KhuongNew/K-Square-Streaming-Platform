const searchRepository = require('../repositories/search.repository');
const {
  validateMediaId,
  validateSearchQuery,
  validateSuggestionsQuery,
  validateIndexMediaPayload
} = require('../validators/search.validator');

function buildSearchableText(document) {
  return [
    document.title,
    document.description,
    ...document.artistNames,
    document.albumName,
    ...document.genreNames
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 10000);
}

async function search(query) {
  const filters = validateSearchQuery(query);
  const [items, total] = await Promise.all([
    searchRepository.searchDocuments(filters),
    searchRepository.countDocuments(filters)
  ]);

  return {
    items,
    pagination: {
      limit: filters.limit,
      offset: filters.offset,
      count: items.length,
      total,
      hasMore: filters.offset + items.length < total
    }
  };
}

async function suggestions(query) {
  const filters = validateSuggestionsQuery(query);
  return {
    suggestions: await searchRepository.listSuggestions(filters)
  };
}

async function indexMedia(payload) {
  const document = validateIndexMediaPayload(payload);
  document.searchableText = buildSearchableText(document);

  await searchRepository.upsertMediaDocument(document);
  await searchRepository.recordIndexEvent({
    sourceType: 'MEDIA',
    sourceId: document.mediaItemId,
    eventType: 'UPSERT',
    status: 'PROCESSED'
  });

  return searchRepository.findMediaDocument(document.mediaItemId);
}

async function deleteMedia(mediaIdValue) {
  const mediaItemId = validateMediaId(mediaIdValue);
  const deleted = await searchRepository.deleteMediaDocument(mediaItemId);

  await searchRepository.recordIndexEvent({
    sourceType: 'MEDIA',
    sourceId: mediaItemId,
    eventType: 'DELETE',
    status: 'PROCESSED'
  });

  return {
    mediaItemId,
    deleted,
    message: deleted
      ? 'Media search document deleted'
      : 'Media search document did not exist'
  };
}

module.exports = {
  search,
  suggestions,
  indexMedia,
  deleteMedia
};
