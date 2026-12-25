import { readFileSync } from 'node:fs';
import { N, alsoLoved, points, unpackPairs } from '../next/readers.mjs';

const at = (name) => new URL(`../next/data/${name}`, import.meta.url);
const books = JSON.parse(readFileSync(at('books.json'), 'utf8'));
// The shop's own titles, by where they stand in the readers' list of 1,500.
const IN_LIST = {
  'pride-prejudice': 'Pride and Prejudice',
  frankenstein: 'Frankenstein',
  'moby-dick': 'Moby-Dick',
  'alice-wonderland': "Alice's Adventures in Wonderland",
  'dorian-gray': 'The Picture of Dorian Gray',
  'little-women': 'Little Women',
  'great-expectations': 'Great Expectations',
  'sherlock-holmes': 'The Adventures of Sherlock Holmes',
};
const place = new Map(
  Object.entries(IN_LIST).map(([id, name]) => [id, books.findIndex(([title]) => title.startsWith(name))]),
);
const shop = new Map([...place].map(([id, i]) => [i, id]));
let table = null;

/** The four books most often loved by people who loved this one, and which of them the shop sells. */
export function alsoLovedWith(id) {
  if (!place.has(id)) return null;
  table ??= alsoLoved(unpackPairs(readFileSync(at('pairs.bin'))));
  const sum = points(table, [place.get(id)]);
  return Array.from({ length: N }, (_, b) => b)
    .sort((a, b) => sum[b] - sum[a])
    .slice(0, 4)
    .map((b) => ({
      title: books[b][0].split(/[:;] /)[0],
      author: books[b][1],
      product_id: shop.get(b) ?? null,
    }));
}
