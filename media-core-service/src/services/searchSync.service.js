const searchClient = require('../clients/search.client');

function buildMediaDocument(mediaItem) {
  return {
    mediaItemId: Number(mediaItem.id),
    title: mediaItem.title,
    slug: mediaItem.slug,
    description: mediaItem.description || null,
    artistNames: Array.isArray(mediaItem.artists)
      ? mediaItem.artists.map((artist) => artist.name)
      : [],
    albumName: mediaItem.album_title || null,
    genreNames: Array.isArray(mediaItem.genres)
      ? mediaItem.genres.map((genre) => genre.name)
      : [],
    mediaType: mediaItem.media_type,
    visibility: mediaItem.visibility,
    status: mediaItem.status,
    accessTier: mediaItem.access_tier,
    coverUrl: mediaItem.cover_url || null,
    popularityScore: Number(
      mediaItem.popularity_score
        ?? mediaItem.play_count
        ?? 0
    )
  };
}

function skippedResult() {
  return {
    status: 'SKIPPED',
    warning: 'Search synchronization is disabled'
  };
}

function failedResult(operation, mediaId, error) {
  const warning = `${operation} search sync failed for media ${mediaId}: ${error.message}`;
  console.warn(`[search-sync] ${warning}`);
  return {
    status: 'FAILED',
    warning,
    code: error.code || 'SEARCH_SYNC_FAILED'
  };
}

async function syncMedia(mediaItem) {
  if (!searchClient.isSyncEnabled()) {
    return skippedResult();
  }

  if (mediaItem.status !== 'ACTIVE' || mediaItem.visibility !== 'PUBLIC') {
    return removeMedia(mediaItem.id);
  }

  try {
    await searchClient.indexMedia(buildMediaDocument(mediaItem));
    return {
      status: 'SYNCED',
      warning: null
    };
  } catch (error) {
    return failedResult('Index', mediaItem.id, error);
  }
}

async function removeMedia(mediaId) {
  if (!searchClient.isSyncEnabled()) {
    return skippedResult();
  }

  try {
    await searchClient.deleteMedia(mediaId);
    return {
      status: 'SYNCED',
      warning: null
    };
  } catch (error) {
    return failedResult('Delete', mediaId, error);
  }
}

module.exports = {
  buildMediaDocument,
  syncMedia,
  removeMedia
};
