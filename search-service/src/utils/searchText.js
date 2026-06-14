function collapseWhitespace(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizeDisplayText(value) {
  return collapseWhitespace(
    String(value || '')
      .normalize('NFKC')
      .toLocaleLowerCase('vi')
      .replace(/[\p{P}\p{S}_-]+/gu, ' ')
  );
}

function normalizeSearchText(value) {
  return collapseWhitespace(
    String(value || '')
      .normalize('NFKD')
      .replace(/\p{M}+/gu, '')
      .replace(/[đĐ]/g, 'd')
      .toLocaleLowerCase('vi')
      .replace(/[\p{P}\p{S}_-]+/gu, ' ')
  );
}

function damerauLevenshtein(leftValue, rightValue, maximumDistance = Infinity) {
  const left = String(leftValue || '');
  const right = String(rightValue || '');
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  if (Math.abs(left.length - right.length) > maximumDistance) {
    return maximumDistance + 1;
  }

  let previousPrevious = null;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = current[0];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      let distance = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost
      );
      if (
        previousPrevious
        && leftIndex > 1
        && rightIndex > 1
        && left[leftIndex - 1] === right[rightIndex - 2]
        && left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        distance = Math.min(distance, previousPrevious[rightIndex - 2] + 1);
      }
      current[rightIndex] = distance;
      rowMinimum = Math.min(rowMinimum, distance);
    }
    if (rowMinimum > maximumDistance) return maximumDistance + 1;
    previousPrevious = previous;
    previous = current;
  }
  return previous[right.length];
}

function fuzzyThreshold(query) {
  const length = normalizeSearchText(query).length;
  if (length < 3) return null;
  if (length <= 4) return { maxDistance: 1, minSimilarity: 0.75 };
  if (length <= 8) return { maxDistance: 2, minSimilarity: 0.68 };
  return { maxDistance: 2, minSimilarity: 0.78 };
}

function candidateAnchors(query) {
  const anchors = [];
  for (const token of normalizeSearchText(query).split(' ').filter(Boolean)) {
    if (token.length < 3) continue;
    const size = token.length <= 4 ? 2 : 3;
    const grams = [];
    for (let index = 0; index <= token.length - size; index += 1) {
      grams.push(token.slice(index, index + size));
    }
    const positions = [0, Math.floor((grams.length - 1) / 2), grams.length - 1];
    positions.forEach((position) => {
      if (grams[position]) anchors.push(grams[position]);
    });
  }
  return [...new Set(anchors)].slice(0, 8);
}

module.exports = {
  normalizeDisplayText,
  normalizeSearchText,
  damerauLevenshtein,
  fuzzyThreshold,
  candidateAnchors
};
