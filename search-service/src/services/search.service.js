const searchRepository = require('../repositories/search.repository');
const {
  validateMediaId,
  validateSearchQuery,
  validateSuggestionsQuery,
  validateIndexMediaPayload,
  validateCatalogDocument,
  validateCatalogPrune,
  validatePopularityBatch
} = require('../validators/search.validator');
const {
  normalizeDisplayText,
  normalizeSearchText,
  damerauLevenshtein,
  fuzzyThreshold,
  candidateAnchors
} = require('../utils/searchText');

const FUZZY_CANDIDATE_LIMIT = 300;

const FIELD_CONFIG = [
  ['title', 'TITLE', 160],
  ['artist_names', 'ARTIST', 155],
  ['album_name', 'ALBUM', 145],
  ['genre_names', 'GENRE', 140],
  ['description', 'DESCRIPTION', 130],
  ['searchable_text', 'SEARCHABLE_TEXT', 125]
];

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

function fieldSegments(value) {
  const normalized = normalizeSearchText(value);
  if (!normalized) return [];
  return [...new Set([normalized, ...normalized.split(' ').filter(Boolean)])];
}

function bestFieldMatch(query, originalQuery, value, field, baseScore) {
  if (!value) return null;
  const normalizedValue = normalizeSearchText(value);
  const displayValue = normalizeDisplayText(value);
  const displayQuery = normalizeDisplayText(originalQuery);
  if (displayValue === displayQuery) {
    return { searchScore: baseScore, matchType: 'EXACT', matchedField: field };
  }
  if (normalizedValue === query) {
    return { searchScore: baseScore - 10, matchType: 'NORMALIZED_EXACT', matchedField: field };
  }
  if (normalizedValue.startsWith(query)) {
    return { searchScore: baseScore - 20, matchType: 'PREFIX', matchedField: field };
  }
  if (normalizedValue.includes(query)) {
    return { searchScore: baseScore - 35, matchType: 'PARTIAL', matchedField: field };
  }

  const threshold = fuzzyThreshold(query);
  if (!threshold) return null;
  let best = null;
  for (const segment of fieldSegments(value)) {
    const distance = damerauLevenshtein(query, segment, threshold.maxDistance);
    const similarity = 1 - (distance / Math.max(query.length, segment.length));
    if (distance <= threshold.maxDistance && similarity >= threshold.minSimilarity) {
      if (!best || similarity > best.similarity) best = { distance, similarity };
    }
  }
  if (!best) return null;
  return {
    searchScore: Number((baseScore - 80 + (best.similarity * 10)).toFixed(4)),
    matchType: 'FUZZY',
    matchedField: field
  };
}

function scoreDocument(document, filters) {
  let best = null;
  for (const [column, field, baseScore] of FIELD_CONFIG) {
    const match = bestFieldMatch(
      filters.normalizedQuery,
      filters.q,
      document[column],
      field,
      baseScore
    );
    if (match && (!best || match.searchScore > best.searchScore)) best = match;
  }
  return best;
}

function stableRelevanceSort(left, right) {
  return right.searchScore - left.searchScore
    || Number(right.popularity_score) - Number(left.popularity_score)
    || new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime()
    || Number(right.id) - Number(left.id);
}

function decorate(document, match, normalizedQuery, fuzzyFallbackUsed) {
  const { searchable_text: searchableText, ...publicDocument } = document;
  return {
    ...publicDocument,
    entityType: document.source_type,
    searchScore: match.searchScore,
    matchType: match.matchType,
    matchedField: match.matchedField,
    normalizedQuery,
    fuzzyFallbackUsed
  };
}

function eligibleDocument(document) {
  return document.status === 'ACTIVE' && document.visibility === 'PUBLIC';
}

async function search(query) {
  const filters = validateSearchQuery(query);
  if (!filters.q || filters.sort !== 'relevance') {
    const [rawItems, total] = await Promise.all([
      searchRepository.searchDocuments(filters),
      searchRepository.countDocuments(filters)
    ]);
    const items = rawItems.filter(eligibleDocument)
      .map((item) => ({ ...item, entityType: item.source_type }));
    return {
      items,
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        count: items.length,
        total,
        hasMore: filters.offset + items.length < total
      },
      query: {
        original: filters.q,
        normalized: filters.normalizedQuery,
        fuzzyFallbackUsed: false
      }
    };
  }

  const windowSize = filters.offset + filters.limit;
  if (windowSize > FUZZY_CANDIDATE_LIMIT || !fuzzyThreshold(filters.normalizedQuery)) {
    const [rawItems, total] = await Promise.all([
      searchRepository.searchDocuments(filters),
      searchRepository.countDocuments(filters)
    ]);
    const items = rawItems.filter(eligibleDocument);
    return {
      items: items.map((item) => {
        const match = scoreDocument(item, filters) || {
          searchScore: Number(item.relevance_score || 0),
          matchType: 'TOKEN',
          matchedField: 'SEARCHABLE_TEXT'
        };
        return decorate(item, match, filters.normalizedQuery, false);
      }),
      pagination: {
        limit: filters.limit,
        offset: filters.offset,
        count: items.length,
        total,
        hasMore: filters.offset + items.length < total
      },
      query: {
        original: filters.q,
        normalized: filters.normalizedQuery,
        fuzzyFallbackUsed: false
      }
    };
  }

  const exactFilters = { ...filters, limit: Math.min(FUZZY_CANDIDATE_LIMIT, windowSize), offset: 0 };
  const [exactItems, exactTotal, fuzzyItems] = await Promise.all([
    searchRepository.searchDocuments(exactFilters),
    searchRepository.countDocuments(filters),
    searchRepository.fuzzyCandidates(
      filters,
      candidateAnchors(filters.normalizedQuery),
      FUZZY_CANDIDATE_LIMIT
    )
  ]);
  const exactIds = new Set(exactItems.map((item) => Number(item.id)));
  const ranked = [];
  for (const item of exactItems.filter(eligibleDocument)) {
    const match = scoreDocument(item, filters) || {
      searchScore: Number(item.relevance_score || 0),
      matchType: 'TOKEN',
      matchedField: 'SEARCHABLE_TEXT'
    };
    ranked.push(decorate(item, match, filters.normalizedQuery, false));
  }
  let fallbackMatchCount = 0;
  for (const item of fuzzyItems.filter(eligibleDocument)) {
    if (exactIds.has(Number(item.id))) continue;
    const match = scoreDocument(item, filters);
    if (match) {
      ranked.push(decorate(item, match, filters.normalizedQuery, true));
      fallbackMatchCount += 1;
    }
  }
  ranked.sort(stableRelevanceSort);
  const items = ranked.slice(filters.offset, filters.offset + filters.limit);
  return {
    items,
    pagination: {
      limit: filters.limit,
      offset: filters.offset,
      count: items.length,
      total: exactTotal + fallbackMatchCount,
      hasMore: filters.offset + items.length < exactTotal + fallbackMatchCount
    },
    query: {
      original: filters.q,
      normalized: filters.normalizedQuery,
      fuzzyFallbackUsed: items.some((item) => item.fuzzyFallbackUsed)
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

async function updatePopularity(payload) {
  const metrics = validatePopularityBatch(payload);
  const updated = await searchRepository.updatePopularityBatch(metrics);
  return {
    received: metrics.length,
    updated
  };
}

async function indexCatalog(payload) {
  const document = validateCatalogDocument(payload);
  if (document.status !== 'ACTIVE') return deleteCatalog(document.entityType, document.id);
  document.searchableText = buildSearchableText({
    ...document,
    artistNames: document.artistNames || [],
    genreNames: []
  });
  await searchRepository.upsertCatalogDocument(document);
  await searchRepository.recordIndexEvent({
    sourceType: document.entityType, sourceId: document.id,
    eventType: 'UPSERT', status: 'PROCESSED'
  });
  return searchRepository.findCatalogDocument(document.entityType, document.id);
}

async function deleteCatalog(typeValue, idValue) {
  const entityType = String(typeValue || '').toUpperCase();
  if (!['ARTIST', 'ALBUM'].includes(entityType)) {
    const error = new Error('type must be ARTIST or ALBUM');
    error.statusCode = 400; error.code = 'VALIDATION_ERROR'; throw error;
  }
  const id = validateMediaId(idValue);
  const deleted = await searchRepository.deleteCatalogDocument(entityType, id);
  await searchRepository.recordIndexEvent({
    sourceType: entityType, sourceId: id, eventType: 'DELETE', status: 'PROCESSED'
  });
  return { entityType, id, deleted };
}
async function pruneCatalog(payload) {
  const { entityType, activeIds } = validateCatalogPrune(payload);
  return {
    entityType,
    activeCount: activeIds.length,
    deleted: await searchRepository.pruneCatalogDocuments(entityType, activeIds)
  };
}

let trendingCache = null;
let trendingCacheAt = 0;

function extractTrustedUserId(headers) {
  const expected = process.env.AUTH_CONTEXT_HEADER_SECRET || 'dev_gateway_internal_secret';
  const id = Number(headers?.['x-user-id']);
  if (headers?.['x-gateway-auth'] === 'true' && headers?.['x-auth-context-secret'] === expected && Number.isSafeInteger(id) && id > 0) {
    return id;
  }
  return null;
}

async function getTrendingKeywords(limit = 8) {
  const safeLimit = Math.min(Math.max(Number(limit) || 8, 1), 20);
  if (trendingCache && trendingCache.limit === safeLimit && Date.now() - trendingCacheAt < 60 * 1000) {
    return trendingCache.items;
  }
  const items = await searchRepository.listTrendingKeywords(safeLimit);
  trendingCache = { limit: safeLimit, items };
  trendingCacheAt = Date.now();
  return items;
}

async function getSearchHistory(headers, limit = 10) {
  const userId = extractTrustedUserId(headers);
  if (!userId) return [];
  return searchRepository.listUserSearchHistory(userId, limit);
}

async function addSearchHistory(headers, rawQuery) {
  const text = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length < 1) return { recorded: false };
  const userId = extractTrustedUserId(headers);
  const normalized = text.toLowerCase();
  await searchRepository.recordSearchHistory(userId, text, normalized);
  trendingCache = null;
  return { recorded: true, keyword: text };
}

async function clearSearchHistory(headers) {
  const userId = extractTrustedUserId(headers);
  if (!userId) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  const deleted = await searchRepository.clearUserSearchHistory(userId);
  return { deleted };
}

async function deleteSearchHistoryItem(headers, idValue) {
  const userId = extractTrustedUserId(headers);
  if (!userId) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  const id = validateMediaId(idValue);
  const deleted = await searchRepository.deleteUserSearchHistoryItem(userId, id);
  return { deleted };
}

module.exports = {
  search,
  suggestions,
  indexMedia,
  deleteMedia,
  updatePopularity,
  indexCatalog,
  deleteCatalog,
  pruneCatalog,
  getTrendingKeywords,
  getSearchHistory,
  addSearchHistory,
  clearSearchHistory,
  deleteSearchHistoryItem,
  internals: {
    scoreDocument,
    stableRelevanceSort
  }
};
