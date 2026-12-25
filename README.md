# What next?

Pull the books you loved off the shelf, and it works out what to read next from 42,724 readers who said what they loved too. Nobody told it what any book is about. It even put the shelf in order by itself: *Dracula* ended up next to *Frankenstein*, and *Macbeth* next to *Hamlet*, only because the same people loved them.

![Books are pulled from a rainbow-coloured bookcase and five suggestions appear below, each saying which books it's because of](docs/images/what-next.webp)

**Try it:** download [`next/index.html`](next/index.html) and open it. Nothing to install, and it works with the internet off.

Is it any good? For 3,222 readers it had never seen, one book they loved was hidden among the 1,500. How often was it in the first ten guesses?

| Books it knows they loved | Bestseller list | Readers in common | Weighing it all up |
| ---: | ---: | ---: | ---: |
| 1 | 5.8% | **5.9%** | 5.3% |
| 3 | 5.8% | **9.7%** | 8.0% |
| 10 | 6.0% | 11.1% | **11.9%** |
| 20 | 6.4% | 13.2% | **16.0%** |
| 40 | 7.3% | 17.6% | **26.4%** |

The simple way is better until it knows about ten books, then the clever way pulls far ahead. So the page starts with one and changes to the other.

## And a shop that can't sell the same book twice

![A white bookcase with eight colourful books facing out, each showing its price and how many are left](docs/images/shop.webp)

Put a book in your bag and that copy is yours for three minutes. Nobody else can take it, even if it's the last one. When the clock runs out it goes back on the shelf.

![The bag, with two books and a countdown beside each](docs/images/bag.webp)

- If twenty people grab the last copy at the same instant, one gets it and nineteen are told it's gone.
- If the internet drops just as you buy, pressing "Ask again" finds your order. It never buys twice.
- The price always comes from the shop, never from the page.
- Each book lists four others that the same readers loved.

It's a pretend shop. The books, authors and years are real; the prices, stock and covers are made up, and nothing is charged.

## Run it

You need [Node.js 24](https://nodejs.org).

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:8773. The bookcase is at `/next`. The shop keeps its stock in `runtime/store.sqlite`, so delete that file to start again.

## Good to know

<details>
<summary>How it guesses</summary>

**Readers in common** counts, for every two books, how many people loved both, and allows for how popular each one is. Then it adds up the pairs for the books you chose.

**Weighing it all up** works out how much each book adds once you know the rest. Nearly everyone who loved the second Harry Potter loved the first, so having both isn't two separate clues. Some books even count against each other. The method is called EASE, and it's written here from scratch, along with the sums it needs.

</details>

<details>
<summary>How it was marked</summary>

"Loved" means four or five stars. One reader in ten was kept back for the score, and a different one in ten for choosing the settings, so neither was learned from. Only readers with at least 41 loved books were used for either, which makes them keener than most.

It's a hard test: a suggestion they'd have loved but never rated counts as wrong. The page keeps only each book's 40 strongest links to stay small, which costs less than a point and a half.

</details>

<details>
<summary>What it gets wrong</summary>

The ratings were collected in 2017, so nothing newer is in there. They come from one website, mostly from people reading in English, and they lean towards young adult books. With one or two books to go on, it isn't much better than a bestseller list.

</details>

[How it's built](docs/ARCHITECTURE.md), [where the books and ratings came from](docs/DATA-SOURCES.md)

## Checking it

```sh
npm test
npm run build
python -m pip install playwright
python scripts/capture_demo.py --browser chromium --no-record
```

The tests make the whole score again from the counts and expect the same numbers, check that every weight really is the best fit, and race twenty buyers for one copy. The last command uses the shop in a real browser, including losing the answer halfway through buying.

## Licences

- Code: [MIT](LICENSE).
- Ratings: [goodbooks-10k](https://github.com/zygmuntz/goodbooks-10k) by Zygmunt Zając, [CC BY-SA 4.0](next/data/LICENSE). `next/data` and `next/index.html` are made from it and shared the same way.
- Shop book details: [Open Library](https://openlibrary.org/dev/docs/api/search).
- Fonts: Abril Fatface, Literata, Bebas Neue and Josefin Sans, all OFL, with their licences beside them.
