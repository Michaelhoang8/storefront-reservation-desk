// Boil 6 million ratings down to what this needs: node next/prepare.mjs path/to/goodbooks-10k
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const from = process.argv[2],
  at = (name) => new URL(`data/${name}`, import.meta.url);
const N = 1500,
  LOVED = 4,
  ENOUGH = 41;

function* rows(text) {
  let cells = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') cell += text[++i];
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      cells.push(cell);
      cell = '';
    } else if (c === '\n') {
      cells.push(cell);
      yield cells;
      cells = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
}

// Who loved what: a four or a five counts.
const loved = new Map(),
  fans = new Map();
const text = readFileSync(path.join(from, 'ratings.csv'), 'latin1');
let count = 0;
for (let start = text.indexOf('\n') + 1; start < text.length;) {
  let end = text.indexOf('\n', start);
  if (end < 0) end = text.length;
  const [user, book, stars] = text.slice(start, end).split(',').map(Number);
  start = end + 1;
  count++;
  if (stars < LOVED) continue;
  if (!loved.has(user)) loved.set(user, []);
  loved.get(user).push(book);
  fans.set(book, (fans.get(book) ?? 0) + 1);
}
const top = [...fans]
  .sort((a, b) => b[1] - a[1] || a[0] - b[0])
  .slice(0, N)
  .map(([book]) => book);
const place = new Map(top.map((book, i) => [book, i]));

// Two readers in ten are kept back: one tenth to choose settings with, one tenth to keep score with.
const pairs = new Uint32Array(N * N),
  kept = { tune: [], test: [] };
let learned = 0;
for (const [user, books] of loved) {
  const mine = books
    .map((b) => place.get(b))
    .filter((i) => i !== undefined)
    .sort((a, b) => a - b);
  if (user % 10 < 2) {
    if (mine.length >= ENOUGH) kept[user % 10 ? 'tune' : 'test'].push([user, mine]);
    continue;
  }
  learned++;
  for (let a = 0; a < mine.length; a++) for (let b = a; b < mine.length; b++) pairs[mine[a] * N + mine[b]]++;
}
const triangle = new Uint16Array((N * (N + 1)) / 2);
for (let a = 0, k = 0; a < N; a++)
  for (let b = a; b < N; b++) {
    if (pairs[a * N + b] > 65535) throw new Error('too many readers for two bytes');
    triangle[k++] = pairs[a * N + b];
  }
writeFileSync(at('pairs.bin'), new Uint8Array(triangle.buffer));
for (const [name, readers] of Object.entries(kept)) {
  readers.sort((a, b) => a[0] - b[0]);
  writeFileSync(
    at(`${name}.bin`),
    new Uint8Array(new Uint16Array(readers.flatMap(([, books]) => [books.length, ...books])).buffer),
  );
}

const books = new Map();
for (const [id, , , , , , , authors, year, , title] of rows(
  readFileSync(path.join(from, 'books.csv'), 'utf8'),
))
  if (place.has(+id)) {
    const series = [...title.matchAll(/([^(;]+?),? #([\d.]+)[^;)]*/g)].map((m) => [m[1].trim(), +m[2]]);
    books.set(+id, [
      title
        .replace(/\s*\([^()]*#[^()]*\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim(),
      authors.split(',')[0].replace(/\s+/g, ' '),
      year ? +year : null,
      series,
    ]);
  }
writeFileSync(at('books.json'), `[\n${top.map((id) => JSON.stringify(books.get(id))).join(',\n')}\n]\n`);
writeFileSync(
  at('about.json'),
  `${JSON.stringify({ ratings: count, readers: loved.size, learned, tune: kept.tune.length, test: kept.test.length, books: N })}\n`,
);
console.log(
  count,
  'ratings',
  loved.size,
  'readers',
  learned,
  'learned from',
  kept.tune.length,
  kept.test.length,
);
