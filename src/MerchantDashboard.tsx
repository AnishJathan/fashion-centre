
import { useEffect, useState } from 'react';
import { BrandLink } from './StoreNavigation';
import { canonicalShop } from './merchant';
import { takeSignInResult, useBrowserSignIn } from './providerSignIn';
import { merchantSession } from '../mobile/src/core/providerSignIn';
import {
  parseMerchantReadiness,
  storefrontPublicationError,
  storefrontRetryMessage,
  type MerchantReadiness,
} from '../mobile/src/settingsPresentation';
import { loadMerchantCatalogue, money, type Brand } from './domain';
import './merchant.css';

export function MerchantDashboard() {
  const [shop, setShop] = useState('');
  const [checked, setChecked] = useState(false);
  const [activeShop, setActiveShop] = useState('');
  const [working, setWorking] = useState(false);
  const { openingProvider, openSignIn } = useBrowserSignIn();
  const busy = working || openingProvider !== null;
  const [authError, setAuthError] = useState('');
  const [publicationError, setPublicationError] = useState('');

  const [data, setData] = useState<MerchantReadiness | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  const [catalogue, setCatalogue] = useState<Brand | null>(null);
  const [catalogueError, setCatalogueError] = useState('');

  const domain = canonicalShop(shop);

  useEffect(() => {
    const abort = new AbortController();
    const result = takeSignInResult();

    setAuthError(result.message);

    merchantSession(fetch, abort.signal)
      .then(value => {
        if (abort.signal.aborted) return;

        setActiveShop(value);

        if (!value && result.returned) {
          setAuthError('Couldn’t confirm your merchant session. Please sign in again.');
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setAuthError('Couldn’t check your merchant session. Please try again.');
        }
      });

    return () => abort.abort();
  }, []);

  useEffect(() => {
    const abort = new AbortController();

    setData(null);
    setError('');

    fetch('/api/merchant/shopify/readiness', {
      signal: abort.signal,
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then(async response => {
        if (!response.ok) throw new Error();

        const next = parseMerchantReadiness(await response.json());
        if (!abort.signal.aborted) setData(next);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setError('Connection readiness is unavailable. Installation remains blocked.');
        }
      });

    return () => abort.abort();
  }, [retry]);

  useEffect(() => {
    if (!activeShop || !data) {
      setCatalogue(null);
      return;
    }

    const abort = new AbortController();

    setCatalogue(null);
    setCatalogueError('');

    loadMerchantCatalogue(activeShop, abort.signal)
      .then(value => {
        if (!abort.signal.aborted) setCatalogue(value);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setCatalogueError('Could not load products for this store.');
        }
      });

    return () => abort.abort();
  }, [activeShop, data]);

  async function signIn() {
    setChecked(true);
    setAuthError('');

    if (!domain || busy || !data?.ready) return;

    try {
      await openSignIn('shopify', domain);
    } catch (cause) {
      setAuthError(
        cause instanceof Error ? cause.message : 'Couldn’t sign in with Shopify.'
      );
    }
  }

  async function signOut() {
    setWorking(true);
    setAuthError('');

    try {
      const response = await fetch('/api/auth/sign-in/shopify/logout', {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) throw new Error();

      setActiveShop('');
      setPublicationError('');
      setCatalogue(null);
      setChecked(false);
      setRetry(value => value + 1);
    } catch {
      setAuthError('Couldn’t sign out of Shopify. Please try again.');
    } finally {
      setWorking(false);
    }
  }

  async function togglePublication() {
    if (!activeShop || busy || !data) return;

    setWorking(true);
    setPublicationError('');

    try {
      const response = await fetch('/api/merchant/shopify/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ published: !data.published }),
      });

      const message = await storefrontPublicationError(response);
      if (message) {
        setPublicationError(message);
        return;
      }

      setRetry(value => value + 1);
      window.dispatchEvent(new Event('store-directory-changed'));
    } catch {
      setPublicationError(storefrontRetryMessage);
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="owner-page">
      <p className="eyebrow">Fashion Centre for brands</p>
      <h1>Your brand. A new place to be discovered.</h1>
      <p className="owner-lead">
        Sign in with your Shopify store to access your merchant account.
      </p>

      <div className="owner-grid">
        <article className="owner-card">
          <h2>Merchant sign-in</h2>

          {activeShop ? (
            <>
              <span className="owner-badge">Connected</span>
              <p>Signed in to <strong>{activeShop}</strong></p>

              <button
                className="secondary"
                disabled={busy}
                onClick={signOut}
              >
                Sign out of merchant account
              </button>
            </>
          ) : (
            <form
              onSubmit={event => {
                event.preventDefault();
                void signIn();
              }}
            >
              <label htmlFor="shop-domain">Shopify store domain</label>

              <input
                id="shop-domain"
                value={shop}
                placeholder="your-brand.myshopify.com"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
                onChange={event => {
                  setShop(event.target.value);
                  setChecked(false);
                  setAuthError('');
                }}
                aria-invalid={checked && !domain}
                aria-describedby="domain-help"
              />

              <p id="domain-help" className="fine">
                Use your original .myshopify.com domain.
              </p>

              <button
                className="secondary"
                type="button"
                onClick={() => setChecked(true)}
              >
                Check domain
              </button>

              {checked && (
                <p role={domain ? 'status' : 'alert'}>
                  {domain
                    ? `Domain format valid: ${domain}. Ownership has not been verified.`
                    : 'Enter only a valid store.myshopify.com domain, without a URL scheme, path or port.'}
                </p>
              )}

              <button
                className="primary wide"
                type="submit"
                disabled={busy || !domain || !data?.ready}
              >
                {openingProvider === 'shopify' ? 'Opening Shopify…' : 'Sign in with Shopify'}
              </button>
            </form>
          )}

          {authError && (
            <p role="alert" className="login-error">{authError}</p>
          )}
        </article>

      <article className="owner-card">
        <h2>Connection readiness</h2>

        {!data && !error && (
          <p role="status">Checking server readiness…</p>
        )}

        {error && <p role="alert">{error}</p>}

        {data && (
          <>
            <p>
              {data.ready
                ? 'The server reports that the installation prerequisites are ready.'
                : 'Installation is blocked until these prerequisites are completed:'}
            </p>

            {data.blockers.length > 0 && (
              <ul>
                {data.blockers.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </>
        )}

        <button
          className="secondary"
          onClick={() => setRetry(value => value + 1)}
        >
          Refresh readiness
        </button>

        {(!data || !data.ready) && (
            <button
              className="primary"
              type="button"
              disabled
            >
              Connect Shopify — setup required
            </button>
          )}
        <h3>Connected stores</h3>

        <p>{activeShop || 'No stores connected yet.'}</p>
       </article>
      </div>

      {activeShop && (
        <section className="owner-card">
          <h2>Products from {activeShop}</h2>

          {data && (
            <>
              <h3>Storefront publication</h3>
              <p>
                {data.published
                  ? 'Your collection is visible to shoppers.'
                  : 'Your collection is not currently published.'}
              </p>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void togglePublication()}
              >
                {data.published ? 'Unpublish store' : 'Publish store'}
              </button>
              {publicationError && <p role="alert">{publicationError}</p>}
            </>
          )}

          {catalogueError && <p role="alert">{catalogueError}</p>}
          {!catalogue && !catalogueError && (
            <p role="status">Loading products…</p>
          )}
          {catalogue?.products.length === 0 && <p>No products found.</p>}

          <div className="owner-products">
            {catalogue?.products.map(product => (
              <div key={product.id} className="owner-product">
                {product.image && (
                  <img src={product.image} alt={product.name} loading="lazy" />
                )}
                <strong>{product.name}</strong>
                {product.variants[0] && (
                  <span>
                    {money(
                      product.variants[0].amount,
                      product.variants[0].currency
                    )}
                  </span>
                )}
                {product.url && (
                  <a href={product.url} target="_blank" rel="noopener noreferrer">
                    View on store →
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <aside className="owner-demo">
        <h2>Explore the experience today</h2>
        <p>Browse fictional catalogues with a demo store.</p>
        <BrandLink className="primary" href="#/merchant">
          Explore demo stores
        </BrandLink>
      </aside>
    </section>
  );
}
