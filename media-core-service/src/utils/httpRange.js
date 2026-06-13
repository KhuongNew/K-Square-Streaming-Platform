function rangeError(size) {
  const error = new Error('Requested range is not satisfiable');
  error.statusCode = 416;
  error.code = 'INVALID_RANGE';
  error.details = { size };
  return error;
}

function parseRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match || (!match[1] && !match[2]) || size <= 0) {
    throw rangeError(size);
  }

  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      throw rangeError(size);
    }
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || start < 0 || start >= size || end < start) {
    throw rangeError(size);
  }
  return { start, end: Math.min(end, size - 1) };
}

module.exports = {
  parseRange
};
