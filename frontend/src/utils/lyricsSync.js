const DEFAULT_LOOKAHEAD_MS = 140;

export function normalizeLyricLines(data) {
  const source = data?.lines || data?.lyrics?.lines || data?.timedLyrics?.lines || [];
  if (!Array.isArray(source)) return [];

  return source
    .map((line, index) => ({
      index: line.index ?? line.line_index ?? index,
      startMs: Number(line.startMs ?? line.start_ms ?? line.start ?? 0),
      endMs: line.endMs != null ? Number(line.endMs) : (line.end_ms != null ? Number(line.end_ms) : null),
      text: String(line?.text || line?.content || line?.lyric || '').trim()
    }))
    .filter((line) => line.text)
    .sort((a, b) => a.startMs - b.startMs);
}

/**
 * Finds the active lyric line index using monotonic binary search.
 * Respects capped endMs (<=12s) so long instrumental breaks do not hold a stale line.
 */
export function findActiveLyricIndex(lines, currentMs) {
  if (!Array.isArray(lines) || lines.length === 0) return -1;
  const adjustedMs = Number(currentMs || 0) + DEFAULT_LOOKAHEAD_MS;
  if (adjustedMs < lines[0].startMs) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= adjustedMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const candidate = lines[ans];
  const nextStart = lines[ans + 1]?.startMs;
  const effectiveEnd = candidate.endMs
    ? Math.min(candidate.endMs, nextStart || candidate.endMs)
    : (nextStart || candidate.startMs + 10000);

  // If we are deep into a long instrumental break past effectiveEnd + 1.5s, return -1 so no stale line stays highlighted
  if (adjustedMs > effectiveEnd + 1500 && (!nextStart || adjustedMs < nextStart)) {
    return -1;
  }
  return ans;
}

export function formatLyricTime(ms) {
  const seconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest}`;
}
