import {base64url, createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT} from 'jose';
import {verifiedEmail} from './account.js';
import {bytes, digest, now} from './http.js';

export const appleIssuer = 'https://appleid.apple.com';
const keys = createRemoteJWKSet(new URL('/auth/keys', appleIssuer));
const encryptionKeyPattern = /^[A-Za-z0-9_-]{43}$/;

export function appleConfigured(env) {
  return [env.APPLE_SERVICES_ID, env.APPLE_TEAM_ID, env.APPLE_KEY_ID, env.APPLE_PRIVATE_KEY]
    .every(value => typeof value === 'string' && value.trim().length > 0) &&
    encryptionKeyPattern.test(env.APPLE_TOKEN_ENCRYPTION_KEY);
}

function firstName(params) {
  try {
    const name = JSON.parse(params.get('user') || '{}')?.name?.firstName;
    return typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : '';
  } catch {
    return '';
  }
}

async function appleClientSecret(env) {
  const privateKey = await importPKCS8(env.APPLE_PRIVATE_KEY.replaceAll('\\n', '\n').trim(), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({alg: 'ES256', kid: env.APPLE_KEY_ID})
    .setIssuer(env.APPLE_TEAM_ID)
    .setSubject(env.APPLE_SERVICES_ID)
    .setAudience(appleIssuer)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

function appleTokenKey(env) {
  return crypto.subtle.importKey('raw', base64url.decode(env.APPLE_TOKEN_ENCRYPTION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function sealRefreshToken(env, subjectHash, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv, additionalData: bytes(subjectHash)}, await appleTokenKey(env), bytes(token),
  );
  return base64url.encode(iv) + '.' + base64url.encode(new Uint8Array(encrypted));
}

export async function revokeAppleToken(env, subjectHash, sealed) {
  if (!appleConfigured(env)) throw new Error('Apple revocation is unavailable.');
  const [iv, encrypted] = sealed.split('.');
  const token = await crypto.subtle.decrypt(
    {name: 'AES-GCM', iv: base64url.decode(iv), additionalData: bytes(subjectHash)},
    await appleTokenKey(env),
    base64url.decode(encrypted),
  );
  const response = await fetch(new URL('/auth/revoke', appleIssuer), {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: env.APPLE_SERVICES_ID,
      client_secret: await appleClientSecret(env),
      token: new TextDecoder().decode(token),
      token_type_hint: 'refresh_token',
    }),
  });
  if (!response.ok) throw new Error('Apple token revocation failed.');
}

export async function exchangeApple(env, params, binding, callback) {
  const response = await fetch(new URL('/auth/token', appleIssuer), {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      client_id: env.APPLE_SERVICES_ID,
      client_secret: await appleClientSecret(env),
      code: params.get('code'),
      grant_type: 'authorization_code',
      redirect_uri: callback,
    }).toString(),
  });
  if (!response.ok) throw new Error('Apple code exchange failed.');
  const {id_token, refresh_token} = await response.json();
  const {payload} = await jwtVerify(id_token, keys, {
    issuer: appleIssuer,
    audience: env.APPLE_SERVICES_ID,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
    maxTokenAge: '10m',
    clockTolerance: '30s',
  });
  if (typeof payload.sub !== 'string' || !payload.sub || payload.nonce !== await digest('nonce:' + binding)) {
    throw new Error('Apple identity could not be verified.');
  }

  // Apple identities remain distinct from Google and phone identities.
  const subjectHash = await digest(payload.sub);
  const sealed = typeof refresh_token === 'string' && refresh_token.length > 0 && refresh_token.length <= 4096
    ? await sealRefreshToken(env, subjectHash, refresh_token)
    : null;
  const user = await env.DB.prepare(`
    INSERT INTO users(id,apple_sub_hash,first_name,email,apple_refresh_token) VALUES(?,?,?,?,?)
    ON CONFLICT(apple_sub_hash) DO UPDATE SET email=COALESCE(excluded.email,users.email),
      apple_refresh_token=COALESCE(excluded.apple_refresh_token,users.apple_refresh_token)
    RETURNING id
  `).bind(crypto.randomUUID(), subjectHash, firstName(params), verifiedEmail(payload), sealed).first();
  return {subject: user.id, expires: now() + 2592000};
}
