# Storefront Reservation Desk

A React/TypeScript storefront and Node/SQLite API for reserving limited book inventory.

![Book storefront](docs/screenshots/catalog.png)

## Review the project

- [Recorded demonstration](docs/recordings/walkthrough.mp4): reserve books, handle a stock conflict, recover a lost checkout response and confirm the original order.
- [Screenshots](docs/SCREENSHOTS.md): catalog, product detail, held bag, retry state, order confirmation and mobile layout.
- [Architecture and API](docs/ARCHITECTURE.md): inventory invariants, transaction boundaries and checkout contract.
- [Data provenance](docs/DATA-SOURCES.md): real public book metadata versus demo commerce values.

## The behaviour that matters

1. Reserving creates an opaque hold for **three minutes**. The server subtracts held copies from available stock.
2. Another customer trying to reserve the last held copy receives an explicit conflict.
3. Quantity changes reserve only the difference and do not extend the original hold. Removing an item releases its stock.
4. Checkout uses the server's prices and the exact reviewed cart version. A changed quantity or expired hold requires another review.
5. A checkout idempotency key identifies one request. Retrying the same request returns the original order without another stock deduction; reusing the key for a different request fails.
6. If the server creates an order but its response is lost, the browser preserves the original payload and key across reload. **Retry confirmation** recovers the same order.

This is a local demonstration. Prices, stock, reservations and orders are **demo fixtures**. No payment, shipment or real purchase occurs.

## Run

Requires **Node 24.x** and npm. SQLite is provided by Node's built-in `node:sqlite` module; no database service or account is needed.

```sh
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:8773**. The server binds to loopback. Runtime inventory is stored in `runtime/store.sqlite`, ignored by Git. To start with separate inventory, set `DB_PATH` to another local SQLite filename before starting. Keep existing databases if you want their orders preserved.

For frontend development, run `npm start` and `npm run dev` in separate terminals; Vite proxies `/api` to the local service. The production build does not need Vite running.

## Data

Eight titles, authors and first-publication years were fetched from the documented **Open Library Search API**. The exact requests, returned metadata and response hashes are stored in [the source manifest](data/source-manifest.json). One erroneous publication year was corrected with a university source, while preserving the original value and [review trail](data/metadata-corrections.json). No book text or publisher cover art is copied.

The prices, stock counts, editorial categories and CSS cover designs are original demonstration inputs. This is **not** real retailer stock, private data or a sales dataset. Source metadata is refreshed deliberately with `npm run fetch:catalog`; existing runtime databases do not silently overwrite their catalog or inventory on restart. Use a fresh database to adopt reviewed catalog changes.

## Verify

```sh
npm test
npm run build
```

The 24 Node tests include a 20-request concurrent last-copy test: **one successful reservation and 19 conflicts**. Other cases cover expiry boundaries, releases, cart ownership, server-authoritative prices, stale quantity versions, idempotency conflicts and one-time stock deduction.

Browser tests execute the actual React build and HTTP service. The recorded test deliberately lets checkout commit and then drops its response. The same reviewed request is replayed after a page reload; the persisted database is checked for exactly one order and one inventory deduction. [Browser evidence](tests/browser-evidence.json)

To repeat the browser checks with an installed Microsoft Edge browser and Python Playwright:

```sh
python -m pip install playwright
python scripts/capture_demo.py --no-record
```

Use `--browser chromium` with Playwright's Chromium instead. Omitting `--no-record` regenerates screenshots and the video and also requires `ffmpeg`. CI runs both Node and browser tests; source refresh is not required for tests.

## Scope and trade-offs

The server uses `BEGIN IMMEDIATE` transactions and database constraints to keep stock changes atomic. This is a single local SQLite service, not a horizontally scaled warehouse. Anonymous cart cookies are unguessable, HttpOnly and SameSite Strict; there are no user accounts, fulfilment integrations or payment guarantees. Production commerce would need identity, payment authorization/webhooks, tax and shipping rules, multi-location inventory, and an explicit reconciliation process.
