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

function buildArtistDocument(artist) {
  return {
    entityType: 'ARTIST', id: Number(artist.id), title: artist.name,
    slug: artist.slug, description: artist.bio || null,
    artistNames: [artist.name], albumName: null,
    coverUrl: artist.avatarUrl || artist.coverUrl || null,
    status: artist.status, popularityScore: Number(artist.popularityScore || 0)
  };
}
function buildAlbumDocument(album) {
  return {
    entityType: 'ALBUM', id: Number(album.id), title: album.title,
    slug: album.slug, description: album.description || null,
    artistNames: (album.artists || []).map((artist) => artist.name),
    albumName: album.title, coverUrl: album.coverUrl || null,
    status: album.status, popularityScore: Number(album.popularityScore || 0)
  };
}
async function syncCatalog(entityType, entity) {
  if (!searchClient.isSyncEnabled()) return skippedResult();
  try {
    if (entity.status !== 'ACTIVE') {
      await searchClient.deleteCatalog(entityType, entity.id);
    } else {
      await searchClient.indexCatalog(
        entityType === 'ARTIST' ? buildArtistDocument(entity) : buildAlbumDocument(entity)
      );
    }
    return { status: 'SYNCED', warning: null };
  } catch (error) {
    return failedResult(`${entityType} index`, entity.id, error);
  }
}
async function removeCatalog(entityType, id) {
  if (!searchClient.isSyncEnabled()) return skippedResult();
  try {
    await searchClient.deleteCatalog(entityType, id);
    return { status: 'SYNCED', warning: null };
  } catch (error) {
    return failedResult(`${entityType} delete`, id, error);
  }
}
async function pruneCatalog(entityType, activeIds) {
  if (!searchClient.isSyncEnabled()) return skippedResult();
  try {
    await searchClient.pruneCatalog(entityType, activeIds);
    return { status: 'SYNCED', warning: null };
  } catch (error) {
    return failedResult(`${entityType} prune`, 'catalog', error);
  }
}

module.exports = {
  buildMediaDocument,
  syncMedia,
  removeMedia,
  syncPopularityMetrics
  ,syncArtist: (artist) => syncCatalog('ARTIST', artist)
  ,syncAlbum: (album) => syncCatalog('ALBUM', album)
  ,removeArtist: (id) => removeCatalog('ARTIST', id)
  ,removeAlbum: (id) => removeCatalog('ALBUM', id)
  ,buildArtistDocument
  ,buildAlbumDocument
  ,pruneCatalog
};
