# Explaining this project

## Thirty-second version

“I based this project on a junior role that involved React, TypeScript and Node work for e-commerce. I built a small book storefront, but focused on the difficult part: what happens when two customers want the last copy, a reservation expires, or checkout succeeds but the browser never receives the response. The server controls inventory and prices, and the interface gives the customer a way to recover without creating another order.”

## A concrete example

“The demo has one copy of Frankenstein. In a test with 20 concurrent reservation requests, one succeeded and 19 received a stock conflict. That shows the availability check and reservation update happen together; reading a stock count and updating it later would leave a race.”

## A real bug found while building it

“The backend already supported retry-safe checkout, but browser testing uncovered a gap. If the order was created and the response got lost, refreshing the cart made it empty, so the user couldn't retry. I added a pending-confirmation state that preserves the exact request and key across reload. The test now drops the response after the server commits, then confirms that retrying recovers the original order without subtracting stock twice.”

## Likely questions

**Why SQLite?** It keeps a runnable portfolio project self-contained and supports transactions and constraints. It also makes the single-service write boundary easy to inspect. I wouldn't claim this architecture solves distributed, multi-warehouse inventory.

**What does idempotent mean here?** Repeating the same checkout request produces the same order result. The key belongs to one anonymous cart and one request. Reusing it for different reservation data is rejected.

**Why also check a cart version?** Hold IDs can remain unchanged while their quantities change. The version includes IDs, quantities and prices, so checkout can reject a cart the customer hasn't reviewed.

**Was the data real?** Titles, authors and first-publication years came from Open Library's public API. Prices, inventory and transactions are explicit demo fixtures. No retailer or employer data was used.

**Did you take payments?** No. Checkout creates a local demo order. A real integration would need payment authorization, webhook deduplication, failure handling and reconciliation.

**How did you use AI?** AI assisted implementation and review. The important evidence is the behaviour that was tested: stock conflicts, expiry, ownership, server-side prices and response-loss recovery. Explain the tests and code you understand rather than presenting the generated work as unassisted professional experience.

## Walk through it live

Open a title, choose two copies and reserve them. Explain the countdown and why an update doesn't extend the original hold. Show the source metadata link and demo-data label. Use the recorded response-loss test to discuss the retry bug; use the test suite for concurrency and exact expiry boundaries. End by distinguishing the local demo from a production payment/fulfilment system.
