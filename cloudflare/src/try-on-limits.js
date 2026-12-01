import {base64url, digest, fail, json, now} from './http.js';

const day = 86400;
const repeatWindow = 600;

function quota(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= 10000 ? number : fallback;
}

export async function reserveTryOn(env, accountId, photoEtag, garment) {
  const time = now();
  const since = time - day;
  const repeatedSince = time - repeatWindow;
  const garmentHash = base64url(await crypto.subtle.digest('SHA-256', await garment.arrayBuffer()));
  const fingerprint = await digest(photoEtag + ':' + garmentHash);
  const id = crypto.randomUUID();
  // D1 evaluates the duplicate check, both limits and the reservation in one write.
  const claimed = await env.DB.prepare(`
    INSERT INTO try_on_attempts (id, account_id, fingerprint, started_at)
    SELECT ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM users WHERE id=?)
      AND NOT EXISTS (
        SELECT 1 FROM try_on_attempts AS attempt LEFT JOIN predictions ON predictions.id=attempt.id
        WHERE account_id=? AND fingerprint=? AND started_at>? AND (started_at>? OR predictions.id IS NULL)
      )
      AND (SELECT COUNT(*) FROM try_on_attempts WHERE account_id=? AND started_at>? AND counts_toward_limit=1) < ?
      AND (SELECT COUNT(*) FROM try_on_attempts WHERE started_at>? AND counts_toward_limit=1) < ?
    RETURNING id
  `).bind(id, accountId, fingerprint, time, accountId, accountId, fingerprint, since, repeatedSince,
    accountId, since, quota(env.TRY_ON_ACCOUNT_LIMIT, 5), since, quota(env.TRY_ON_TOTAL_LIMIT, 100)).first();
  if (claimed) return claimed;

  const existing = await env.DB.prepare(`
    SELECT predictions.id FROM try_on_attempts AS attempt LEFT JOIN predictions ON predictions.id=attempt.id
    WHERE account_id=? AND fingerprint=? AND started_at>? AND (started_at>? OR predictions.id IS NULL)
    ORDER BY started_at DESC LIMIT 1
  `).bind(accountId, fingerprint, since, repeatedSince).first();
  if (existing?.id) return {response: json({id: existing.id})};
  if (existing) return {response: json({
    code: 'try_on_already_submitted',
    message: 'An identical try-on is starting or its outcome is unknown. Check again later.',
  }, 409)};
  if (!await env.DB.prepare('SELECT 1 FROM users WHERE id=?').bind(accountId).first()) fail(401, 'Please sign in.');
  return {response: json({code: 'try_on_limit', message: 'The daily try-on limit has been reached. Try again later.'}, 429)};
}

export async function expireTryOnRecords(env) {
  const time = now();
  const cutoff = time - day;
  await env.DB.batch([
    // A rollback may have added jobs using the earlier Worker.
    env.DB.prepare(`INSERT OR IGNORE INTO try_on_attempts (id, account_id, started_at, counts_toward_limit)
      SELECT id, user_id, ?, 0 FROM predictions`).bind(time),
    env.DB.prepare('DELETE FROM predictions WHERE id IN (SELECT id FROM try_on_attempts WHERE started_at<=?)').bind(cutoff),
    env.DB.prepare('DELETE FROM try_on_attempts WHERE started_at<=?').bind(cutoff),
  ]);
}
