// What to read next, worked out from what other people loved.
export const N = 1500;

/** How many readers loved both of any two books. The diagonal is how many loved each. */
export function unpackPairs(bytes) {
  const triangle = new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const pairs = new Float64Array(N * N);
  for (let a = 0, k = 0; a < N; a++)
    for (let b = a; b < N; b++) pairs[a * N + b] = pairs[b * N + a] = triangle[k++];
  return pairs;
}

export function unpackReaders(bytes) {
  const numbers = new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
    out = [];
  for (let i = 0; i < numbers.length; i += numbers[i] + 1)
    out.push([...numbers.subarray(i + 1, i + 1 + numbers[i])]);
  return out;
}

/** The simple way. Two books go together if more people loved both than you'd expect from how popular each is. */
export function alsoLoved(pairs) {
  const table = new Float64Array(N * N);
  for (let a = 0; a < N; a++)
    for (let b = 0; b < N; b++)
      if (a !== b) table[a * N + b] = pairs[a * N + b] / Math.sqrt(pairs[a * N + a] * pairs[b * N + b]);
  return table;
}

/** Turn a symmetric, positive table inside out, by Cholesky. */
export function invert(matrix, n) {
  const low = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i * n + j];
      for (let k = 0, x = i * n, y = j * n; k < j; k++) sum -= low[x + k] * low[y + k];
      if (i === j) {
        if (sum <= 0) throw new Error('not positive');
        low[i * n + i] = Math.sqrt(sum);
      } else low[i * n + j] = sum / low[j * n + j];
    }
  // up holds the inverse of low, turned on its side so the loops run along rows.
  const up = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    up[i * n + i] = 1 / low[i * n + i];
    for (let j = i + 1; j < n; j++) {
      let sum = 0;
      for (let k = i, x = j * n, y = i * n; k < j; k++) sum -= low[x + k] * up[y + k];
      up[i * n + j] = sum / low[j * n + j];
    }
  }
  const out = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      let sum = 0;
      for (let k = j, x = i * n, y = j * n; k < n; k++) sum += up[x + k] * up[y + k];
      out[i * n + j] = out[j * n + i] = sum;
    }
  return out;
}

/**
 * The careful way (EASE, Steck 2019). For every book, find the weights on all the others that best guess who
 * loved it. A weight can be negative: loving this makes that less likely, once the rest is known.
 */
export function weighed(pairs, caution) {
  const held = pairs.slice();
  for (let i = 0; i < N; i++) held[i * N + i] += caution;
  const inverse = invert(held, N),
    table = new Float64Array(N * N);
  for (let a = 0; a < N; a++)
    for (let b = 0; b < N; b++) if (a !== b) table[a * N + b] = -inverse[a * N + b] / inverse[b * N + b];
  return table;
}

/** Add up what each loved book says about every other. */
export function points(table, mine) {
  const sum = new Float64Array(N);
  for (const a of mine) for (let b = 0, x = a * N; b < N; b++) sum[b] += table[x + b];
  for (const a of mine) sum[a] = -Infinity;
  return sum;
}

/** Small, repeatable luck. */
export function dice(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shuffle each reader's books. The first is the one to guess, the rest are told in order. */
export const shuffled = (readers, seed = 7) => {
  const roll = dice(seed);
  return readers.map((books) => {
    const out = [...books];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  });
};

/** Hide one loved book, tell it `known` of the others, and see how often the hidden one is in the first ten. */
export function hits(table, readers, known) {
  let found = 0;
  const suggested = new Set();
  for (const [hidden, ...rest] of readers) {
    const sum = table ? points(table, rest.slice(0, known)) : popular(rest.slice(0, known));
    let ahead = 0;
    const mark = sum[hidden];
    for (let b = 0; b < N && ahead < 10; b++) if (sum[b] > mark || (sum[b] === mark && b < hidden)) ahead++;
    if (ahead < 10) found++;
    let best = -1;
    for (let b = 0; b < N; b++) if (best < 0 || sum[b] > sum[best]) best = b;
    suggested.add(best);
  }
  return { found: found / readers.length, different: suggested.size };
}

/** No taste at all: the books come sorted by how many people loved them. */
export function popular(mine) {
  const sum = Float64Array.from({ length: N }, (_, b) => -b);
  for (const a of mine) sum[a] = -Infinity;
  return sum;
}
