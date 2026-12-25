// Put books on a shelf so that neighbours share readers. Nobody says what kind of book anything is.
import { N } from './readers.mjs';

/** The best-loved books, one from each series. */
export function choose(books, many) {
  const seen = new Set(),
    out = [];
  books.forEach(([, , , series], i) => {
    if (out.length >= many || series.some(([name]) => seen.has(name))) return;
    series.forEach(([name]) => seen.add(name));
    out.push(i);
  });
  return out;
}

/** A loop through all of them that keeps like beside like: nearest first, then untangle until nothing helps. */
export function arrange(chosen, table) {
  const far = (a, b) => -Math.sqrt(table[a * N + b]);
  const left = new Set(chosen.slice(1)),
    loop = [chosen[0]];
  while (left.size) {
    let best = null;
    for (const b of left) if (best === null || far(loop.at(-1), b) < far(loop.at(-1), best)) best = b;
    loop.push(best);
    left.delete(best);
  }
  const n = loop.length;
  for (let better = true; better;) {
    better = false;
    // Turn a stretch round.
    for (let i = 0; i < n - 1; i++)
      for (let j = i + 2; j < n; j++) {
        const a = loop[i],
          b = loop[i + 1],
          c = loop[j],
          d = loop[(j + 1) % n];
        if (a === d) continue;
        if (far(a, c) + far(b, d) < far(a, b) + far(c, d) - 1e-12) {
          loop.splice(i + 1, j - i, ...loop.slice(i + 1, j + 1).reverse());
          better = true;
        }
      }
    // Move one book somewhere it fits better.
    for (let i = 0; i < n; i++) {
      const at = (k) => loop[(k + n) % n],
        b = loop[i];
      const saved = far(at(i - 1), b) + far(b, at(i + 1)) - far(at(i - 1), at(i + 1));
      for (let j = 0; j < n; j++) {
        if (j === i || j === (i - 1 + n) % n) continue;
        if (far(at(j), b) + far(b, at(j + 1)) - far(at(j), at(j + 1)) < saved - 1e-12) {
          const next = at(j);
          loop.splice(i, 1);
          loop.splice(loop.indexOf(next) + 1, 0, b);
          better = true;
          break;
        }
      }
    }
  }
  return loop;
}
