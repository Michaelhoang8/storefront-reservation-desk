# Data sources

## Observed public metadata

[Open Library's documented Search API](https://openlibrary.org/dev/docs/api/search) supplied eight work-level records: title, author names, first-publication year and Open Library work identifier. `scripts/fetch_catalog.py` makes eight HTTPS requests, with at least 1.1 seconds between calls, requesting only those fields. It validates required metadata before writing outputs.

`data/source-manifest.json` records each request URL, response SHA-256, selected factual record and UTC retrieval time. `data/catalog.json` contains the normalized display records. Each product detail links back to its work record. These work-level descriptions do not establish the publication date or physical specification of a particular retail edition.

No ready-made retailer CSV was used. No private retail API, storefront scraping, book text, cover image or employer dataset is included. The CSS cover artwork is original and uses the sourced bibliographic labels.

## Reviewed source correction

Open Library returned 1848 as the first-publication year for *Little Women*. The [University of Virginia's Literature in Context edition](https://anthology.lib.virginia.edu/work/Alcott/alcott-little-women) records its initial publication in 1868. The display catalog uses 1868 and links to that reviewed source. The manifest preserves the selected original metadata, including 1848, and a hash of the response; complete response bodies are not stored. `data/metadata-corrections.json` explains the change. Refresh fails if the source returns an unexpected third value, requiring another review.

## Explicit demonstration values

The following fields are authored fixtures, not observed retail data:

- Price in integer CAD cents.
- Starting stock count.
- Category and cover colour/design.
- Anonymous reservations, checkout attempts and local demo orders generated during testing.

The project shows software behaviour, not market analysis, revenue performance or real fulfilment. A displayed sale does not mean a physical book was sold.

## Refresh and retention

Run `npm run fetch:catalog` to fetch a new metadata snapshot. Review changes, then rebuild the frontend. The database seeds products only when a product ID is absent, so metadata refresh cannot silently reset sales or change an existing order. A new `DB_PATH` creates a separate reviewed catalog/inventory sandbox.

The code licence does not claim ownership of Open Library's source content. Attribution and source links remain in the project.
