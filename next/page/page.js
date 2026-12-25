const $ = (id) => document.getElementById(id);
const { books, shelf, results, links, fans } = DATA,
  COUNT = books.length;
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
const open = ([to, how, most]) => ({ to: new Uint16Array(bytes(to)), how: new Int16Array(bytes(how)), most });
const tables = { simple: open(DATA.simple), careful: open(DATA.careful) };
const safe = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cut = books.map(([name]) => name.split(/: | \(/)[0]),
  first = new Map();
cut.forEach((name, i) => first.has(name) || first.set(name, i));
const short = (i) => (first.get(cut[i]) === i ? cut[i] : books[i][0]);
const titled = (name) => books.findIndex((b) => b[0] === name);

// ---- how a book looks ----
const seat = new Map(shelf.map((b, k) => [b, k]));
const link = (kind, a, b) => {
  const { to, how, most } = tables[kind];
  for (let k = a * links; k < a * links + links; k++) if (to[k] === b) return (how[k] * most) / 32767;
  return 0;
};
/** A book that isn't on the shelf takes its colour from the one it has most readers in common with. */
function place(b) {
  if (!seat.has(b)) {
    let best = 0,
      near = b % shelf.length;
    for (const s of shelf) {
      const x = Math.max(link('simple', b, s), link('simple', s, b));
      if (x > best) [best, near] = [x, seat.get(s)];
    }
    seat.set(b, near);
  }
  return seat.get(b);
}
const FACES = ['Abril', 'Bebas', 'Literata', 'Josefin'],
  SCALE = { Abril: 1, Bebas: 1.22, Literata: 0.96, Josefin: 1.08 };
function look(b) {
  const hue = Math.round((place(b) / shelf.length) * 360 + 28) % 360,
    dark = (b * 7) % 5 < 3;
  const light = dark ? 0.5 + ((b * 13) % 4) * 0.035 : 0.8 + ((b * 11) % 3) * 0.035;
  return {
    c: `oklch(${light.toFixed(3)} ${dark ? 0.19 : 0.15} ${hue})`,
    t: dark ? '#fff' : `oklch(0.25 0.09 ${hue})`,
    face: FACES[(b * 5 + (b >> 3)) % 4],
  };
}
const css = ({ c, t, face }) =>
  `--c:${c};--t:${t};font-family:${face};${face === 'Josefin' || face === 'Literata' ? 'font-weight:700;' : 'font-weight:400;'}`;

// ---- choosing ----
let mine = ['Dune', 'Matilda', 'The Hobbit'].map(titled),
  not = new Set(),
  way = 'auto',
  skip = true;

const inSeries = (b) => books[b][3].map(([name]) => name.replace(/^The /, ''));
function suggest() {
  const kind = way === 'auto' ? (mine.length < results.change ? 'simple' : 'careful') : way;
  const { to, how, most } = tables[kind],
    sum = new Float64Array(COUNT),
    from = Array.from({ length: COUNT }, () => []);
  for (const a of mine)
    for (let k = a * links; k < a * links + links; k++) {
      const add = (how[k] * most) / 32767;
      sum[to[k]] += add;
      if (add > 0) from[to[k]].push([add, a]);
    }
  const begun = new Set(mine.flatMap(inSeries)),
    out = [];
  for (const b of [...sum.keys()].sort((x, y) => sum[y] - sum[x] || x - y)) {
    if (out.length === 5 || sum[b] <= 0) break;
    if (mine.includes(b) || not.has(b)) continue;
    const series = inSeries(b);
    if (skip && series.some((s) => begun.has(s))) continue;
    series.forEach((s) => skip && begun.add(s));
    out.push([
      b,
      from[b]
        .sort((x, y) => y[0] - x[0])
        .slice(0, 2)
        .map(([, a]) => a),
    ]);
  }
  return { out, kind };
}

function draw() {
  const { out, kind } = suggest(),
    tips = new Set(out.map(([b]) => b));
  document.querySelectorAll('.spine').forEach((s) => {
    const b = +s.dataset.b;
    s.setAttribute('aria-pressed', mine.includes(b));
    s.classList.toggle('tip', tips.has(b));
  });
  $('count').textContent = mine.length
    ? `You loved ${mine.length === 1 ? 'one' : mine.length}`
    : 'Nothing yet';
  $('hint').textContent = mine.length ? 'Press one to put it back.' : 'Pull a book off the shelf to start.';
  $('pile').innerHTML = mine
    .map(
      (b, k) =>
        `<button data-back="${b}" style="${css(look(b))}--long:${88 + ((b * 17) % 13)}%;margin-left:${(k * 5) % 9}px" aria-label="Put back ${safe(books[b][0])}">${safe(short(b))}</button>`,
    )
    .join('');
  $('next').innerHTML =
    out
      .map(([b, why]) => {
        const style = look(b),
          long = short(b),
          widest = Math.max(...long.split(/[ -]/).map((w) => w.length));
        const size = Math.min(34, 212 / widest, 210 / Math.sqrt(long.length + 6)) * SCALE[style.face];
        return `<li><div class="cover" style="${css(style)}--s:${(size / 1.32).toFixed(1)}cqw" lang="en"><b>${safe(long)}</b><span>${safe(books[b][1])}</span></div>
      <p class="why">Because you loved ${why.map((a) => safe(short(a))).join(' and ')}.</p>
      <div class="do"><button data-love="${b}">Loved it</button><button data-no="${b}">Not for me</button></div></li>`;
      })
      .join('') || `<li style="grid-column:1/-1"><h3>Your next book will turn up here.</h3></li>`;
  $('flip').innerHTML =
    `<span>Work it out by</span>` +
    [
      ['auto', 'Whichever is better'],
      ['simple', 'Readers in common'],
      ['careful', 'Weighing it all up'],
    ]
      .map(([id, name]) => `<button data-way="${id}" aria-pressed="${way === id}">${name}</button>`)
      .join('') +
    (way === 'auto'
      ? `<span>Now: ${kind === 'simple' ? 'readers in common' : 'weighing it all up'}</span>`
      : '');
}

const toggle = (b) => {
  mine = mine.includes(b) ? mine.filter((x) => x !== b) : [...mine, b];
  draw();
};

const most = Math.max(...shelf.map((b) => Math.sqrt(fans[b])));
const rank = [...shelf].sort((a, b) => fans[b] - fans[a]);
$('shelf').innerHTML = shelf
  .map((b) => {
    const style = look(b),
      name = short(b),
      long = name.length > 24,
      tall = (long ? 176 : 158) + ((b * 29) % (long ? 24 : 42)),
      banded = !long && (b * 3) % 7 < 3;
    const wide = Math.max(long ? 27 : 0, Math.round(15 + 19 * (Math.sqrt(fans[b]) / most) ** 1.4));
    const size =
      Math.min(
        wide * (long ? 0.42 : 0.66),
        (tall - (banded ? 62 : 26)) / ((long ? name.length / 1.7 : name.length) * 0.55),
      ) * SCALE[style.face];
    return `<button class="spine${banded ? ' b' : ''}${long ? ' long' : ''}${rank.indexOf(b) < 34 ? ' keep' : ''}" data-b="${b}" aria-pressed="false" aria-label="${safe(books[b][0])}, ${safe(books[b][1])}" title="${safe(books[b][0])}, ${safe(books[b][1])}" style="${css(style)}--w:${wide};--h:${tall}px;--s:${size.toFixed(1)}px"><i>${safe(name)}</i></button>`;
  })
  .join('');

// ---- finding ----
const plain = (s) =>
  s
    .normalize('NFD')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .toLowerCase();
const names = books.map((b) => plain(`${b[0]} ${b[1]}`));
const found = () => {
  const words = plain($('search').value).split(' ').filter(Boolean),
    out = [];
  if (words.length)
    for (let b = 0; b < COUNT && out.length < 6; b++)
      if (!mine.includes(b) && words.every((w) => names[b].includes(w))) out.push(b);
  $('found').innerHTML =
    out
      .map(
        (b) => `<li><button data-pick="${b}"><b>${safe(books[b][0])}</b>, ${safe(books[b][1])}</button></li>`,
      )
      .join('') || (words.length ? '<li style="padding:8px 14px">Not one of the 1,500</li>' : '');
};
$('search').addEventListener('input', found);
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('found').querySelector('button')?.click();
  if (e.key === 'Escape') {
    $('search').value = '';
    found();
  }
});

document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return e.target.closest('#find') || ($('found').innerHTML = '');
  const { b, back, love, no, way: chosen, pick } = button.dataset;
  if (b) toggle(+b);
  if (back) {
    toggle(+back);
    ($('pile').querySelector('button') ?? $('search')).focus();
  }
  if (love) {
    toggle(+love);
    $('next').querySelector('button')?.focus();
  }
  if (no) {
    not.add(+no);
    draw();
    $('next').querySelector('button')?.focus();
  }
  if (chosen) {
    way = chosen;
    draw();
    document.querySelector(`[data-way=${chosen}]`).focus();
  }
  if (pick) {
    $('search').value = '';
    found();
    toggle(+pick);
    $('search').focus();
  }
});
$('series').addEventListener('change', (e) => {
  skip = e.target.checked;
  draw();
});

// ---- the score ----
const narrow = matchMedia('(max-width: 700px)');
const last = results.known.length - 1,
  best = results.careful.found[last];
$('big').textContent = `One book hidden among 1,500, found in ten guesses ${Math.round(best)}% of the time`;
$('small').textContent =
  `That's once it knows ${results.known[last]} other books the person loved. A bestseller list manages ${Math.round(results.popular.found[last])}%, and picking blindly would manage less than 1%.`;
function chart() {
  const wide = narrow.matches ? 330 : 830,
    right = 70 + wide;
  $('chart').setAttribute('viewBox', `0 0 ${right + (narrow.matches ? 212 : 300)} 470`);
  const x = (n) => 70 + (Math.log(n) / Math.log(40)) * wide,
    y = (f) => 400 - f * 12.6;
  const line = (row, colour, name, nudge = 0) =>
    `<path d="M${row.map((f, k) => `${x(results.known[k]).toFixed(1)} ${y(f).toFixed(1)}`).join('L')}" fill="none" stroke="${colour}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>` +
    row
      .map(
        (f, k) =>
          `<circle cx="${x(results.known[k])}" cy="${y(f)}" r="8" fill="${colour}"><title>${name}: ${f}%</title></circle>`,
      )
      .join('') +
    `<text x="${x(40) + 22}" y="${y(row[last]) + 6 + nudge}">${name}, ${Math.round(row[last])}%</text>`.replace(
      ', ',
      narrow.matches ? ' ' : ', ',
    );
  $('chart').innerHTML =
    [0, 10, 20, 30]
      .map(
        (f) =>
          `<path d="M70 ${y(f)}H${right}" stroke="#17151f" stroke-opacity=".22" stroke-width="2"/><text x="56" y="${y(f) + 6}" text-anchor="end">${f}%</text>`,
      )
      .join('') +
    results.known
      .filter((n) => wide > 400 || n !== 3)
      .map((n) => `<text x="${x(n)}" y="432" text-anchor="middle">${n}</text>`)
      .join('') +
    `<text x="${70 + wide / 2}" y="464" text-anchor="middle">Books it knows they loved</text>` +
    line(results.popular.found, '#8d7a00', 'Bestsellers') +
    line(results.simple.found, '#2b52e0', 'In common') +
    line(results.careful.found, '#e3002c', 'Weighed up');
  $('chart').setAttribute(
    'aria-label',
    `How often the hidden book is in the first ten guesses. With 1, 3, 10 and 40 books known: readers in common ${[0, 2, 4, 6].map((k) => results.simple.found[k]).join(', ')} percent; weighing it all up ${[0, 2, 4, 6].map((k) => results.careful.found[k]).join(', ')} percent; bestsellers ${results.popular.found[0]} to ${results.popular.found[last]} percent.`,
  );
}
chart();
narrow.addEventListener('change', chart);

// ---- one book's pull on the others ----
$('one').innerHTML = [...shelf]
  .sort((a, b) => short(a).localeCompare(short(b)))
  .map((b) => `<option value="${b}">${safe(short(b))}</option>`)
  .join('');
$('one').value = titled('Twilight');
function pull() {
  const b = +$('one').value,
    { to, how } = tables.careful,
    all = [];
  for (let k = b * links; k < b * links + links; k++) all.push([to[k], how[k]]);
  const top = Math.max(...all.map(([, w]) => w));
  const list = (rows) =>
    rows
      .map(
        ([a, w]) =>
          `<li><span>${safe(short(a))}</span><i style="width:${Math.max(2, Math.min(100, (100 * Math.abs(w)) / top))}%"></i></li>`,
      )
      .join('') || '<li>Nothing much</li>';
  $('more').innerHTML = list(
    all
      .filter(([, w]) => w > 0)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 6),
  );
  $('less').innerHTML = list(
    all
      .filter(([, w]) => w < 0)
      .sort((x, y) => x[1] - y[1])
      .slice(0, 6),
  );
}
$('one').addEventListener('change', pull);
pull();
draw();
