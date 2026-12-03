import { fail, identity, input, json, now } from './http.js';

function validateToken(token) {
  return (
    typeof token === 'string' &&
    token.length <= 512 &&
    /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)
  );
}

export async function notifications(req, env, path) {
  if (req.method !== 'POST') {
    fail(405, 'Method not allowed.');
  }

  const userId = await identity(req, env, 'google');
  const data = await input(req);

  if (!validateToken(data?.expoPushToken)) {
    fail(400, 'A valid Expo push token is required.');
  }

  if (!['ios', 'android'].includes(data?.platform)) {
    fail(400, 'Platform must be ios or android.');
  }

  const timestamp = now();

  if (path === '/api/notifications/register') {
    await env.DB.prepare(`
      INSERT INTO notification_devices
        (id, user_id, expo_push_token, platform, created_at, updated_at, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(expo_push_token) DO UPDATE SET
        user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = excluded.updated_at,
        is_active = 1
    `).bind(
      crypto.randomUUID(),
      userId,
      data.expoPushToken,
      data.platform,
      timestamp,
      timestamp
    ).run();

    return json({ ok: true });
  }

  if (path === '/api/notifications/unregister') {
    await env.DB.prepare(`
      UPDATE notification_devices
      SET is_active = 0, updated_at = ?
      WHERE user_id = ? AND expo_push_token = ?
    `).bind(timestamp, userId, data.expoPushToken).run();

    return json({ ok: true });
  }

  fail(404, 'Unknown notification action.');
}