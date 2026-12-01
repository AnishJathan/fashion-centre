
import { lazy, Suspense, useEffect } from 'react';

import { createRoot } from 'react-dom/client';

import { App } from './App';

import { restoreShoppingStorage } from './browserStorage';

import { ThemeProvider } from './Appearance';
import {accountDeletionPath, privacyPolicyPath} from '../mobile/src/core/profileOptions';

import './style.css';

import './commerce.css';

import './catalogue.css';

import './login.css';

import './theme.css';

import './desktop.css';

const PublicAccountPages = lazy(() => import('./PublicAccountPages'));

// Restore the originating studio before the account page consumes the OAuth result.
try {
  const url = new URL(location.href);
  const target = sessionStorage.getItem('fc.signin.try');

  if (
    url.searchParams.has('signin') &&
    url.hash === '#/login' &&
    sessionStorage.getItem('fc.signin.delete') === '1'
  ) {
    sessionStorage.removeItem('fc.signin.delete');
    url.pathname = accountDeletionPath;
    url.hash = '';
    history.replaceState(null, '', url);
  } else if (
    url.searchParams.has('signin') &&
    target &&
    /^#\/try(?:\?brand=[a-z0-9-]+)?$/.test(target)
  ) {
    sessionStorage.removeItem('fc.signin.try');
    url.hash = target;
    history.replaceState(null, '', url);
  }
} catch {
  /* Session storage is optional. */
}

const container = document.getElementById('app');

if (!container) {
  throw new Error('Missing application mount element');
}

function LaunchComplete() {
  useEffect(() => {
    const launch = document.getElementById('launch-reveal');
    if (!launch) return;

    launch.classList.add('launch-ready');

    const finish = () => launch.remove();

    launch.addEventListener('animationend', event => {
      if (event.target === launch) finish();
    });

    const fallback = window.setTimeout(finish, 1300);

    return () => clearTimeout(fallback);
  }, []);

  return null;
}

const root = createRoot(container);
const pathname = location.pathname.replace(/\/$/, '');
const publicPage = pathname === privacyPolicyPath ? 'privacy'
  : pathname === accountDeletionPath ? 'delete-account' : null;
void restoreShoppingStorage().catch(() => {
  // Browsing still works when the browser blocks persistent storage.
}).then(() => {
  root.render(
    <ThemeProvider>
      {publicPage ? <Suspense fallback={<p role="status">Loading…</p>}><PublicAccountPages page={publicPage} /></Suspense> : <App />}
      <LaunchComplete />
    </ThemeProvider>,
  );
});
