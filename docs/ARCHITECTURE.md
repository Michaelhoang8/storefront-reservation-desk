# Reservation and checkout design

```text
React / TypeScript UI
        │ same-origin JSON + anonymous HttpOnly cookie
        ▼
Node HTTP service
        │ input validation + origin check
        ▼
SQLite transaction: expire → validate → reserve or consume → commit
        │
        ├── products: physical demo stock + reserved quantity
        ├── holds: cart ownership, quantity, expiry, lifecycle state
        ├── orders: immutable snapshot of item prices and quantities
        ├── checkout_keys: cart/key + request hash → original order
        └── inventory_events: reserved, reduced, released, expired, sold_demo
```

## Invariants

- `0 ≤ reserved ≤ stock` is a database constraint, where stock is unsold physical demo stock, including currently held units.
- Available copies equal `stock − reserved`.
- A cart has at most one active hold per product. Setting an absolute quantity does not duplicate or prolong a hold.
- Expiration releases the reservation; checkout consumes both stock and the reserved quantity atomically.
- All monetary values are safe integer CAD cents. Price and totals are calculated from the server catalog.
- A checkout must refer to the complete active hold set and its reviewed cart version, which hashes hold IDs, quantities and unit prices.
- One cart/key pair maps to one canonical request and one order. Changed payloads conflict; identical retries return the saved order even after holds have been consumed.

Every inventory mutation runs inside `BEGIN IMMEDIATE`; conditional updates and constraints provide another guard against overselling. The service has one Node process, and SQLite serializes writes. This is deliberately simpler than distributed reservation or payment orchestration.

## API

| Endpoint | Contract |
|---|---|
| `GET /api/catalog` | Public metadata, demo prices and current available stock; establishes anonymous cart cookie |
| `GET /api/cart` | Owned active holds, server time, subtotal and `cart_version` |
| `POST /api/cart/items` | `{productId, quantity}`; quantity is an integer 1–5 and replaces that title's held quantity |
| `DELETE /api/cart/items/:productId` | Idempotently releases only the current cart's hold |
| `POST /api/checkout` | `{idempotencyKey, reservationIds, cartVersion}`; creates or replays a demo order |
| `GET /api/orders/:id` | Returns an order only for its owning cart |

Structured errors include `out_of_stock`, `hold_expired`, `cart_changed` and `idempotency_conflict`; conflicts return 409. Invalid input returns 400. There is no endpoint that accepts a client-controlled sale price or directly adjusts stock.

## Lost-response recovery

Before sending checkout, the UI stores the exact request and an idempotency key in tab-scoped session storage. A successful response clears that pending state. An interrupted response retains it and prevents new bag edits until the customer retries. Reload does not generate a fresh key. A definitive client error clears the invalid attempt and surfaces the reason.

The browser regression test processes checkout at the server, discards only its response, reloads, and retries. It verifies the original order ID, one database order, zero leftover reservations and exactly the expected stock decrement. This addresses an actual UI defect found during implementation: refreshing an emptied cart originally removed the customer's retry path.

## Boundaries

Holds expire lazily when the service next accesses inventory; there is no separate worker. Server timestamps are authoritative and the UI uses their offset for its countdown. Expiry is revalidated at checkout even if a browser timer is stale. Current inventory survives restarts; outstanding cart cookies last 24 hours. This local demonstration has no user authentication, durable browser identity, payment capture, tax model, or real fulfilment.
