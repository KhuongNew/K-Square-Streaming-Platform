const SCORING_VERSION = 'P28_V1';
const WEIGHTS = Object.freeze({
  playbackStart: 1,
  meaningfulProgress: 2,
  completion: 4,
  uniqueUser: 3
});

const USER_CAPS = Object.freeze({
  playbackStarts: 5,
  meaningfulProgress: 4,
  completions: 3
});

const WINDOWS = Object.freeze({
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000
});

function finiteNonNegative(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function rawScore(metrics = {}) {
  return (
    finiteNonNegative(metrics.playbackStarts) * WEIGHTS.playbackStart
    + finiteNonNegative(metrics.meaningfulProgress) * WEIGHTS.meaningfulProgress
    + finiteNonNegative(metrics.completions) * WEIGHTS.completion
    + finiteNonNegative(metrics.uniqueUsers) * WEIGHTS.uniqueUser
  );
}

function recencyFactor(lastInteractionAt, calculatedAt, windowMs) {
  const latest = new Date(lastInteractionAt).getTime();
  const calculated = new Date(calculatedAt).getTime();
  if (!Number.isFinite(latest) || !Number.isFinite(calculated) || !windowMs) return 0;
  const age = Math.max(0, calculated - latest);
  return Math.max(0.25, 1 - (age / windowMs));
}

function trendingScore(metrics, calculatedAt, windowMs) {
  const score = rawScore(metrics);
  if (!score) return 0;
  return Number((score * recencyFactor(
    metrics.mostRecentInteractionAt,
    calculatedAt,
    windowMs
  )).toFixed(6));
}

module.exports = {
  SCORING_VERSION,
  WEIGHTS,
  USER_CAPS,
  WINDOWS,
  rawScore,
  recencyFactor,
  trendingScore
};
