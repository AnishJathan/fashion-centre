import {revokeAppleToken} from './apple.js';
import {cookie, fail, identity, input, json, now} from './http.js';

const photoWriteLease = 300;
const appleRetryPeriod = 7 * 24 * 3600;

export const accountPhotoKey = accountId => 'photos/' + accountId + '.jpg';
export const styleAnalysisPhotoKey = accountId => 'style-analysis/' + accountId + '.jpg';

export async function confirmAccount(req, accountId) {
  if ((await input(req))?.accountId !== accountId) fail(409, 'Your account changed. Sign in again.');
}

export async function withPhotoWrite(env, accountId, write) {
  const time = now();
  const lease = crypto.randomUUID();
  const claim = await env.DB.prepare(`
    INSERT INTO photo_writes (account_id, lease, expires)
    SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id=?)
    ON CONFLICT(account_id) DO UPDATE SET lease=excluded.lease, expires=excluded.expires
    WHERE photo_writes.expires<=?
    RETURNING lease
  `).bind(accountId, lease, time + photoWriteLease, accountId, time).first();
  if (!claim) fail(409, 'A photo change is in progress or your session ended. Try again.');

  try {
    return await write();
  } finally {
    await env.DB.prepare('DELETE FROM photo_writes WHERE account_id=? AND lease=?').bind(accountId, lease).run();
  }
}

export async function removeOrphanedPhoto(env, accountId) {
  try {
    await Promise.all([
      env.PHOTOS.delete(accountPhotoKey(accountId)),
      env.PHOTOS.delete(styleAnalysisPhotoKey(accountId)),
    ]);
  } catch {
    const time = now();
    await env.DB.prepare(`
      INSERT INTO account_deletions (account_id, requested_at, retry_at) VALUES(?,?,?)
      ON CONFLICT(account_id) DO UPDATE SET photo_removed=0
    `).bind(accountId, time, time).run();
  }
}

export async function deleteAccount(req, env, ctx) {
  const accountId = await identity(req, env, 'google');
  await confirmAccount(req, accountId);
  const time = now();
  // A single D1 transaction ends access and records the external cleanup before removing identity data.
  const [enqueued] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO account_deletions (account_id, apple_sub_hash, apple_refresh_token, requested_at, retry_at)
      SELECT id, apple_sub_hash, apple_refresh_token, ?, ? FROM users WHERE id=?
      RETURNING apple_sub_hash IS NOT NULL AS apple, apple_refresh_token IS NOT NULL AS token`).bind(time, time, accountId),
    env.DB.prepare('DELETE FROM codes WHERE phone=(SELECT phone FROM users WHERE id=?)').bind(accountId),
    env.DB.prepare("DELETE FROM sessions WHERE kind='google' AND subject=?").bind(accountId),
    env.DB.prepare("DELETE FROM grants WHERE subject=? AND provider IN ('apple','google')").bind(accountId),
    env.DB.prepare('DELETE FROM predictions WHERE user_id=?').bind(accountId),
     env.DB.prepare('DELETE FROM style_preferences WHERE user_id=?').bind(accountId),
    // Retain anonymous usage counts so removing an account can't reset the shared generation limit.
    env.DB.prepare('UPDATE try_on_attempts SET account_id=NULL, fingerprint=NULL WHERE account_id=?').bind(accountId),
    env.DB.prepare('DELETE FROM users WHERE id=?').bind(accountId),
  ]);
  const request = enqueued.results[0];
  if (!request) fail(401, 'Please sign in.');

  const cleanup = finishAccountDeletion(env, accountId).catch(() => console.warn('Account cleanup will retry.'));
  if (ctx) ctx.waitUntil(cleanup);
  else await cleanup;
  const appleRevocation = request.apple ? (request.token ? 'scheduled' : 'manual') : 'none';
  const result = json({appleRevocation}, 202);
  result.headers.set('Set-Cookie', cookie('fc_session', '', 0));
  return result;
}

async function finishAccountDeletion(env, accountId) {
  const time = now();
  const request = await env.DB.prepare(`UPDATE account_deletions SET retry_at=? WHERE account_id=? AND retry_at<=?
    RETURNING apple_sub_hash, apple_refresh_token, requested_at, photo_removed`).bind(time + photoWriteLease, accountId, time).first();
  if (!request) return;

  if (!request.photo_removed) {
    const writing = await env.DB.prepare('SELECT 1 FROM photo_writes WHERE account_id=? AND expires>?').bind(accountId, time).first();
    if (!writing) {
      try {
        await Promise.all([
          env.PHOTOS.delete(accountPhotoKey(accountId)),
          env.PHOTOS.delete(styleAnalysisPhotoKey(accountId)),
        ]);
        await env.DB.prepare('UPDATE account_deletions SET photo_removed=1 WHERE account_id=?').bind(accountId).run();
      } catch {
        console.warn('Saved photo cleanup will retry.');
      }
    }
  }

  if (request.apple_refresh_token) {
    try {
      if (time < request.requested_at + appleRetryPeriod) {
        await revokeAppleToken(env, request.apple_sub_hash, request.apple_refresh_token);
      }
      await env.DB.prepare('UPDATE account_deletions SET apple_sub_hash=NULL, apple_refresh_token=NULL WHERE account_id=?').bind(accountId).run();
    } catch {
      console.warn('Apple token revocation will retry.');
    }
  }
  await env.DB.prepare('DELETE FROM account_deletions WHERE account_id=? AND photo_removed=1 AND apple_refresh_token IS NULL').bind(accountId).run();
}

export async function retryAccountDeletions(env) {
  const time = now();
  await env.DB.prepare('DELETE FROM photo_writes WHERE expires<=?').bind(time).run();
  const {results} = await env.DB.prepare('SELECT account_id FROM account_deletions WHERE retry_at<=? ORDER BY retry_at LIMIT 5').bind(time).all();
  await Promise.allSettled(results.map(({account_id}) => finishAccountDeletion(env, account_id)));
}

