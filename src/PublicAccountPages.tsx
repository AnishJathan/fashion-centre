import {useEffect, useRef, useState} from 'react';
import {
  accountDeletionNotice, accountDeletionPath, appleAccessHelp, privacyPolicyPath, requestAccountDeletion,
} from '../mobile/src/core/profileOptions';
import {parseProfileAccount, type ProfileAccount} from '../mobile/src/profileSession';
import {takeSignInResult} from './providerSignIn';

export default function PublicAccountPages({page}: {page: 'privacy'|'delete-account'}) {
  return (
    <main className="commerce-page public-account-page">
      <p className="eyebrow">Fashion Centre</p>
      <h1>{page === 'privacy' ? 'Privacy policy' : 'Delete your account'}</h1>
      <a className="text-action" href="/#/profile">Back to Profile</a>
      {page === 'privacy' ? <PrivacyPolicy /> : <DeleteAccount />}
      <nav aria-label="Privacy information" className="profile-actions">
        {page === 'privacy' ? <a href={accountDeletionPath}>Delete account</a> : <a href={privacyPolicyPath}>Privacy policy</a>}
        <a href="mailto:sattva.tech.team@gmail.com">Contact Fashion Centre</a>
      </nav>
    </main>
  );
}

function PrivacyPolicy() {
  return (
    <>
      <section className="commerce-panel">
        <h2>Your account and shopping</h2>
        <p>Fashion Centre uses the name, email address or phone number supplied when you sign in to identify your account. We keep these details while your account is active. We use session cookies to keep you signed in for up to 30 days. For Sign in with Apple, we keep an encrypted token so we can revoke access when you delete the account.</p>
        <p>Your shopping bag, followed stores, browsing history and preferences are stored on your device. When you use a Shopify checkout, the merchant and Shopify handle your order, address and payment. Contact the merchant about those records.</p>
      </section>
      <section className="commerce-panel">
        <h2>Saved photos and Try On</h2>
        <p>Photo capture and pose checks run on your device. When you confirm the upload, we save the photo in private Cloudflare storage. We keep your current photo until you replace it, delete it in Profile or delete your account.</p>
        <p>When you confirm a try-on generation, Fashion Centre sends your saved photo and the selected garment image to Pruna to generate the preview. We keep the job reference for about one day. Copies you export are saved on your device.</p>
        <p>Pruna manages the copies it receives. Its published retention schedule lists one hour after prediction for files and results, up to seven days for inference copies, up to 14 days for failed processing queues and up to 30 days for moderation copies. Pruna lists when this schedule applies to each account.</p>
        <p><a href="https://docs.api.pruna.ai/terms">Pruna retention terms</a> · <a href="https://docs.api.pruna.ai/legal-updates">Pruna policy dates</a></p>
      </section>
      <section className="commerce-panel">
        <h2>Deleting your data</h2>
        <p>Account deletion signs you out on all devices and removes your account details and try-on records. We start removing the saved photo immediately and retry incomplete cleanup hourly. For Apple sign-in, we revoke access when we have a token. The deletion confirmation links to Apple’s settings for older sign-ins.</p>
        <p>Database backup history can retain deleted account records for up to 30 days. Pruna processing copies follow its own retention schedule. Contact the Fashion Centre team for help with your data or if you can’t access your account.</p>
      </section>
    </>
  );
}

function DeleteAccount() {
  const [account, setAccount] = useState<ProfileAccount | null>(null);
  const [phase, setPhase] = useState<'checking'|'guest'|'ready'|'error'|'requested'>('checking');
  const [retry, setRetry] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [apple, setApple] = useState<'manual'|'scheduled'|'none'>('none');
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const signIn = takeSignInResult();
    setPhase('checking');
    setMessage(signIn.message);
    void fetch('/api/auth/me', {credentials:'include', cache:'no-store', signal:controller.signal})
      .then(async response => {
        if (response.status === 401) return null;
        const signedIn = response.ok && parseProfileAccount(await response.json());
        if (!signedIn) throw new Error();
        return signedIn;
      })
      .then(signedIn => {
        if (controller.signal.aborted) return;
        setAccount(signedIn);
        setPhase(signedIn ? 'ready' : 'guest');
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhase('error');
      });
    return () => controller.abort();
  }, [retry]);

  async function remove() {
    if (!confirming || !account || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setMessage('');
    try {
      setApple(await requestAccountDeletion(fetch, account.id));
      setAccount(null);
      setPhase('requested');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not request deletion. Try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="commerce-panel">
      {phase === 'requested' ? <>
        <h2>Account deletion requested</h2>
        <p role="status">You’ve been signed out. Fashion Centre will finish cleaning up your saved data.</p>
        {apple === 'manual' && <p>Remove the original Sign in with Apple authorization in your Apple Account settings.</p>}
        {apple !== 'none' && <p><a href={appleAccessHelp}>Manage Sign in with Apple access</a></p>}
      </> : <>
        <p>{accountDeletionNotice}</p>
        {phase === 'checking' && <p role="status">Checking your account…</p>}
        {phase === 'guest' && <a className="primary" href="/?continue=delete-account#/login">Sign in to delete your account</a>}
        {phase === 'error' && <>
          <p role="alert">We couldn’t check your account.</p>
          <button className="secondary" onClick={() => setRetry(value => value + 1)}>Check again</button>
        </>}
        {phase === 'ready' && <>
          <p>Signed in{account?.firstName ? ' as ' + account.firstName : ''}.</p>
          {confirming ? <div className="profile-actions">
            <button className="secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            <button className="primary" disabled={busy} onClick={() => void remove()}>{busy ? 'Requesting deletion…' : 'Confirm account deletion'}</button>
          </div> : <button className="secondary" onClick={() => setConfirming(true)}>Delete account</button>}
        </>}
      </>}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
