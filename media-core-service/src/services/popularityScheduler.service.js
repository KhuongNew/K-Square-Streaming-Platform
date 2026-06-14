const popularityService = require('./popularity.service');

let timer = null;
let running = false;

function enabled() {
  return String(process.env.POPULARITY_AGGREGATION_ENABLED || 'false').toLowerCase() === 'true';
}

function intervalMs() {
  const value = Number(process.env.POPULARITY_AGGREGATION_INTERVAL_MS || 900000);
  if (!Number.isSafeInteger(value) || value < 60000) {
    throw new Error('POPULARITY_AGGREGATION_INTERVAL_MS must be at least 60000');
  }
  return value;
}

async function run() {
  if (running) return;
  running = true;
  try {
    const result = await popularityService.aggregate();
    console.log(
      `[popularity] aggregation ${result.status.toLowerCase()}`
      + `${result.mediaCount === undefined ? '' : ` for ${result.mediaCount} media items`}`
    );
  } catch (error) {
    console.error(`[popularity] aggregation failed: ${error.message}`);
  } finally {
    running = false;
  }
}

function start() {
  if (!enabled() || timer) return;
  const refreshMs = intervalMs();
  console.log(`[popularity] scheduler enabled with interval ${refreshMs}ms`);
  void run();
  timer = setInterval(() => void run(), refreshMs);
  timer.unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = {
  start,
  stop,
  run,
  enabled
};
