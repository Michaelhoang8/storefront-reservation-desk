// Pack the page into one file that opens anywhere: node next/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { N, alsoLoved, unpackPairs, weighed } from './readers.mjs';
import { arrange, choose } from './shelf.mjs';

const at = (name) => new URL(name, import.meta.url);
const text = (name) => readFileSync(at(name), 'utf8').replaceAll('\r\n', '\n');
const base64 = (name) => readFileSync(at(name)).toString('base64');
export const LINKS = 40,
  SPINES = 92;

/** Keep each book's strongest links, and round the rest away. */
export function pack(table) {
  const to = new Uint16Array(N * LINKS),
    how = new Int16Array(N * LINKS);
  const most = table.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  for (let a = 0; a < N; a++) {
    const row = table.subarray(a * N, a * N + N);
    [...row.keys()]
      .sort((x, y) => Math.abs(row[y]) - Math.abs(row[x]) || x - y)
      .slice(0, LINKS)
      .forEach((b, k) => {
        to[a * LINKS + k] = b;
        how[a * LINKS + k] = Math.round((row[b] / most) * 32767);
      });
  }
  return { to, how, most };
}
export function unpackTable({ to, how, most }) {
  const table = new Float64Array(N * N);
  for (let k = 0; k < N * LINKS; k++) table[Math.floor(k / LINKS) * N + to[k]] = (how[k] * most) / 32767;
  return table;
}

export function tables() {
  const results = JSON.parse(text('results.json')),
    pairs = unpackPairs(readFileSync(at('data/pairs.bin')));
  return { pairs, simple: alsoLoved(pairs), careful: weighed(pairs, results.caution) };
}

export function build({ pairs, simple, careful }) {
  const results = JSON.parse(text('results.json')),
    books = JSON.parse(text('data/books.json'));
  const send = (table) => {
    const { to, how, most } = pack(table);
    return [Buffer.from(to.buffer).toString('base64'), Buffer.from(how.buffer).toString('base64'), most];
  };
  const shelf = arrange(choose(books, SPINES), simple);
  const data = {
    books,
    shelf,
    results,
    links: LINKS,
    fans: books.map((_, i) => pairs[i * N + i]),
    simple: send(simple),
    careful: send(careful),
  };
  let page = text('page/source.html');
  for (const [key, value] of Object.entries({
    '@@SHOW@@': base64('page/Abril.woff2'),
    '@@TEXT@@': base64('page/Literata.woff2'),
    '@@TALL@@': base64('page/Bebas.woff2'),
    '@@THIN@@': base64('page/Josefin.woff2'),
    '@@LEARNED@@': results.learned.toLocaleString('en-CA'),
    '@@TEST@@': results.test.toLocaleString('en-CA'),
    '@@TUNE@@': results.tune.toLocaleString('en-CA'),
    '@@DATA@@': JSON.stringify(data).replaceAll('<', '\\u003c'),
    '@@CODE@@': text('page/page.js'),
  }))
    page = page.replaceAll(key, () => value);
  return page;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1)))
  writeFileSync(at('index.html'), build(tables()));
