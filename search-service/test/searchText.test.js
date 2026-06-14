const assert = require('node:assert/strict');
const test = require('node:test');

const {
  normalizeSearchText,
  damerauLevenshtein,
  fuzzyThreshold,
  candidateAnchors
} = require('../src/utils/searchText');

test('normalizes Vietnamese accents, punctuation, separators, and whitespace', () => {
  assert.equal(normalizeSearchText('  Đường-Mưa__Nhẹ!  '), 'duong mua nhe');
});

test('Damerau-Levenshtein supports one edit and adjacent transposition', () => {
  assert.equal(damerauLevenshtein('demo', 'demmo', 2), 1);
  assert.equal(damerauLevenshtein('square', 'sqaure', 2), 1);
});

test('short queries disable fuzzy matching and longer queries remain bounded', () => {
  assert.equal(fuzzyThreshold('ks'), null);
  assert.deepEqual(fuzzyThreshold('demo'), { maxDistance: 1, minSimilarity: 0.75 });
  assert.ok(candidateAnchors('demmo artist').length <= 8);
});
