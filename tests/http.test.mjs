import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApplication } from '../server/server.mjs';

async function app(t) {
  const { server, store } = createApplication();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  return { server, store, url: `http://127.0.0.1:${server.address().port}` };
}
async function call(url, path, payload, cookie) {
  const response = await fetch(url + path, {
    method: payload ? 'POST' : 'GET',
    headers: {
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  return { response, data: await response.json() };
}

test('anonymous session cookies are HttpOnly and Strict; empty bag is private', async (t) => {
  const { url } = await app(t);
  const { response, data } = await call(url, '/api/cart');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(data.items.length, 0);
});
test('20 simultaneous last-copy reservations produce exactly one winner', async (t) => {
  const { url, store } = await app(t);
  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      call(url, '/api/cart/items', { productId: 'frankenstein', quantity: 1 }, `book_cart=${randomUUID()}`),
    ),
  );
  assert.equal(results.filter((r) => r.response.status === 200).length, 1);
  assert.equal(results.filter((r) => r.response.status === 409).length, 19);
  const row = store.db.prepare("SELECT stock,reserved FROM products WHERE id='frankenstein'").get();
  assert.equal(row.stock, 1);
  assert.equal(row.reserved, 1);
});
test('HTTP checkout ignores client-supplied prices and retries without another order', async (t) => {
  const { url, store } = await app(t);
  const cookie = `book_cart=${randomUUID()}`;
  const held = await call(
    url,
    '/api/cart/items',
    { productId: 'pride-prejudice', quantity: 2, price_cents: 1 },
    cookie,
  );
  const payload = {
    idempotencyKey: 'http-checkout-001',
    reservationIds: held.data.items.map((h) => h.id),
    cartVersion: held.data.cart_version,
    total_cents: 1,
  };
  const first = await call(url, '/api/checkout', payload, cookie);
  const retry = await call(url, '/api/checkout', payload, cookie);
  assert.equal(first.response.status, 200);
  assert.equal(first.data.total_cents, 3600);
  assert.equal(first.data.id, retry.data.id);
  assert.equal(retry.data.replayed, true);
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM orders').get().n, 1);
});
test('foreign-origin writes and non-JSON requests are blocked', async (t) => {
  const { url } = await app(t);
  const body = JSON.stringify({ productId: 'pride-prejudice', quantity: 1 });
  assert.equal(
    (
      await fetch(url + '/api/cart/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' },
        body,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + '/api/cart/items', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body,
      })
    ).status,
    415,
  );
});
test('invalid JSON and unsupported routes return structured errors', async (t) => {
  const { url } = await app(t);
  const bad = await fetch(url + '/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'invalid_json');
  assert.equal((await call(url, '/api/unknown')).response.status, 404);
});

test('a book names four others loved by the same readers, and says which the shop sells', async (t) => {
  const { url } = await app(t);
  const { data } = await call(url, '/api/also/pride-prejudice');
  assert.equal(data.also.length, 4);
  assert.equal(data.also[0].title, 'Sense and Sensibility');
  assert.ok(data.also.every((book) => book.title !== 'Pride and Prejudice'));
  const { catalog } = { catalog: (await call(url, '/api/catalog')).data.products.map((p) => p.id) };
  for (const id of catalog) {
    const { response, data: found } = await call(url, `/api/also/${id}`);
    assert.equal(response.status, 200);
    for (const book of found.also) assert.ok(book.product_id === null || catalog.includes(book.product_id));
  }
  assert.equal((await call(url, '/api/also/nothing')).response.status, 404);
});
test('the reading page is served whole and closed to the outside', async (t) => {
  const { url } = await app(t);
  const page = await fetch(`${url}/next`);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await page.text(), /<title>What next\?<\/title>/);
});
