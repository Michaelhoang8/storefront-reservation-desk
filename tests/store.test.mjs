import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Store } from '../server/store.mjs';

const catalog = [
  {
    id: 'one',
    title: 'One',
    author: 'A',
    first_publish_year: 1900,
    source_url: 'https://example.com/one',
    category: 'Test',
    color: 'blue',
    price_cents: 1800,
    stock: 4,
    currency: 'CAD',
  },
  {
    id: 'last',
    title: 'Last',
    author: 'B',
    first_publish_year: 1901,
    source_url: 'https://example.com/last',
    category: 'Test',
    color: 'red',
    price_cents: 2200,
    stock: 1,
    currency: 'CAD',
  },
];
function setup(t) {
  let now = 1000000;
  const store = new Store(':memory:', catalog, { clock: () => now, holdMs: 3000 });
  t.after(() => store.close());
  return { store, cart: randomUUID(), other: randomUUID(), advance: (ms) => (now += ms) };
}
const checkout = (store, cart, key, view) =>
  store.checkout(
    cart,
    key,
    view.items.map((h) => h.id),
    view.cart_version,
  );

test('catalog rejects invalid monetary and stock fixtures', () => {
  for (const patch of [
    { price_cents: 1.5 },
    { price_cents: NaN },
    { price_cents: 0 },
    { price_cents: Number.MAX_SAFE_INTEGER + 1 },
    { stock: -1 },
    { currency: 'USD' },
  ])
    assert.throws(() => new Store(':memory:', [{ ...catalog[0], ...patch }]), /Invalid catalog/);
});
test('reserving decrements available stock and computes integer line totals', (t) => {
  const { store, cart } = setup(t);
  const view = store.reserve(cart, 'one', 2);
  assert.equal(view.total_cents, 3600);
  assert.equal(store.catalog()[0].available, 2);
  assert.equal(view.items.length, 1);
});
test('same quantity is idempotent and never extends the hold', (t) => {
  const { store, cart, advance } = setup(t);
  const first = store.reserve(cart, 'one', 2);
  advance(1200);
  const second = store.reserve(cart, 'one', 2);
  assert.equal(second.items[0].id, first.items[0].id);
  assert.equal(second.items[0].expires_at, first.items[0].expires_at);
  assert.equal(store.catalog()[0].available, 2);
});
test('quantity updates reserve only the delta and retain expiry', (t) => {
  const { store, cart } = setup(t);
  const first = store.reserve(cart, 'one', 1);
  const next = store.reserve(cart, 'one', 3);
  assert.equal(next.items[0].id, first.items[0].id);
  assert.equal(store.catalog()[0].available, 1);
  assert.equal(next.total_cents, 5400);
  store.reserve(cart, 'one', 1);
  assert.equal(store.catalog()[0].available, 3);
});
test('invalid quantities cannot alter inventory', (t) => {
  const { store, cart } = setup(t);
  for (const q of [0, -1, 6, 1.5, '2', true, null, Infinity])
    assert.throws(
      () => store.reserve(cart, 'one', q),
      (e) => e.code === 'invalid_quantity',
    );
  assert.equal(store.catalog()[0].available, 4);
});
test('out-of-stock update preserves an existing hold', (t) => {
  const { store, cart, other } = setup(t);
  store.reserve(cart, 'one', 2);
  store.reserve(other, 'one', 2);
  assert.throws(
    () => store.reserve(cart, 'one', 3),
    (e) => e.status === 409,
  );
  assert.equal(store.cart(cart).items[0].quantity, 2);
  assert.equal(store.catalog()[0].available, 0);
});
test('a last-copy hold excludes another anonymous cart', (t) => {
  const { store, cart, other } = setup(t);
  store.reserve(cart, 'last', 1);
  assert.throws(
    () => store.reserve(other, 'last', 1),
    (e) => e.code === 'out_of_stock',
  );
  assert.equal(store.cart(other).items.length, 0);
});
test('holds release at the exact expiry boundary', (t) => {
  const { store, cart, other, advance } = setup(t);
  const held = store.reserve(cart, 'last', 1);
  advance(2999);
  assert.equal(store.catalog()[1].available, 0);
  advance(1);
  assert.equal(store.catalog()[1].available, 1);
  assert.equal(store.cart(cart).items.length, 0);
  assert.throws(
    () => checkout(store, cart, 'checkout-old', held),
    (e) => e.code === 'hold_expired',
  );
  assert.equal(store.reserve(other, 'last', 1).items.length, 1);
});
test('release is idempotent and cannot release another cart', (t) => {
  const { store, cart, other } = setup(t);
  store.reserve(cart, 'last', 1);
  store.release(other, 'last');
  assert.equal(store.catalog()[1].available, 0);
  store.release(cart, 'last');
  store.release(cart, 'last');
  assert.equal(store.catalog()[1].available, 1);
});
test('released hold cannot be checked out', (t) => {
  const { store, cart } = setup(t);
  const held = store.reserve(cart, 'last', 1);
  store.release(cart, 'last');
  assert.throws(
    () => checkout(store, cart, 'release-check', held),
    (e) => e.code === 'hold_expired',
  );
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM orders').get().n, 0);
});
test('checkout snapshots server prices and deducts stock once', (t) => {
  const { store, cart } = setup(t);
  store.reserve(cart, 'one', 2);
  const view = store.reserve(cart, 'last', 1);
  const order = checkout(store, cart, 'checkout-001', view);
  assert.equal(order.total_cents, 5800);
  assert.deepEqual(
    order.items.map((i) => i.line_total_cents),
    [3600, 2200],
  );
  assert.equal(store.catalog()[0].available, 2);
  assert.equal(store.catalog()[1].available, 0);
  assert.equal(store.cart(cart).items.length, 0);
  assert.equal(order.payment_status, 'not_collected_demo');
});
test('same checkout key and payload returns the same order', (t) => {
  const { store, cart } = setup(t);
  const view = store.reserve(cart, 'one', 2);
  const first = checkout(store, cart, 'retry-key-001', view);
  const replay = checkout(store, cart, 'retry-key-001', view);
  assert.equal(first.id, replay.id);
  assert.equal(replay.replayed, true);
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM orders').get().n, 1);
  assert.equal(store.catalog()[0].available, 2);
});
test('same key with different payload is a conflict', (t) => {
  const { store, cart } = setup(t);
  const first = store.reserve(cart, 'one', 1);
  checkout(store, cart, 'shared-key-001', first);
  const second = store.reserve(cart, 'last', 1);
  assert.throws(
    () => checkout(store, cart, 'shared-key-001', second),
    (e) => e.code === 'idempotency_conflict',
  );
  assert.equal(store.cart(cart).items.length, 1);
});
test('checkout keys are scoped to the anonymous cart', (t) => {
  const { store, cart, other } = setup(t);
  const a = store.reserve(cart, 'one', 1),
    b = store.reserve(other, 'one', 1);
  assert.notEqual(
    checkout(store, cart, 'same-user-key', a).id,
    checkout(store, other, 'same-user-key', b).id,
  );
});
test('quantity changes invalidate a previously reviewed cart', (t) => {
  const { store, cart } = setup(t);
  const before = store.reserve(cart, 'one', 1);
  store.reserve(cart, 'one', 2);
  assert.throws(
    () => checkout(store, cart, 'version-check', before),
    (e) => e.code === 'cart_changed',
  );
  assert.equal(store.cart(cart).total_cents, 3600);
});
test('added holds invalidate a previously reviewed cart', (t) => {
  const { store, cart } = setup(t);
  const before = store.reserve(cart, 'one', 1);
  store.reserve(cart, 'last', 1);
  assert.throws(
    () => checkout(store, cart, 'set-check-001', before),
    (e) => e.code === 'cart_changed',
  );
  assert.equal(store.cart(cart).items.length, 2);
});
test('checkout cannot use foreign hold or reveal another order', (t) => {
  const { store, cart, other } = setup(t);
  const held = store.reserve(cart, 'one', 1);
  assert.throws(
    () => checkout(store, other, 'foreign-hold', held),
    (e) => e.status === 409,
  );
  const order = checkout(store, cart, 'own-order-key', held);
  assert.throws(
    () => store.order(other, order.id),
    (e) => e.status === 404,
  );
});
test('duplicate holds, missing version and invalid keys are rejected', (t) => {
  const { store, cart } = setup(t);
  const view = store.reserve(cart, 'one', 1);
  for (const key of ['', null, 'a', 'unsafe/key'])
    assert.throws(
      () => checkout(store, cart, key, view),
      (e) => e.code === 'invalid_key',
    );
  assert.throws(
    () => store.checkout(cart, 'duplicate-key', [view.items[0].id, view.items[0].id], view.cart_version),
    (e) => e.code === 'invalid_reservations',
  );
  assert.throws(
    () => store.checkout(cart, 'version-missing', [view.items[0].id]),
    (e) => e.code === 'invalid_version',
  );
});
test('failed checkout does not consume the idempotency key', (t) => {
  const { store, cart } = setup(t);
  const before = store.reserve(cart, 'one', 1);
  store.reserve(cart, 'one', 2);
  assert.throws(() => checkout(store, cart, 'retry-after-fix', before));
  const order = checkout(store, cart, 'retry-after-fix', store.cart(cart));
  assert.equal(order.total_cents, 3600);
});
