import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { alsoLovedWith } from './next.mjs';
import { Store, StoreError } from './store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultCatalog = JSON.parse(readFileSync(path.join(root, 'data/catalog.json'), 'utf8'));
// The reading page is one closed file: everything it needs is inside it, and it can't fetch anything.
const PAGE_RULES =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'none'; base-uri 'none'";
const types = {
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
};
function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 16384) {
        reject(new StoreError('body_too_large', 'Request exceeds 16 KB.', 413));
        req.pause();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString());
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
        resolve(data);
      } catch {
        reject(new StoreError('invalid_json', 'A JSON object is required.'));
      }
    });
    req.on('error', reject);
  });
}
export function createApplication({
  dbPath = ':memory:',
  catalog = defaultCatalog,
  clock = Date.now,
  holdMs = 180000,
} = {}) {
  const store = new Store(dbPath, catalog, { clock, holdMs });
  const server = http.createServer(async (req, res) => {
    const send = (data, status = 200) => {
      const bytes = Buffer.from(JSON.stringify(data));
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': bytes.length,
      });
      res.end(bytes);
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) {
        const cookie = (req.headers.cookie ?? '')
          .split(';')
          .map((p) => p.trim())
          .find((p) => p.startsWith('book_cart='))
          ?.slice(10);
        const cartId = /^[a-f0-9-]{36}$/.test(cookie ?? '') ? cookie : randomUUID();
        if (cartId !== cookie)
          res.setHeader(
            'Set-Cookie',
            `book_cart=${cartId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`,
          );
        if (req.method === 'GET') {
          if (url.pathname === '/api/catalog')
            return send({
              products: store.catalog(),
              data_note: 'Book metadata: Open Library. Prices, stock and cover designs: demo fixtures.',
            });
          if (url.pathname === '/api/cart') return send(store.cart(cartId));
          if (url.pathname.startsWith('/api/also/')) {
            const also = alsoLovedWith(url.pathname.split('/').at(-1));
            return also ? send({ also }) : send({ error: 'not_found', message: 'Book not found.' }, 404);
          }
          if (url.pathname.startsWith('/api/orders/'))
            return send(store.order(cartId, url.pathname.split('/').at(-1)));
          return send({ error: 'not_found', message: 'Endpoint not found.' }, 404);
        }
        if (!['POST', 'DELETE'].includes(req.method))
          return send({ error: 'method_not_allowed', message: 'Unsupported method.' }, 405);
        const origin = req.headers.origin;
        if (
          origin &&
          !new Set([
            `http://127.0.0.1:${server.address().port}`,
            `http://localhost:${server.address().port}`,
            'http://127.0.0.1:5178',
          ]).has(origin)
        )
          return send({ error: 'origin_rejected', message: 'Request origin is not allowed.' }, 403);
        if (req.method === 'DELETE' && url.pathname.startsWith('/api/cart/items/'))
          return send(store.release(cartId, decodeURIComponent(url.pathname.split('/').at(-1))));
        if (req.headers['content-type']?.split(';')[0] !== 'application/json')
          return send({ error: 'json_required', message: 'Use application/json.' }, 415);
        const data = await body(req);
        if (req.method === 'POST' && url.pathname === '/api/cart/items')
          return send(store.reserve(cartId, data.productId, data.quantity));
        if (req.method === 'POST' && url.pathname === '/api/checkout')
          return send(store.checkout(cartId, data.idempotencyKey, data.reservationIds, data.cartVersion));
        return send({ error: 'not_found', message: 'Endpoint not found.' }, 404);
      }
      if (req.method !== 'GET')
        return send({ error: 'method_not_allowed', message: 'Unsupported method.' }, 405);
      if (url.pathname === '/next') {
        const page = readFileSync(path.join(root, 'next/index.html'));
        res.writeHead(200, {
          'Content-Type': types['.html'],
          'Content-Length': page.length,
          'Content-Security-Policy': PAGE_RULES,
        });
        return res.end(page);
      }
      const relative =
        url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\//, '');
      const dist = path.join(root, 'dist'),
        file = path.resolve(dist, relative);
      if (!file.startsWith(dist + path.sep) || !existsSync(file))
        return send({ error: 'not_found', message: 'Build the frontend with npm run build.' }, 404);
      const data = readFileSync(file);
      res.writeHead(200, {
        'Content-Type': types[path.extname(file)] ?? 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'",
      });
      res.end(data);
    } catch (error) {
      if (error instanceof StoreError)
        return send({ error: error.code, message: error.message }, error.status);
      console.error(error);
      return send({ error: 'internal_error', message: 'The request could not be completed.' }, 500);
    }
  });
  return { server, store };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dbPath = process.env.DB_PATH ?? path.join(root, 'runtime/store.sqlite');
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const { server, store } = createApplication({ dbPath, holdMs: Number(process.env.HOLD_MS ?? 180000) });
  const port = Number(process.env.PORT ?? 8773);
  server.listen(port, '127.0.0.1', () =>
    console.log(`Storefront: http://127.0.0.1:${server.address().port}`),
  );
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () =>
      server.close(() => {
        store.close();
        process.exit(0);
      }),
    );
}
