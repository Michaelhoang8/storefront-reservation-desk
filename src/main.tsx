import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Product = {
  id: string;
  title: string;
  author: string;
  first_publish_year: number;
  source_url: string;
  category: string;
  color: string;
  price_cents: number;
  available: number;
  currency: 'CAD';
};
type Hold = {
  id: string;
  product_id: string;
  quantity: number;
  expires_at: number;
  title: string;
  author: string;
  color: string;
  price_cents: number;
};
type Cart = { items: Hold[]; total_cents: number; server_now: number; hold_ms: number; cart_version: string };
type Order = {
  id: string;
  created_at: number;
  total_cents: number;
  items: { title: string; quantity: number; line_total_cents: number }[];
  payment_status: string;
};
type Also = { title: string; author: string; product_id: string | null };
type PendingCheckout = {
  request: { idempotencyKey: string; reservationIds: string[]; cartVersion: string };
  total_cents: number;
};
class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
const money = (cents: number) =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
const shortTitle = (value: string) =>
  value.replace('; or, The Modern Prometheus', '').replace(' [12 stories]', '');
async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new ApiError(body.message || 'That didn’t work. Try again.', response.status);
  return body;
}
const json = (value: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(value),
});
function Cover({
  product,
  small = false,
}: {
  product: Pick<Product, 'title' | 'author' | 'color'>;
  small?: boolean;
}) {
  return (
    <div className={`book-cover ${product.color} ${small ? 'small' : ''}`} aria-hidden="true">
      <strong>{shortTitle(product.title)}</strong>
      <span>{product.author}</span>
    </div>
  );
}
function App() {
  const [products, setProducts] = useState<Product[]>([]),
    [cart, setCart] = useState<Cart | null>(null),
    [query, setQuery] = useState(''),
    [category, setCategory] = useState('All books');
  const [selected, setSelected] = useState<Product | null>(null),
    [quantity, setQuantity] = useState(1),
    [bagOpen, setBagOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [order, setOrder] = useState<Order | null>(null),
    [now, setNow] = useState(Date.now());
  const [pending, setPending] = useState<PendingCheckout | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('index-pending-checkout') || 'null');
    } catch {
      return null;
    }
  });
  const detailRef = useRef<HTMLDialogElement>(null),
    bagRef = useRef<HTMLDialogElement>(null),
    offset = useRef(0),
    pollVersion = useRef(0),
    mutation = useRef(false);
  const [also, setAlso] = useState<Also[]>([]);
  const open = (product: Product) => {
    setSelected(product);
    setQuantity(1);
    setError('');
  };
  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  function applyCart(next: Cart) {
    offset.current = next.server_now - Date.now();
    setNow(Date.now() + offset.current);
    setCart(next);
  }
  async function refresh() {
    const version = ++pollVersion.current;
    const catalog = await request<{ products: Product[] }>('/api/catalog');
    const next = await request<Cart>('/api/cart');
    if (version === pollVersion.current && !mutation.current) {
      setProducts(catalog.products);
      applyCart(next);
    }
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    const timer = setInterval(() => {
      if (!mutation.current)
        refresh().catch(() => setError('Couldn’t check the shelves. Trying again in a moment.'));
    }, 10000);
    const tick = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => {
    if (selected && !detailRef.current?.open) detailRef.current?.showModal();
    else if (!selected && detailRef.current?.open) detailRef.current?.close();
  }, [selected]);
  useEffect(() => {
    setAlso([]);
    if (!selected) return;
    let current = true;
    request<{ also: Also[] }>(`/api/also/${selected.id}`)
      .then((found) => current && setAlso(found.also))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [selected]);
  useEffect(() => {
    if (bagOpen && !bagRef.current?.open) bagRef.current?.showModal();
    else if (!bagOpen && bagRef.current?.open) bagRef.current?.close();
  }, [bagOpen]);
  useEffect(() => {
    if (cart?.items.some((item) => item.expires_at <= now) && !mutation.current) {
      refresh().catch((e) => setError(e.message));
      setMessage('Time ran out on a book. It’s back on the shelf.');
    }
  }, [now]);
  const filtered = products.filter(
    (p) =>
      (category === 'All books' || p.category === category) &&
      `${p.title} ${p.author}`.toLowerCase().includes(query.toLowerCase().trim()),
  );
  async function reserve(product: Product, qty: number) {
    mutation.current = true;
    pollVersion.current++;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await request<Cart>('/api/cart/items', json({ productId: product.id, quantity: qty }));
      applyCart(next);
      setSelected(null);
      setOrder(null);
      setBagOpen(true);
      setMessage(`${shortTitle(product.title)} held for you.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      mutation.current = false;
      setBusy(false);
      await refresh().catch((e) => setError(e.message));
    }
  }
  async function remove(productId: string) {
    mutation.current = true;
    pollVersion.current++;
    setBusy(true);
    setError('');
    try {
      applyCart(await request<Cart>(`/api/cart/items/${productId}`, { method: 'DELETE' }));
      setMessage('Back on the shelf.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      mutation.current = false;
      setBusy(false);
      await refresh().catch((e) => setError(e.message));
    }
  }
  async function checkout() {
    if (!pending && !cart?.items.length) return;
    mutation.current = true;
    pollVersion.current++;
    setBusy(true);
    setError('');
    const attempt = pending ?? {
      request: {
        idempotencyKey: crypto.randomUUID(),
        reservationIds: cart!.items.map((item) => item.id),
        cartVersion: cart!.cart_version,
      },
      total_cents: cart!.total_cents,
    };
    sessionStorage.setItem('index-pending-checkout', JSON.stringify(attempt));
    setPending(attempt);
    try {
      const confirmed = await request<Order>('/api/checkout', json(attempt.request));
      setOrder(confirmed);
      setPending(null);
      sessionStorage.removeItem('index-pending-checkout');
      setMessage('It’s yours. Nothing was charged.');
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) {
        setPending(null);
        sessionStorage.removeItem('index-pending-checkout');
        setError(e.message);
      } else setError('The answer got lost on the way back. Ask again to find out if it went through.');
    } finally {
      mutation.current = false;
      setBusy(false);
      await refresh().catch((e) => setError(e.message));
    }
  }
  const remaining = (expires: number) => {
    const seconds = Math.max(0, Math.ceil((expires - now) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  const categories = ['All books', ...new Set(products.map((p) => p.category))];
  return (
    <>
      <header className="site-header">
        <a className="brand" href="/" aria-label="Index Books home">
          Index Books
        </a>
        <nav aria-label="Main">
          <a href="/next">What next?</a>
        </nav>
        <button
          className="bag-button"
          onClick={() => {
            setBagOpen(true);
            setError('');
          }}
        >
          Bag <span>{count}</span>
        </button>
      </header>
      <main id="collection">
        <div className="collection-heading">
          <h1>Yours for three minutes</h1>
          <p>
            Put a book in your bag and that copy is held for you. Nobody else can take it until the time runs
            out, even if it&rsquo;s the last one.
          </p>
        </div>
        <div className="toolbar">
          <div className="categories" aria-label="Book categories">
            {categories.map((name) => (
              <button
                key={name}
                className={name === category ? 'active' : ''}
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <label className="search">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <circle cx="10" cy="10" r="6" />
              <path d="m15 15 5 5" />
            </svg>
            <input
              aria-label="Search titles or authors"
              placeholder="Title or author"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {error && !selected && !bagOpen && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="sr-only" role="status">
          {message}
        </p>
        <section className="book-grid" aria-label="Available books">
          {filtered.map((product) => (
            <article className="book-card" key={product.id}>
              <button
                className="cover-button"
                aria-label={`View ${shortTitle(product.title)}`}
                onClick={() => open(product)}
              >
                <Cover product={product} />
              </button>
              <div className="book-info">
                <div>
                  <h2>
                    <button onClick={() => open(product)}>{shortTitle(product.title)}</button>
                  </h2>
                  <p>{product.author}</p>
                </div>
                <strong>{money(product.price_cents)}</strong>
              </div>
              <div className="stock-line">
                <span className={product.available === 0 ? 'out' : product.available <= 2 ? 'low' : ''}>
                  {product.available === 0
                    ? 'None left right now'
                    : product.available <= 2
                      ? product.available === 1
                        ? 'Last one'
                        : 'Two left'
                      : `${product.available} left`}
                </span>
                <button
                  disabled={busy || !!pending || product.available === 0}
                  onClick={() =>
                    reserve(
                      product,
                      (cart?.items.find((item) => item.product_id === product.id)?.quantity ?? 0) + 1,
                    )
                  }
                >
                  Hold one
                </button>
              </div>
            </article>
          ))}
        </section>
        {!filtered.length && (
          <div className="empty">
            <h2>Nothing by that name</h2>
            <button
              onClick={() => {
                setQuery('');
                setCategory('All books');
              }}
            >
              Show all the books
            </button>
          </div>
        )}
      </main>
      <footer>
        <p>
          This is a pretend shop: no payment, no posting. The books and years are real, from{' '}
          <a href="https://openlibrary.org/dev/docs/api/search" target="_blank" rel="noreferrer">
            Open Library
          </a>
          . The prices, stock and covers are made up.
        </p>
      </footer>
      <dialog
        ref={detailRef}
        className="detail-dialog"
        onCancel={() => setSelected(null)}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <>
            <button className="close" onClick={() => setSelected(null)} aria-label="Close book details">
              ×
            </button>
            <div className="detail-layout">
              <Cover product={selected} />
              <div className="detail-copy">
                <h2>{shortTitle(selected.title)}</h2>
                <p className="detail-author">{selected.author}</p>
                <p className="detail-price">
                  {money(selected.price_cents)} <span>Canadian, and made up</span>
                </p>
                <dl>
                  <div>
                    <dt>First out</dt>
                    <dd>{selected.first_publish_year}</dd>
                  </div>
                  <div>
                    <dt>On the shelf</dt>
                    <dd>{products.find((p) => p.id === selected.id)?.available ?? 0}</dd>
                  </div>
                </dl>
                <a className="metadata" href={selected.source_url} target="_blank" rel="noreferrer">
                  Where these details came from
                </a>
                <label className="quantity">
                  How many
                  <select
                    value={quantity}
                    disabled={busy || !!pending}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5].map((q) => (
                      <option value={q} key={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </label>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="primary"
                  disabled={
                    busy || !!pending || (products.find((p) => p.id === selected.id)?.available ?? 0) === 0
                  }
                  onClick={() => reserve(selected, quantity)}
                >
                  {busy ? 'One moment' : 'Hold for three minutes'}
                </button>
                <p className="detail-note">Changing how many doesn&rsquo;t start the clock again.</p>
                {!!also.length && (
                  <div className="also">
                    <h3>People who loved this also loved</h3>
                    <ul>
                      {also.map((book) => {
                        const ours = products.find((p) => p.id === book.product_id);
                        return (
                          <li key={book.title}>
                            {ours ? (
                              <button onClick={() => open(ours)}>{book.title}</button>
                            ) : (
                              <b>{book.title}</b>
                            )}
                            , {book.author}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </dialog>
      <dialog
        ref={bagRef}
        className="bag-dialog"
        onCancel={() => setBagOpen(false)}
        onClose={() => setBagOpen(false)}
      >
        <div className="bag-header">
          <h2>{order ? 'It’s yours' : 'Your bag'}</h2>
          <button className="close" onClick={() => setBagOpen(false)} aria-label="Close bag">
            ×
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {order ? (
          <div className="confirmation">
            <div className="confirmation-icon" aria-hidden="true">
              ✓
            </div>
            <h3>All done</h3>
            <p>Nothing was charged. This shop is pretend.</p>
            <dl>
              <div>
                <dt>Order number</dt>
                <dd className="order-id">{order.id}</dd>
              </div>
            </dl>
            <div className="receipt">
              {order.items.map((item, index) => (
                <div key={index}>
                  <span>
                    {shortTitle(item.title)} × {item.quantity}
                  </span>
                  <strong>{money(item.line_total_cents)}</strong>
                </div>
              ))}
              <div className="receipt-total">
                <span>Total</span>
                <strong>{money(order.total_cents)}</strong>
              </div>
            </div>
            <button
              className="primary"
              onClick={() => {
                setOrder(null);
                setBagOpen(false);
              }}
            >
              Back to the books
            </button>
          </div>
        ) : (
          <>
            <p className="bag-intro">
              {pending
                ? 'We didn’t hear back. Ask again before you change anything.'
                : 'These copies are yours until the time runs out.'}
            </p>
            {cart?.items.length ? (
              <div className="bag-items">
                {cart.items.map((item) => (
                  <article className="bag-item" key={item.id}>
                    <Cover product={item} small />
                    <div className="bag-item-copy">
                      <h3>{shortTitle(item.title)}</h3>
                      <p>{item.author}</p>
                      <div className="bag-item-quantity">
                        <span>
                          {item.quantity} × {money(item.price_cents)}
                        </span>
                        <strong>{money(item.quantity * item.price_cents)}</strong>
                      </div>
                      <div className="hold-line">
                        <span className="hold-time">{remaining(item.expires_at)}</span>
                        <button disabled={busy || !!pending} onClick={() => remove(item.product_id)}>
                          Put back
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="bag-empty">
                <h3>{pending ? 'Did it go through?' : 'Nothing in here yet'}</h3>
                <p>
                  {pending
                    ? 'Asking again never orders twice. If it went through the first time, you get that same order back.'
                    : 'Hold a book and it turns up here with a clock.'}
                </p>
              </div>
            )}
            <div className="checkout">
              <div className="subtotal">
                <span>Total</span>
                <strong>{money(pending?.total_cents ?? cart?.total_cents ?? 0)}</strong>
              </div>
              <p>It&rsquo;s a pretend shop, so nothing is charged.</p>
              <button
                className="primary"
                disabled={
                  busy ||
                  (!pending && (!cart?.items.length || cart.items.some((item) => item.expires_at <= now)))
                }
                onClick={checkout}
              >
                {busy ? 'One moment' : pending ? 'Ask again' : 'Buy them, for pretend'}
              </button>
              <button className="continue" onClick={() => setBagOpen(false)}>
                Back to the books
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
