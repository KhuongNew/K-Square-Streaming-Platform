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

async function syncPopularityMetrics(metrics) {
  if (!searchClient.isSyncEnabled()) {
    return skippedResult();
  }
  const batchSize = Number(process.env.POPULARITY_SEARCH_SYNC_BATCH_SIZE || 100);
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    return {
      status: 'FAILED',
      warning: 'POPULARITY_SEARCH_SYNC_BATCH_SIZE must be between 1 and 500',
      code: 'SEARCH_SYNC_CONFIG_ERROR'
    };
  }

  try {
    let updated = 0;
    for (let offset = 0; offset < metrics.length; offset += batchSize) {
      const batch = metrics.slice(offset, offset + batchSize);
      const response = await searchClient.updatePopularityBatch(batch);
      updated += Number(response?.data?.updated || 0);
    }
    return {
      status: 'SYNCED',
      warning: null,
      sent: metrics.length,
      updated
    };
  } catch (error) {
    return failedResult('Popularity batch', 'catalog', error);
  }
}

module.exports = {
  buildMediaDocument,
  syncMedia,
  removeMedia,
  syncPopularityMetrics
};
