import { useEffect, useState } from 'react';
import { beginSignIn, signInMessage, type Provider } from '../mobile/src/core/providerSignIn';

export function useBrowserSignIn() {
  const [openingProvider, setOpeningProvider] = useState<Provider | null>(null);

  useEffect(() => {
    function restoreSignInForm(event: PageTransitionEvent) {
      // Back can restore the form with the state it had when the provider opened.
      if (event.persisted) setOpeningProvider(null);
    }

    window.addEventListener('pageshow', restoreSignInForm);
    return () => window.removeEventListener('pageshow', restoreSignInForm);
  }, []);

  async function openSignIn(provider: Provider, shop?: string, studio = false, deleteAccount = false) {
    setOpeningProvider(provider);
    try {
      const { url } = await beginSignIn(fetch, location.origin, 'web', provider, shop);
      try {
        if (studio) sessionStorage.setItem('fc.signin.try', location.hash);
        else sessionStorage.removeItem('fc.signin.try');
        if (deleteAccount) sessionStorage.setItem('fc.signin.delete', '1');
        else sessionStorage.removeItem('fc.signin.delete');
      } catch { /* Sign-in still works without session storage. */ }
      location.assign(url);
    } catch (error) {
      setOpeningProvider(null);
      throw error;
    }
  }

  return { openingProvider, openSignIn };
}

// Only the server cookie establishes identity. The URL marker supplies feedback after the redirect.
export function takeSignInResult() {
  const url = new URL(location.href);
  const status = url.searchParams.get('signin');
  if (status !== null) {
    url.searchParams.delete('signin');
    history.replaceState(history.state, '', url);
  }
  return {returned: status === 'success', message: signInMessage(status)};
}
