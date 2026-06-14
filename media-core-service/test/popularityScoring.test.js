const assert = require('node:assert/strict');
const test = require('node:test');

const {
  WINDOWS,
  rawScore,
  recencyFactor,
  trendingScore
} = require('../src/utils/popularityScoring');

test('completion and meaningful progress carry more weight than a playback start', () => {
  assert.ok(rawScore({ completions: 1 }) > rawScore({ playbackStarts: 1 }));
  assert.ok(rawScore({ meaningfulProgress: 1 }) > rawScore({ playbackStarts: 1 }));
});

test('recent activity produces a higher trending score', () => {
  const calculatedAt = '2026-06-14T12:00:00.000Z';
  const recent = {
    playbackStarts: 1,
    meaningfulProgress: 1,
    completions: 1,
    uniqueUsers: 1,
    mostRecentInteractionAt: '2026-06-14T11:00:00.000Z'
  };
  const old = {
    ...recent,
    mostRecentInteractionAt: '2026-06-08T12:00:00.000Z'
  };
  assert.ok(
    trendingScore(recent, calculatedAt, WINDOWS['7d'])
    > trendingScore(old, calculatedAt, WINDOWS['7d'])
  );
});

test('24h, 7d and 30d windows apply distinct deterministic decay', () => {
  const latest = '2026-06-14T00:00:00.000Z';
  const calculatedAt = '2026-06-14T12:00:00.000Z';
  const day = recencyFactor(latest, calculatedAt, WINDOWS['24h']);
  const week = recencyFactor(latest, calculatedAt, WINDOWS['7d']);
  const month = recencyFactor(latest, calculatedAt, WINDOWS['30d']);
  assert.ok(day < week);
  assert.ok(week < month);
  assert.equal(
    recencyFactor(latest, calculatedAt, WINDOWS['7d']),
    recencyFactor(latest, calculatedAt, WINDOWS['7d'])
  );
});

test('malformed and non-finite counters cannot produce negative or invalid scores', () => {
  assert.equal(rawScore({
    playbackStarts: -1,
    meaningfulProgress: Number.NaN,
    completions: Infinity,
    uniqueUsers: null
  }), 0);
  assert.equal(trendingScore({}, new Date(), WINDOWS['24h']), 0);
});
