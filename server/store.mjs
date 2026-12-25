import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';

export class StoreError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, message, status) => {
  throw new StoreError(code, message, status);
};
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const identifier = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);

export class Store {
  constructor(path, catalog, { clock = Date.now, holdMs = 180000 } = {}) {
    if (!integer(holdMs, 1000, 3600000)) throw new Error('holdMs must be 1000–3600000');
    for (const p of catalog) {
      if (
        !identifier(p.id) ||
        !integer(p.price_cents, 1, 1000000) ||
        !integer(p.stock, 0, 100000) ||
        p.currency !== 'CAD'
      )
        throw new Error('Invalid catalog price, stock, identifier or currency');
    }
    this.clock = clock;
    this.holdMs = holdMs;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,title TEXT NOT NULL,author TEXT NOT NULL,first_publish_year INTEGER,
        source_url TEXT NOT NULL,category TEXT NOT NULL,color TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK(price_cents>0),stock INTEGER NOT NULL CHECK(stock>=0),
        reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=stock));
      CREATE TABLE IF NOT EXISTS holds (
        id TEXT PRIMARY KEY,cart_id TEXT NOT NULL,product_id TEXT NOT NULL REFERENCES products(id),
        quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 5),expires_at INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('active','released','expired','consumed')));
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_product_hold ON holds(cart_id,product_id) WHERE state='active';
      CREATE INDEX IF NOT EXISTS hold_expiry ON holds(state,expires_at);
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,cart_id TEXT NOT NULL,created_at INTEGER NOT NULL,
        total_cents INTEGER NOT NULL CHECK(total_cents>0),items_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS checkout_keys (
        cart_id TEXT NOT NULL,key TEXT NOT NULL,request_hash TEXT NOT NULL,order_id TEXT NOT NULL REFERENCES orders(id),
        PRIMARY KEY(cart_id,key));
      CREATE TABLE IF NOT EXISTS inventory_events (
        id INTEGER PRIMARY KEY,occurred_at INTEGER NOT NULL,product_id TEXT NOT NULL,
        kind TEXT NOT NULL,quantity INTEGER NOT NULL,reference_id TEXT NOT NULL);
    `);
    this.transaction(() => {
      const insert = this.db.prepare(
        'INSERT OR IGNORE INTO products(id,title,author,first_publish_year,source_url,category,color,price_cents,stock) VALUES (?,?,?,?,?,?,?,?,?)',
      );
      for (const p of catalog) {
        insert.run(
          p.id,
          p.title,
          p.author,
          p.first_publish_year,
          p.source_url,
          p.category,
          p.color,
          p.price_cents,
          p.stock,
        );
      }
    });
  }
  close() {
    this.db.close();
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  validateCart(cartId) {
    if (typeof cartId !== 'string' || !/^[a-f0-9-]{36}$/.test(cartId))
      fail('invalid_cart', 'Invalid anonymous cart');
  }
  event(productId, kind, quantity, reference) {
    this.db
      .prepare(
        'INSERT INTO inventory_events(occurred_at,product_id,kind,quantity,reference_id) VALUES (?,?,?,?,?)',
      )
      .run(this.clock(), productId, kind, quantity, reference);
  }
  expire() {
    const expired = this.db
      .prepare("SELECT * FROM holds WHERE state='active' AND expires_at<=?")
      .all(this.clock());
    for (const hold of expired) {
      this.db
        .prepare('UPDATE products SET reserved=reserved-? WHERE id=?')
        .run(hold.quantity, hold.product_id);
      this.db.prepare("UPDATE holds SET state='expired' WHERE id=?").run(hold.id);
      this.event(hold.product_id, 'expired', hold.quantity, hold.id);
    }
    return expired.length;
  }
  catalog() {
    return this.transaction(() => {
      this.expire();
      return this.db
        .prepare(
          'SELECT id,title,author,first_publish_year,source_url,category,color,price_cents,stock-reserved AS available FROM products ORDER BY rowid',
        )
        .all()
        .map((p) => ({ ...p, currency: 'CAD' }));
    });
  }
  cartRows(cartId) {
    return this.db
      .prepare(
        "SELECT h.id,h.product_id,h.quantity,h.expires_at,p.title,p.author,p.color,p.price_cents FROM holds h JOIN products p ON p.id=h.product_id WHERE h.cart_id=? AND h.state='active' ORDER BY h.rowid",
      )
      .all(cartId);
  }
  cartVersion(items) {
    return createHash('sha256')
      .update(
        JSON.stringify(
          items.map((h) => [h.id, h.quantity, h.price_cents]).sort((a, b) => a[0].localeCompare(b[0])),
        ),
      )
      .digest('hex');
  }
  cartResult(cartId) {
    const items = this.cartRows(cartId);
    return {
      items,
      total_cents: items.reduce((sum, item) => sum + item.price_cents * item.quantity, 0),
      currency: 'CAD',
      server_now: this.clock(),
      hold_ms: this.holdMs,
      cart_version: this.cartVersion(items),
    };
  }
  cart(cartId) {
    this.validateCart(cartId);
    return this.transaction(() => {
      this.expire();
      return this.cartResult(cartId);
    });
  }
  reserve(cartId, productId, quantity) {
    this.validateCart(cartId);
    if (!identifier(productId) || !integer(quantity, 1, 5))
      fail('invalid_quantity', 'Choose a whole quantity from 1 to 5.');
    return this.transaction(() => {
      this.expire();
      const product = this.db.prepare('SELECT * FROM products WHERE id=?').get(productId);
      if (!product) fail('not_found', 'Book not found.', 404);
      const existing = this.db
        .prepare("SELECT * FROM holds WHERE cart_id=? AND product_id=? AND state='active'")
        .get(cartId, productId);
      const delta = quantity - (existing?.quantity ?? 0);
      const updated = this.db
        .prepare('UPDATE products SET reserved=reserved+? WHERE id=? AND stock-reserved>=?')
        .run(delta, productId, Math.max(0, delta));
      if (updated.changes !== 1)
        fail(
          'out_of_stock',
          'Somebody else has the last of those. What you were already holding is still yours.',
          409,
        );
      const id = existing?.id ?? randomUUID();
      if (existing) this.db.prepare('UPDATE holds SET quantity=? WHERE id=?').run(quantity, id);
      else
        this.db
          .prepare(
            "INSERT INTO holds(id,cart_id,product_id,quantity,expires_at,state) VALUES (?,?,?,?,?,'active')",
          )
          .run(id, cartId, productId, quantity, this.clock() + this.holdMs);
      if (delta !== 0)
        this.event(productId, delta > 0 ? 'reserved' : 'quantity_reduced', Math.abs(delta), id);
      return this.cartResult(cartId);
    });
  }
  release(cartId, productId) {
    this.validateCart(cartId);
    if (!identifier(productId)) fail('invalid_product', 'Invalid book identifier.');
    return this.transaction(() => {
      this.expire();
      const hold = this.db
        .prepare("SELECT * FROM holds WHERE cart_id=? AND product_id=? AND state='active'")
        .get(cartId, productId);
      if (hold) {
        this.db.prepare('UPDATE products SET reserved=reserved-? WHERE id=?').run(hold.quantity, productId);
        this.db.prepare("UPDATE holds SET state='released' WHERE id=?").run(hold.id);
        this.event(productId, 'released', hold.quantity, hold.id);
      }
      return this.cartResult(cartId);
    });
  }
  orderResult(order, replayed = false) {
    return {
      id: order.id,
      created_at: order.created_at,
      total_cents: order.total_cents,
      currency: 'CAD',
      items: JSON.parse(order.items_json),
      replayed,
      payment_status: 'not_collected_demo',
    };
  }
  checkout(cartId, key, reservationIds, cartVersion) {
    this.validateCart(cartId);
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(key))
      fail('invalid_key', 'A checkout idempotency key is required.');
    if (
      !Array.isArray(reservationIds) ||
      reservationIds.length < 1 ||
      reservationIds.length > 20 ||
      reservationIds.some((id) => typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) ||
      new Set(reservationIds).size !== reservationIds.length
    )
      fail('invalid_reservations', 'Provide the distinct reservation IDs shown in the bag.');
    if (typeof cartVersion !== 'string' || !/^[a-f0-9]{64}$/.test(cartVersion))
      fail('invalid_version', 'A reviewed cart version is required.');
    const sorted = [...reservationIds].sort();
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ reservationIds: sorted, cartVersion }))
      .digest('hex');
    return this.transaction(() => {
      this.expire();
      const prior = this.db.prepare('SELECT * FROM checkout_keys WHERE cart_id=? AND key=?').get(cartId, key);
      if (prior) {
        if (prior.request_hash !== requestHash)
          fail('idempotency_conflict', 'This checkout key was already used for a different bag.', 409);
        return this.orderResult(this.db.prepare('SELECT * FROM orders WHERE id=?').get(prior.order_id), true);
      }
      const holds = this.cartRows(cartId);
      if (!holds.length)
        fail('hold_expired', 'Time ran out, or the bag is empty. Hold the books again.', 409);
      if (JSON.stringify(holds.map((h) => h.id).sort()) !== JSON.stringify(sorted))
        fail('cart_changed', 'Your bag has changed. Have another look before you buy.', 409);
      if (this.cartVersion(holds) !== cartVersion)
        fail('cart_changed', 'A price or a number has changed. Have another look before you buy.', 409);
      const items = holds.map((h) => ({
        product_id: h.product_id,
        title: h.title,
        quantity: h.quantity,
        unit_price_cents: h.price_cents,
        line_total_cents: h.quantity * h.price_cents,
      }));
      const total = items.reduce((sum, item) => sum + item.line_total_cents, 0);
      if (!integer(total, 1, Number.MAX_SAFE_INTEGER))
        fail('invalid_total', 'The order total cannot be represented safely.');
      const id = randomUUID(),
        createdAt = this.clock();
      for (const hold of holds) {
        const result = this.db
          .prepare(
            'UPDATE products SET stock=stock-?,reserved=reserved-? WHERE id=? AND reserved>=? AND stock>=?',
          )
          .run(hold.quantity, hold.quantity, hold.product_id, hold.quantity, hold.quantity);
        if (result.changes !== 1) throw new Error('Inventory invariant failed');
        this.db.prepare("UPDATE holds SET state='consumed' WHERE id=?").run(hold.id);
        this.event(hold.product_id, 'sold_demo', hold.quantity, id);
      }
      this.db
        .prepare('INSERT INTO orders VALUES (?,?,?,?,?)')
        .run(id, cartId, createdAt, total, JSON.stringify(items));
      this.db.prepare('INSERT INTO checkout_keys VALUES (?,?,?,?)').run(cartId, key, requestHash, id);
      return this.orderResult({
        id,
        created_at: createdAt,
        total_cents: total,
        items_json: JSON.stringify(items),
      });
    });
  }
  order(cartId, id) {
    this.validateCart(cartId);
    const order = this.db.prepare('SELECT * FROM orders WHERE id=? AND cart_id=?').get(id, cartId);
    if (!order) fail('not_found', 'Order not found.', 404);
    return this.orderResult(order);
  }
}
