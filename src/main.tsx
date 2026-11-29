import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';

type Product={id:string;title:string;author:string;first_publish_year:number;source_url:string;category:string;color:string;price_cents:number;available:number;currency:'CAD'};
type Hold={id:string;product_id:string;quantity:number;expires_at:number;title:string;author:string;color:string;price_cents:number};
type Cart={items:Hold[];total_cents:number;server_now:number;hold_ms:number;cart_version:string};
type Order={id:string;created_at:number;total_cents:number;items:{title:string;quantity:number;line_total_cents:number}[];payment_status:string};
type PendingCheckout={request:{idempotencyKey:string;reservationIds:string[];cartVersion:string};total_cents:number};
class ApiError extends Error{status:number;constructor(message:string,status:number){super(message);this.status=status;}}
const money=(cents:number)=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(cents/100);
const shortTitle=(value:string)=>value.replace('; or, The Modern Prometheus','').replace(' [12 stories]','');
async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const response=await fetch(url,options);const body=await response.json();
  if(!response.ok)throw new ApiError(body.message||'The request could not be completed.',response.status);
  return body;
}
const json=(value:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
function Cover({product,small=false}:{product:Pick<Product,'title'|'author'|'color'>;small?:boolean}){
  return <div className={`book-cover ${product.color} ${small?'small':''}`} aria-hidden="true"><span className="cover-edition">INDEX EDITIONS</span><span className="cover-author">{product.author}</span><span className="cover-shape"/><strong>{shortTitle(product.title)}</strong><span className="cover-footer">READING COPY</span></div>;
}
function App(){
  const [products,setProducts]=useState<Product[]>([]),[cart,setCart]=useState<Cart|null>(null),[query,setQuery]=useState(''),[category,setCategory]=useState('All books');
  const [selected,setSelected]=useState<Product|null>(null),[quantity,setQuantity]=useState(1),[bagOpen,setBagOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[order,setOrder]=useState<Order|null>(null),[now,setNow]=useState(Date.now());
  const [pending,setPending]=useState<PendingCheckout|null>(()=>{try{return JSON.parse(sessionStorage.getItem('index-pending-checkout')||'null');}catch{return null;}});
  const detailRef=useRef<HTMLDialogElement>(null),bagRef=useRef<HTMLDialogElement>(null),offset=useRef(0),pollVersion=useRef(0),mutation=useRef(false);
  const count=cart?.items.reduce((sum,item)=>sum+item.quantity,0)??0;
  function applyCart(next:Cart){offset.current=next.server_now-Date.now();setNow(Date.now()+offset.current);setCart(next);}
  async function refresh(){const version=++pollVersion.current;const catalog=await request<{products:Product[]}>('/api/catalog');const next=await request<Cart>('/api/cart');if(version===pollVersion.current&&!mutation.current){setProducts(catalog.products);applyCart(next);}}
  useEffect(()=>{refresh().catch(e=>setError(e.message));const timer=setInterval(()=>{if(!mutation.current)refresh().catch(()=>setError('The stock check failed. Retry before reserving.'));},10000);const tick=setInterval(()=>setNow(Date.now()+offset.current),1000);return()=>{clearInterval(timer);clearInterval(tick);};},[]);
  useEffect(()=>{if(selected&&!detailRef.current?.open)detailRef.current?.showModal();else if(!selected&&detailRef.current?.open)detailRef.current?.close();},[selected]);
  useEffect(()=>{if(bagOpen&&!bagRef.current?.open)bagRef.current?.showModal();else if(!bagOpen&&bagRef.current?.open)bagRef.current?.close();},[bagOpen]);
  useEffect(()=>{if(cart?.items.some(item=>item.expires_at<=now)&&!mutation.current){refresh().catch(e=>setError(e.message));setMessage('A reservation expired. Check current availability before reserving again.');}},[now]);
  const filtered=products.filter(p=>(category==='All books'||p.category===category)&&`${p.title} ${p.author}`.toLowerCase().includes(query.toLowerCase().trim()));
  async function reserve(product:Product,qty:number){
    mutation.current=true;pollVersion.current++;setBusy(true);setError('');setMessage('');
    try{const next=await request<Cart>('/api/cart/items',json({productId:product.id,quantity:qty}));applyCart(next);setSelected(null);setOrder(null);setBagOpen(true);setMessage(`${shortTitle(product.title)} reserved.`);}
    catch(e){setError((e as Error).message);}
    finally{mutation.current=false;setBusy(false);await refresh().catch(e=>setError(e.message));}
  }
  async function remove(productId:string){mutation.current=true;pollVersion.current++;setBusy(true);setError('');try{applyCart(await request<Cart>(`/api/cart/items/${productId}`,{method:'DELETE'}));setMessage('Reservation released. Stock is available again.');}catch(e){setError((e as Error).message);}finally{mutation.current=false;setBusy(false);await refresh().catch(e=>setError(e.message));}}
  async function checkout(){
    if(!pending&&!cart?.items.length)return;
    mutation.current=true;pollVersion.current++;setBusy(true);setError('');
    const attempt=pending??{request:{idempotencyKey:crypto.randomUUID(),reservationIds:cart!.items.map(item=>item.id),cartVersion:cart!.cart_version},total_cents:cart!.total_cents};
    sessionStorage.setItem('index-pending-checkout',JSON.stringify(attempt));setPending(attempt);
    try{const confirmed=await request<Order>('/api/checkout',json(attempt.request));setOrder(confirmed);setPending(null);sessionStorage.removeItem('index-pending-checkout');setMessage('Demo order confirmed. No payment was collected.');}
    catch(e){if(e instanceof ApiError&&e.status<500){setPending(null);sessionStorage.removeItem('index-pending-checkout');setError(e.message);}else setError('The confirmation response was interrupted. Retry confirmation to recover the original order.');}
    finally{mutation.current=false;setBusy(false);await refresh().catch(e=>setError(e.message));}
  }
  const remaining=(expires:number)=>{const seconds=Math.max(0,Math.ceil((expires-now)/1000));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;};
  const categories=['All books',...new Set(products.map(p=>p.category))];
  return <>
    <div className="demo-banner">PORTFOLIO DEMO <span>Sample prices and inventory. No payment or shipping.</span></div>
    <header className="site-header"><a className="brand" href="/" aria-label="Index Books home"><svg width="30" height="35" viewBox="0 0 30 35" aria-hidden="true"><path d="M3 1v31h8V1M17 1v31h8V1" fill="none" stroke="currentColor" strokeWidth="3"/></svg>index<span>books</span></a><nav aria-label="Main"><a href="#collection">Collection</a><a href="#about">About this demo</a></nav><button className="bag-button" onClick={()=>{setBagOpen(true);setError('');}}>Bag <span>{count}</span></button></header>
    <main id="collection"><div className="collection-heading"><div><p className="eyebrow">THE COLLECTION</p><h1>Books.</h1></div><p>{products.length} titles <span>•</span> Prices in CAD</p></div>
      <div className="toolbar"><div className="categories" aria-label="Book categories">{categories.map(name=><button key={name} className={name===category?'active':''} aria-pressed={category===name} onClick={()=>setCategory(name)}>{name}</button>)}</div><label className="search"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input aria-label="Search titles or authors" placeholder="Title or author" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
      {error&&!selected&&!bagOpen&&<p className="error" role="alert">{error}</p>}
      <p className="sr-only" role="status">{message}</p>
      <section className="book-grid" aria-label="Available books">{filtered.map(product=><article className="book-card" key={product.id}><button className="cover-button" aria-label={`View ${shortTitle(product.title)}`} onClick={()=>{setSelected(product);setQuantity(1);setError('');}}><Cover product={product}/></button><div className="book-info"><div><h2><button onClick={()=>{setSelected(product);setQuantity(1);setError('');}}>{shortTitle(product.title)}</button></h2><p>{product.author}</p></div><strong>{money(product.price_cents)}</strong></div><div className="stock-line"><span className={product.available===0?'out':product.available<=2?'low':''}>{product.available===0?'Currently unavailable':product.available<=2?`Only ${product.available} available`:`${product.available} available`}</span><button disabled={busy||!!pending||product.available===0} onClick={()=>reserve(product,(cart?.items.find(item=>item.product_id===product.id)?.quantity??0)+1)}>Reserve a copy</button></div></article>)}</section>
      {!filtered.length&&<div className="empty"><h2>No matching books</h2><button onClick={()=>{setQuery('');setCategory('All books');}}>Clear filters</button></div>}
      <section id="about" className="about"><h2>About this demo</h2><p>Book titles, authors and first-publication years come from <a href="https://openlibrary.org/dev/docs/api/search" target="_blank" rel="noreferrer">Open Library</a>. The cover designs, prices and stock counts were created for this portfolio project.</p><p>Reserving holds available stock for three minutes. Checkout creates a local demo order; it never collects a payment.</p></section>
    </main><footer><span>Index Books · Independent portfolio project</span><span>React / TypeScript / Node / SQLite</span></footer>
    <dialog ref={detailRef} className="detail-dialog" onCancel={()=>setSelected(null)} onClose={()=>setSelected(null)}>{selected&&<><button className="close" onClick={()=>setSelected(null)} aria-label="Close book details">×</button><div className="detail-layout"><Cover product={selected}/><div className="detail-copy"><p className="eyebrow">{selected.category.toUpperCase()}</p><h2>{shortTitle(selected.title)}</h2><p className="detail-author">{selected.author}</p><p className="detail-price">{money(selected.price_cents)} <span>CAD · demo price</span></p><dl><div><dt>First published</dt><dd>{selected.first_publish_year}</dd></div><div><dt>Available now</dt><dd>{products.find(p=>p.id===selected.id)?.available??0} copies</dd></div></dl><a className="metadata" href={selected.source_url} target="_blank" rel="noreferrer">View source metadata</a><label className="quantity">Quantity<select value={quantity} disabled={busy||!!pending} onChange={e=>setQuantity(Number(e.target.value))}>{[1,2,3,4,5].map(q=><option value={q} key={q}>{q}</option>)}</select></label>{error&&<p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy||!!pending||(products.find(p=>p.id===selected.id)?.available??0)===0} onClick={()=>reserve(selected,quantity)}>{busy?'Reserving…':'Reserve for 3 minutes'}</button><p className="detail-note">This sets the quantity held for this title. Existing holds keep their original expiry.</p></div></div></>}</dialog>
    <dialog ref={bagRef} className="bag-dialog" onCancel={()=>setBagOpen(false)} onClose={()=>setBagOpen(false)}><div className="bag-header"><h2>{order?'Order confirmed':'Your bag'}</h2><button className="close" onClick={()=>setBagOpen(false)} aria-label="Close bag">×</button></div>{error&&<p className="error" role="alert">{error}</p>}
      {order?<div className="confirmation"><div className="confirmation-icon" aria-hidden="true">✓</div><h3>Demo order confirmed</h3><p>No payment was collected.</p><dl><div><dt>Order reference</dt><dd className="order-id">{order.id}</dd></div></dl><div className="receipt">{order.items.map((item,index)=><div key={index}><span>{shortTitle(item.title)} × {item.quantity}</span><strong>{money(item.line_total_cents)}</strong></div>)}<div className="receipt-total"><span>Demo subtotal</span><strong>{money(order.total_cents)}</strong></div></div><button className="primary" onClick={()=>{setOrder(null);setBagOpen(false);}}>Continue browsing</button></div>:<>
      <p className="bag-intro">{pending?'Confirmation pending. Retry the same request before changing your bag.':'Copies are held until the timer runs out.'}</p>{cart?.items.length?<div className="bag-items">{cart.items.map(item=><article className="bag-item" key={item.id}><Cover product={item} small/><div className="bag-item-copy"><h3>{shortTitle(item.title)}</h3><p>{item.author}</p><div className="bag-item-quantity"><span>{item.quantity} × {money(item.price_cents)}</span><strong>{money(item.quantity*item.price_cents)}</strong></div><div className="hold-line"><span className="hold-time">Held for {remaining(item.expires_at)}</span><button disabled={busy||!!pending} onClick={()=>remove(item.product_id)}>Remove</button></div></div></article>)}</div>:<div className="bag-empty"><h3>{pending?'Recover your confirmation':'Your bag is empty'}</h3><p>{pending?'A retry returns the original order if it was already created.':'Reserve an available copy to begin.'}</p></div>}
      <div className="checkout"><div className="subtotal"><span>Demo subtotal</span><strong>{money(pending?.total_cents??cart?.total_cents??0)}</strong></div><p>No payment, tax calculation or shipping is performed.</p><button className="primary" disabled={busy||(!pending&&(!cart?.items.length||cart.items.some(item=>item.expires_at<=now)))} onClick={checkout}>{busy?'Please wait…':pending?'Retry confirmation':'Confirm demo order'}</button><button className="continue" onClick={()=>setBagOpen(false)}>Continue browsing</button></div></>}
    </dialog>
  </>;
}
createRoot(document.getElementById('root')!).render(<App/>);
