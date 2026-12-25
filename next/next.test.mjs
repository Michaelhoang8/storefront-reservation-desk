import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, pack, tables, unpackTable } from './build.mjs';
import { N, hits, invert, points, popular, shuffled, unpackReaders } from './readers.mjs';
import { score } from './score.mjs';
import { arrange, choose } from './shelf.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const results = JSON.parse(read('results.json')),
  books = JSON.parse(read('data/books.json'));
const made = tables();
const test41 = shuffled(unpackReaders(readFileSync(new URL('data/test.bin', import.meta.url))));

test('the committed page is current', () =>
  assert.equal(build(made), read('index.html').replaceAll('\r\n', '\n')));

test('the score comes out the same again', () => assert.deepEqual(score(), results));

test('turning a table inside out undoes it', () => {
  const n = 40,
    a = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) a[i * n + j] = 1 / (1 + Math.abs(i - j)) + (i === j ? 1 : 0);
  const b = invert(a, n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      let sum = 0;
      for (let k = 0; k < n; k++) sum += a[i * n + k] * b[k * n + j];
      assert.ok(Math.abs(sum - (i === j ? 1 : 0)) < 1e-10);
    }
});

test('each weight in the careful table really is the best fit, with the caution counted', () => {
  // For book b, the slope of the squared error in every weight has to be nothing.
  const { pairs, careful } = made;
  for (const b of [0, 77, 1499])
    for (const a of [3, 500, 1200]) {
      let slope = results.caution * careful[a * N + b] - pairs[a * N + b];
      for (let c = 0; c < N; c++) slope += pairs[a * N + c] * careful[c * N + b];
      assert.ok(Math.abs(slope) < 1e-6, `${a} ${b} ${slope}`);
    }
});

test('the short lists in the page do about as well as the whole tables', () => {
  const light = unpackTable(pack(made.careful)),
    few = unpackTable(pack(made.simple));
  assert.ok(Math.abs(100 * hits(light, test41, 40).found - results.careful.found.at(-1)) < 1.5);
  assert.ok(Math.abs(100 * hits(few, test41, 3).found - results.simple.found[2]) < 1.5);
});

test('it never suggests a book you already have', () => {
  const mine = [5, 9, 300];
  for (const sum of [points(made.simple, mine), points(made.careful, mine), popular(mine)])
    for (const b of mine) assert.equal(sum[b], -Infinity);
});

test('the shelf holds every chosen book once, and no swap of two neighbours would improve it', () => {
  const chosen = choose(books, 92),
    loop = arrange(chosen, made.simple);
  assert.deepEqual(
    [...loop].sort((a, b) => a - b),
    chosen,
  );
  const long = (l) => l.reduce((s, b, i) => s + Math.sqrt(made.simple[b * N + l[(i + 1) % l.length]]), 0);
  for (let i = 0; i < loop.length - 1; i++) {
    const other = [...loop];
    [other[i], other[i + 1]] = [other[i + 1], other[i]];
    assert.ok(long(other) <= long(loop) + 1e-9);
  }
});
