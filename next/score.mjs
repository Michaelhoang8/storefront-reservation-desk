// Keep score on readers it never learned from: node next/score.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { alsoLoved, hits, shuffled, unpackPairs, unpackReaders, weighed } from './readers.mjs';

const data = (name) => readFileSync(new URL(`data/${name}`, import.meta.url));
export const KNOWN = [1, 2, 3, 5, 10, 20, 40];
const percent = (x) => Math.round(1000 * x) / 10;

export function score() {
  const pairs = unpackPairs(data('pairs.bin')),
    simple = alsoLoved(pairs);
  const tune = shuffled(unpackReaders(data('tune.bin'))),
    test = shuffled(unpackReaders(data('test.bin')));
  // Choose the caution, and when to switch from the simple way to the careful one, on the tuning readers.
  let best = null;
  for (const caution of [100, 300, 1000, 3000]) {
    const table = weighed(pairs, caution),
      found = KNOWN.map((n) => hits(table, tune, n).found);
    const total = found.reduce((a, b) => a + b, 0);
    console.log('caution', caution, found.map(percent).join(' '));
    if (!best || total > best.total) best = { caution, table, found, total };
  }
  const plain = KNOWN.map((n) => hits(simple, tune, n).found);
  console.log('simple', plain.map(percent).join(' '));
  const change = KNOWN.find(
    (n, i) => best.found[i] > plain[i] && best.found.slice(i).every((f, k) => f > plain[i + k]),
  );
  const line = (table) => KNOWN.map((n) => hits(table, test, n));
  const tidy = (row) => ({ found: row.map((r) => percent(r.found)), different: row.map((r) => r.different) });
  return {
    ...JSON.parse(data('about.json')),
    caution: best.caution,
    change,
    known: KNOWN,
    popular: tidy(line(null)),
    simple: tidy(line(simple)),
    careful: tidy(line(best.table)),
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1))) {
  const results = score();
  writeFileSync(new URL('results.json', import.meta.url), `${JSON.stringify(results, null, 1)}\n`);
  console.log(results);
}
