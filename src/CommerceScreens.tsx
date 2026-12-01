import {isLiveStore,storeCheckout} from '../mobile/src/core/storeCheckout';
import { BrandLink } from './StoreNavigation';
import { ThemeSettings } from './Appearance';
import { privacyPolicyPath, profileHelp } from '../mobile/src/core/profileOptions';
import { ProfileAccount } from './ProfileAccount';
import { LocalDataTools } from './LocalDataTools';
import { CatalogueImage } from './CatalogueImage';
import { useRef, useState } from 'react';
import { money, productPath, type Product, type Brand } from './domain';
import { resolveLine, checkoutReady, totals, MAX_QUANTITY, type CartLine, type CommerceState, type CommerceAction } from './commerce';
type Shared = {
    state: CommerceState;
    dispatch: (action: CommerceAction) => Promise<boolean>;
    products: Product[];
};
function Total({ lines }: {
    lines: {
        price: number;
        currency: string;
        quantity: number;
    }[];
}) { return <div className="currency-totals">{totals(lines).map(t => <strong key={t.currency}>{money(t.amount, t.currency)}</strong>)}</div>; }
function Prices({ lines, products }: {
    lines: CartLine[];
    products: Product[];
}) { return <Total lines={lines.flatMap(l => { const { variant } = resolveLine(l, products); return variant ? [{ price: Number(variant.amount), currency: variant.currency, quantity: l.quantity }] : []; })}/>; }
export function CartScreen({ state, dispatch, products }: Shared) {
    const groups = [...new Set(state.cart.map(l => l.brandId || 'legacy'))];
    return <section className="commerce-page"><p className="eyebrow">YOUR LOCAL SELECTION</p><h1>Your cart.</h1><p>{state.cart.reduce((n, l) => n + l.quantity, 0)} pieces retained in this browser. Each store has its own basket and checkout.</p>{!state.cart.length && <div className="commerce-empty"><h2>Your cart is empty.</h2><BrandLink className="primary" href="#/">Browse your stores</BrandLink></div>}
 {groups.map(id => { const lines = state.cart.filter(l => (l.brandId || 'legacy') === id), ready = checkoutReady(lines, products); return <section className="commerce-panel" key={id} aria-label={(lines[0].brandName || 'Unavailable store') + ' cart'}><h2>{lines[0].brandName || 'Legacy cart items'}</h2>{lines.map((line, i) => { const { product: p, variant: v, available } = resolveLine(line, products); return <article className={'cart-line ' + (!available ? 'unavailable' : '')} key={line.productId + line.size + i}><div>{p?.image && <BrandLink href={productPath(p.id)}><CatalogueImage key={p.image} src={p.image} alt={p.name} referrerPolicy="no-referrer"/></BrandLink>}</div><div className="cart-line-info"><h3>{p?.name || line.name || 'Unavailable item'}</h3><p>{line.size}</p>{v && <p className="fine">{Object.entries(v.options).map(([name, value]) => name + ': ' + value).join(' · ')}</p>}{v ? <p>{money(Number(v.amount), v.currency)} each</p> : <p>Price unavailable</p>}{!available && <p role="status">Unavailable — store disabled, catalogue unavailable, or variant no longer offered. This item is preserved.</p>}<div className="quantity-control"><button aria-label="Decrease quantity" disabled={line.quantity === 1} onClick={() => dispatch({ type: 'adjust', productId: line.productId, size: line.size, variantKey: line.variantKey, delta: -1 })}>−</button><span aria-label="Quantity">{line.quantity}</span><button aria-label="Increase quantity" disabled={line.quantity === MAX_QUANTITY} onClick={() => dispatch({ type: 'adjust', productId: line.productId, size: line.size, variantKey: line.variantKey, delta: 1 })}>+</button></div><button className="remove-line" onClick={() => dispatch({ type: 'remove', productId: line.productId, size: line.size, variantKey: line.variantKey })}>Remove item</button></div></article>; })}<div className="brand-subtotal"><span>Known catalogue amounts</span><Prices lines={lines} products={products}/></div>{ready ? <BrandLink className="primary" href={'#/checkout/' + encodeURIComponent(id)}>{isLiveStore(id)?'Review basket':'Demo checkout'} · {lines[0].brandName}</BrandLink> : <p>Checkout unavailable until every variant is available in one currency. Re-enable or retry the store, or remove unavailable items yourself.</p>}</section>; })}<p className="demo-note">Each merchant sets payment methods, delivery options and final charges at checkout.</p></section>;
}
export function CheckoutScreen({ state, dispatch, products, brandId, go }: Shared & {
    brandId: string;
    go: (path: string) => void;
}) {
    const lines = state.cart.filter(l => l.brandId === brandId), ready = checkoutReady(lines, products), submitted = useRef(false), [busy, setBusy] = useState(false);
    const [error,setError]=useState('');
    const live=isLiveStore(brandId);
    async function openStore(){
      if(!ready||submitted.current)return;
      submitted.current=true;setBusy(true);setError('');
      try {location.assign(await storeCheckout(fetch,brandId,lines));}
      catch {setError('Couldn’t open checkout. Your basket is saved.');}
      finally {submitted.current=false;setBusy(false);}
    }
    const complete = async () => { if (!ready || submitted.current)
        return; submitted.current = true; setBusy(true); const id = 'DEMO-' + crypto.randomUUID(); if (await dispatch({ type: 'checkout', brandId, catalogue: products, id, date: new Date().toISOString() }))
        go('/orders/' + id);
    else {
        submitted.current = false;
        setBusy(false);
    } };
    return <section className="commerce-page checkout-page"><p className="eyebrow">{live ? lines[0]?.brandName : 'LOCAL DEMO CHECKOUT'}</p><h1>Review your selection.</h1><div className="commerce-panel">{lines.map(l => { const { product: p, variant: v } = resolveLine(l, products); return <div className="checkout-line" key={l.productId + (l.variantKey || l.size)}>{p?.image && <CatalogueImage key={p.image} src={p.image} alt={p.name}/>}<div><strong>{p?.name || l.name || 'Unavailable item'}</strong><p>{l.size} · Quantity {l.quantity}</p></div>{v && <strong>{money(Number(v.amount) * l.quantity, v.currency)}</strong>}</div>; })}<Prices lines={lines} products={products}/><p className="demo-note">{live?'Your merchant calculates delivery and collects payment securely on Shopify.':'Creates a record only in this browser. No request is sent to Shopify or Mock Shop, no stock is reserved and no payment is taken.'}</p>{!ready && <p role="alert">Checkout unavailable. All items must be available from the enabled store in a single currency.</p>}<button className="primary wide" disabled={!ready || busy} onClick={live?openStore:complete}>{live?'Continue to store checkout':'Place demo order'}</button>{error&&<p role="alert">{error}</p>}<BrandLink className="text-action" href="#/cart">Cancel and keep shopping</BrandLink></div></section>;
}
export function OrdersScreen({ state, orderId }: {
    state: CommerceState;
    orderId?: string;
}) {
    const [filter, setFilter] = useState('All');
    const order = state.orders.find(o => o.id === orderId);
    const storeIds = [...new Set(state.orders.map(o => o.brandId))];
    if (orderId)
        return <section className="commerce-page">{!order ? <h1>Order not found in this browser.</h1> : <><h1>{order.legacy ? 'Earlier demo order' : 'Demo order placed'}</h1><p>{order.legacy ? 'Preserved from the previous catalogue. This is your historical demo snapshot.' : 'Saved locally. No payment taken or order sent to a merchant.'}</p><div className="commerce-panel"><h2>{order.brandName || order.brandId}</h2><dl className="order-metadata"><dt>Order ID</dt><dd>{order.id}</dd><dt>Recorded</dt><dd>{new Date(order.date).toLocaleString()}</dd></dl><p>{order.legacy ? 'Historical status: ' + order.status : 'Recorded locally · No shipment or tracking'}</p>{order.lines.map((l, i) => <div className="checkout-line" key={i}>{!order.legacy && l.image && <CatalogueImage key={l.image} src={l.image} alt={l.name}/>}<div><strong>{l.name}</strong><p>{l.size} · Quantity {l.quantity}</p></div><strong>{money(l.price * l.quantity, l.currency)}</strong></div>)}<Total lines={order.lines}/><BrandLink className="primary" href="#/orders">View all orders</BrandLink></div></>}</section>;
    const orders = state.orders.filter(o => filter === 'All' || o.brandId === filter);
    return <section className="commerce-page"><p className="eyebrow">YOUR RECORDS</p><h1>Orders.</h1><p>Only demo orders placed in this browser. No seeded examples or real purchases.</p><label>Filter orders by store<select value={filter} onChange={e => setFilter(e.target.value)}><option value="All">All stores</option>{storeIds.map(id => <option key={id} value={id}>{state.orders.find(o => o.brandId === id)?.brandName || id}</option>)}</select></label>{!orders.length && <div className="commerce-empty"><h2>No demo orders yet.</h2><BrandLink className="primary" href="#/">Browse onboarded stores</BrandLink></div>}<div className="order-grid">{orders.map(o => <BrandLink className="order-card commerce-panel" href={'#/orders/' + encodeURIComponent(o.id)} key={o.id}><p className="eyebrow">{o.legacy ? 'PRESERVED EARLIER DEMO' : 'YOUR DEMO ORDER'}</p><h2>{o.brandName || o.brandId}</h2><p>{new Date(o.date).toLocaleString()}</p><p>{o.lines.reduce((n, l) => n + l.quantity, 0)} pieces</p><Total lines={o.lines}/><span>View order →</span></BrandLink>)}</div>{state.legacySamples.length > 0 && <p className="legacy-note">{state.legacySamples.length} old seeded examples retained in the storage archive, excluded from your orders.</p>}</section>;
}
export function ProfileScreen({ state, dispatch, saved, followed, products, brands, unfollow, marketplace, clearHistory, hasHistory }: Shared & {
  saved: string[]; followed: string[]; brands: Brand[]; marketplace: boolean; clearHistory: () => Promise<void>; hasHistory: boolean; unfollow: (id: string) => void;
}) {
  const [preferences, setPreferences] = useState(state.preferences);
  const [message, setMessage] = useState('');
  const [privacyMessage,setPrivacyMessage] = useState('');
  const knownSaved = saved.filter(id => products.some(product => product.id === id));
  const bagCount = state.cart.reduce((total,line) => total + line.quantity,0);
  return <section className="commerce-page profile-page">
    <h1>Your profile</h1>
    <ProfileAccount />
    <h2>Shopping</h2>
    <div className="profile-links">
      <BrandLink href="#/orders"><strong>{state.orders.length}</strong><span>Your demo orders</span></BrandLink>
      <BrandLink href="#/saved"><strong>{knownSaved.length}</strong><span>Available saved pieces</span></BrandLink>
      <BrandLink href="#/cart"><strong>{bagCount}</strong><span>Your bag</span></BrandLink>
    </div>
    <section className="commerce-panel"><h2>Try-on studio</h2><p>Revisit pieces and stores you explored and choose your next look.</p>
      <BrandLink className="secondary" href="#/try">Open Try On</BrandLink>
    </section>
    <section className="commerce-panel"><h2>Followed stores</h2>
      {brands.filter(store => followed.includes(store.id)).map(store => <div className="profile-store" key={store.id}>
        <BrandLink href={'#/brand/' + store.id}>{store.name}</BrandLink>
        <button className="text-action" onClick={()=>unfollow(store.id)} aria-label={'Unfollow '+store.name}>Unfollow</button>
      </div>)}
      {!brands.some(store=>followed.includes(store.id)) && <p>No available followed stores.</p>}
      {followed.filter(id=>!brands.some(store=>store.id===id)).map(id=><div className="unavailable-reference" key={id}>
        <span>Unavailable followed store: {id}</span><button className="secondary" onClick={()=>unfollow(id)}>Unfollow {id}</button></div>)}
      <BrandLink className="secondary" href="#/brands">Explore stores</BrandLink>
    </section>
    <ThemeSettings />
    <form className="commerce-panel preferences" onSubmit={async e=>{
      e.preventDefault();
      setMessage(await dispatch({type:'preferences',value:preferences})?'Preferences saved in this browser.':'Preferences were not saved. Check the storage message.');
    }}>
      <h2>Your preferences</h2>
      <label>Favourite style<select value={preferences.style} onChange={e=>setPreferences({...preferences,style:e.target.value})}>
        {['','Everyday','Minimal','Statement'].map(s=><option key={s} value={s}>{s||'Not selected'}</option>)}</select></label>
      <label>Preferred fit<select value={preferences.fit} onChange={e=>setPreferences({...preferences,fit:e.target.value})}>
        {['','Relaxed','Regular','Fitted'].map(s=><option key={s} value={s}>{s||'Not selected'}</option>)}</select></label>
      <button className="primary" type="submit">Save preferences</button>{message && <p role="status">{message}</p>}
    </form>
    <section className="commerce-panel"><h2>Help &amp; privacy</h2>
      <p><a href={privacyPolicyPath}>Privacy policy</a></p>
      {hasHistory && <button className="secondary" onClick={async()=>{
        if (!window.confirm('Clear the recently viewed products and stores on this browser?')) return;
        try { await clearHistory();setPrivacyMessage('Browsing history cleared.'); }
        catch { setPrivacyMessage('Could not clear browsing history. Try again.'); }
      }}>Clear browsing history</button>}
      {privacyMessage && <p role="status">{privacyMessage}</p>}
      {profileHelp.map(({question,answer})=><details className="profile-faq" key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <LocalDataTools />
    <section className="commerce-panel"><h2>For brand owners</h2>
      <BrandLink className="secondary" href="#/owner">Brand-owner dashboard</BrandLink>
      {!marketplace && <div className="profile-actions"><BrandLink href="#/merchant">Manage demo stores</BrandLink>
        <BrandLink href="#/login-demo">Preview WhatsApp OTP login</BrandLink></div>}
    </section>
  </section>;
}
