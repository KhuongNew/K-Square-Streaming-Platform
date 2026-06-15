const assert = require('node:assert/strict');
const test = require('node:test');

const repository = require('../src/repositories/search.repository');
const service = require('../src/services/search.service');

const originals = {
  searchDocuments: repository.searchDocuments,
  countDocuments: repository.countDocuments,
  fuzzyCandidates: repository.fuzzyCandidates,
  updatePopularityBatch: repository.updatePopularityBatch,
  upsertCatalogDocument: repository.upsertCatalogDocument,
  findCatalogDocument: repository.findCatalogDocument,
  deleteCatalogDocument: repository.deleteCatalogDocument,
  pruneCatalogDocuments: repository.pruneCatalogDocuments,
  recordIndexEvent: repository.recordIndexEvent
};

function document(id, overrides = {}) {
  return {
    id,
    source_type: 'MEDIA',
    source_id: id,
    title: `Media ${id}`,
    slug: `media-${id}`,
    description: null,
    artist_names: null,
    album_name: null,
    genre_names: null,
    media_type: 'AUDIO',
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    access_tier: 'FREE',
    cover_url: null,
    popularity_score: 0,
    relevance_score: 0,
    searchable_text: '',
    last_indexed_at: '2026-01-01T00:00:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

function mockSearch({ exact = [], fuzzy = [], total = exact.length } = {}) {
  repository.searchDocuments = async () => exact;
  repository.countDocuments = async () => total;
  repository.fuzzyCandidates = async () => fuzzy;
}

test.afterEach(() => {
  Object.assign(repository, originals);
});

test('exact title outranks fuzzy title without fuzzy displacement', async () => {
  mockSearch({
    exact: [document(1, { title: 'Demo', relevance_score: 120 })],
    fuzzy: [document(2, { title: 'Demmo' })]
  });
  const result = await service.search({ q: 'Demo', limit: 10 });
  assert.deepEqual(result.items.map((item) => item.id), [1, 2]);
  assert.equal(result.items[0].matchType, 'EXACT');
  assert.equal(result.items[1].matchType, 'FUZZY');
  assert.equal(result.items[1].searchable_text, undefined);
});

test('exact artist and normalized title outrank fuzzy matches', async () => {
  mockSearch({
    exact: [
      document(30, { artist_names: 'Demo', relevance_score: 60 })
    ],
    fuzzy: [
      document(31, { title: 'Demmo' })
    ]
  });
  const result = await service.search({ q: 'Demo' });
  assert.deepEqual(result.items.map((item) => item.id), [30, 31]);
  assert.equal(result.items[0].matchType, 'EXACT');

  mockSearch({
    fuzzy: [
      document(32, { title: 'Đường Mưa' }),
      document(33, { title: 'Duong Muaa' })
    ]
  });
  const normalized = await service.search({ q: 'duong mua' });
  assert.deepEqual(normalized.items.map((item) => item.id), [32, 33]);
  assert.equal(normalized.items[0].matchType, 'NORMALIZED_EXACT');
});

test('matches Vietnamese text without requiring query diacritics', async () => {
  mockSearch({ fuzzy: [document(3, { title: 'Đường Mưa' })] });
  const result = await service.search({ q: 'duong mua' });
  assert.equal(result.items[0].matchType, 'NORMALIZED_EXACT');
  assert.equal(result.items[0].normalizedQuery, 'duong mua');
  assert.equal(result.items[0].fuzzyFallbackUsed, true);
});

test('supports one-character typo and adjacent transposition', async () => {
  mockSearch({ fuzzy: [document(4, { title: 'Demo' })] });
  const typo = await service.search({ q: 'Demmo' });
  assert.equal(typo.items[0].id, 4);
  assert.equal(typo.items[0].matchType, 'FUZZY');

  mockSearch({ fuzzy: [document(5, { title: 'Square' })] });
  const transposed = await service.search({ q: 'Sqaure' });
  assert.equal(transposed.items[0].id, 5);
  assert.equal(transposed.items[0].matchType, 'FUZZY');
});

test('partial title remains stronger than fuzzy artist and genre matches', async () => {
  mockSearch({
    exact: [document(6, { title: 'K Square Demo' })],
    fuzzy: [
      document(7, { artist_names: 'Demmo' }),
      document(8, { genre_names: 'Demmo' })
    ]
  });
  const result = await service.search({ q: 'demo' });
  assert.deepEqual(result.items.map((item) => item.id), [6, 7, 8]);
  assert.equal(result.items[0].matchType, 'PARTIAL');
  assert.equal(result.items[1].matchedField, 'ARTIST');
  assert.equal(result.items[2].matchedField, 'GENRE');
});

test('artist typo is matched but unrelated candidates are rejected', async () => {
  mockSearch({
    fuzzy: [
      document(9, { artist_names: 'Son Tung' }),
      document(10, { artist_names: 'Completely Different' })
    ]
  });
  const result = await service.search({ q: 'son tungg' });
  assert.deepEqual(result.items.map((item) => item.id), [9]);
  assert.equal(result.items[0].matchedField, 'ARTIST');
});

test('short queries use exact search only', async () => {
  let fuzzyCalled = false;
  repository.searchDocuments = async () => [document(11, { title: 'KS' })];
  repository.countDocuments = async () => 1;
  repository.fuzzyCandidates = async () => {
    fuzzyCalled = true;
    return [];
  };
  const result = await service.search({ q: 'ks' });
  assert.equal(fuzzyCalled, false);
  assert.equal(result.items.length, 1);
});

test('excludes unavailable candidates and preserves filters', async () => {
  let receivedFilters;
  repository.searchDocuments = async () => [];
  repository.countDocuments = async () => 0;
  repository.fuzzyCandidates = async (filters) => {
    receivedFilters = filters;
    return [
      document(12, { title: 'Demo' }),
      document(13, { title: 'Demo', status: 'DISABLED' }),
      document(14, { title: 'Demo', visibility: 'PRIVATE' })
    ];
  };
  const result = await service.search({
    q: 'Demmo',
    mediaType: 'AUDIO',
    genre: 'Pop',
    accessTier: 'FREE'
  });
  assert.deepEqual(result.items.map((item) => item.id), [12]);
  assert.equal(receivedFilters.mediaType, 'AUDIO');
  assert.equal(receivedFilters.genre, 'Pop');
  assert.equal(receivedFilters.accessTier, 'FREE');
});

test('uses deterministic updated-time and id tie-breakers', async () => {
  mockSearch({
    fuzzy: [
      document(20, { title: 'Demo', updated_at: '2026-02-01T00:00:00.000Z' }),
      document(22, { title: 'Demo', updated_at: '2026-03-01T00:00:00.000Z' }),
      document(21, { title: 'Demo', updated_at: '2026-03-01T00:00:00.000Z' })
    ]
  });
  const first = await service.search({ q: 'Demmo' });
  const second = await service.search({ q: 'Demmo' });
  assert.deepEqual(first.items.map((item) => item.id), [22, 21, 20]);
  assert.deepEqual(second.items.map((item) => item.id), [22, 21, 20]);
});

test('validates limits, long queries, blank discovery, and empty catalog', async () => {
  await assert.rejects(
    () => service.search({ q: 'demo', limit: 101 }),
    (error) => error.statusCode === 400
  );
  await assert.rejects(
    () => service.search({ q: 'x'.repeat(121) }),
    (error) => error.statusCode === 400
  );
  mockSearch();
  const discovery = await service.search({ q: '   ' });
  assert.equal(discovery.query.normalized, null);
  assert.deepEqual(discovery.items, []);
  assert.equal(discovery.pagination.total, 0);
});

test('updates real popularity metrics in a bounded idempotent batch', async () => {
  let received;
  repository.updatePopularityBatch = async (metrics) => {
    received = metrics;
    return metrics.length;
  };
  const result = await service.updatePopularity({
    metrics: [
      { mediaItemId: 1, popularityScore: 42.125 },
      { mediaItemId: 2, popularityScore: 0 }
    ]
  });
  assert.deepEqual(received, [
    { mediaItemId: 1, popularityScore: 42.125 },
    { mediaItemId: 2, popularityScore: 0 }
  ]);
  assert.deepEqual(result, { received: 2, updated: 2 });
});

test('search relevance remains stronger than popularity', async () => {
  mockSearch({
    fuzzy: [
      document(40, { title: 'Demo', popularity_score: 1 }),
      document(41, { title: 'Demmo', popularity_score: 999999 })
    ]
  });
  const result = await service.search({ q: 'Demo' });
  assert.deepEqual(result.items.map((item) => item.id), [40, 41]);
});

test('global search distinguishes MEDIA, ARTIST, and ALBUM with normalized and fuzzy ranking',async()=>{
  let filters;
  repository.searchDocuments=async(value)=>{filters=value;return[
    document(50,{source_type:'ARTIST',source_id:7,title:'Đặng Minh',relevance_score:120}),
    document(51,{source_type:'ALBUM',source_id:8,title:'Dang Minhh',relevance_score:80}),
    document(52,{source_type:'MEDIA',source_id:9,title:'Dang Minh Song',relevance_score:80})
  ];};
  repository.countDocuments=async()=>3;
  repository.fuzzyCandidates=async()=>[];
  const result=await service.search({q:'dang minh',types:'MEDIA,ARTIST,ALBUM'});
  assert.deepEqual(filters.types,['MEDIA','ARTIST','ALBUM']);
  assert.deepEqual(result.items.map((item)=>item.entityType),['ARTIST','MEDIA','ALBUM']);
  assert.equal(result.items[0].matchType,'NORMALIZED_EXACT');
});

test('catalog sync is idempotent and inactive entities are removed',async()=>{
  const upserts=[];const deletes=[];
  repository.upsertCatalogDocument=async(document)=>{upserts.push(document);return 1;};
  repository.findCatalogDocument=async(type,id)=>({source_type:type,source_id:id});
  repository.deleteCatalogDocument=async(type,id)=>{deletes.push([type,id]);return true;};
  repository.recordIndexEvent=async()=>{};
  await service.indexCatalog({entityType:'ARTIST',id:4,title:'Ca sĩ Việt',slug:'ca-si-viet',status:'ACTIVE'});
  await service.indexCatalog({entityType:'ARTIST',id:4,title:'Ca sĩ Việt',slug:'ca-si-viet',status:'ACTIVE'});
  await service.indexCatalog({entityType:'ALBUM',id:5,title:'Draft Album',slug:'draft-album',status:'DRAFT'});
  assert.equal(upserts.length,2);
  assert.deepEqual(deletes,[['ALBUM',5]]);
});

test('catalog prune removes stale documents using an authoritative active id set',async()=>{
  let received;
  repository.pruneCatalogDocuments=async(type,ids)=>{received={type,ids};return 2;};
  const result=await service.pruneCatalog({entityType:'artist',activeIds:[1,3]});
  assert.deepEqual(received,{type:'ARTIST',ids:[1,3]});
  assert.equal(result.deleted,2);
});
