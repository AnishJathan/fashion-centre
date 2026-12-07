
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getPlatformProxy } from 'wrangler';
import worker from '../src/index.js';
import { digest, now } from '../src/http.js';

let platform, env;

before(async () => {
  platform = await getPlatformProxy({ persist: false });
  env = platform.env;

  for (const file of ['0001_marketplace.sql', '0002_notifications.sql']) {
    const schema = await readFile(
      new URL('../migrations/' + file, import.meta.url),
      'utf8'
    );

    for (const sql of schema.split(';').filter(s => s.trim())) {
      await env.DB.prepare(sql).run();
    }
  }

  await env.DB.prepare('INSERT INTO users(id) VALUES(?)')
    .bind('notification-user')
    .run();

  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
    .bind(
      await digest('notification-session'),
      'google',
      'notification-user',
      now() + 600
    )
    .run();
});

after(async () => {
  await platform?.dispose();
});

function route(path, init = {}) {
  return worker.fetch(
    new Request('https://fashion.example' + path, init),
    env
  );
}

const token = 'ExponentPushToken[notification-test-device]';
const headers = {
  Cookie: 'fc_session=notification-session',
  'Content-Type': 'application/json'
};

function post(value, requestHeaders = headers) {
  return {
    method: 'POST',
    headers: requestHeaders,
    body: JSON.stringify(value)
  };
}

test('signed-in customer can register an Expo push token', async () => {
  const response = await route(
    '/api/notifications/register',
    post({ expoPushToken: token, platform: 'ios' })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });

  const device = await env.DB.prepare(
    'SELECT * FROM notification_devices WHERE expo_push_token = ?'
  ).bind(token).first();

  assert.equal(device.user_id, 'notification-user');
  assert.equal(device.platform, 'ios');
  assert.equal(device.is_active, 1);
});

test('registering the same token again does not create duplicates', async () => {
  const response = await route(
    '/api/notifications/register',
    post({ expoPushToken: token, platform: 'android' })
  );

  assert.equal(response.status, 200);

  const devices = await env.DB.prepare(
    'SELECT * FROM notification_devices WHERE expo_push_token = ?'
  ).bind(token).all();

  assert.equal(devices.results.length, 1);
  assert.equal(devices.results[0].platform, 'android');
  assert.equal(devices.results[0].is_active, 1);
});

test('unauthenticated customers cannot register tokens', async () => {
  const response = await route(
    '/api/notifications/register',
    post(
      { expoPushToken: token, platform: 'ios' },
      { 'Content-Type': 'application/json' }
    )
  );

  assert.equal(response.status, 401);
});

test('invalid tokens and platforms are rejected', async () => {
  const invalidToken = await route(
    '/api/notifications/register',
    post({ expoPushToken: 'invalid-token', platform: 'ios' })
  );

  assert.equal(invalidToken.status, 400);

  const invalidPlatform = await route(
    '/api/notifications/register',
    post({ expoPushToken: token, platform: 'windows' })
  );

  assert.equal(invalidPlatform.status, 400);
});

test('customer can unregister their own device token', async () => {
  const response = await route(
    '/api/notifications/unregister',
    post({ expoPushToken: token, platform: 'ios' })
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });

  const device = await env.DB.prepare(
    'SELECT * FROM notification_devices WHERE expo_push_token = ?'
  ).bind(token).first();

  assert.equal(device.is_active, 0);
});

test('unregistering a token belonging to another user does not deactivate it', async () => {
  await env.DB.prepare('INSERT INTO users(id) VALUES(?)')
    .bind('another-notification-user')
    .run();

  await env.DB.prepare(`
    INSERT INTO notification_devices
      (id, user_id, expo_push_token, platform, created_at, updated_at, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).bind(
    'another-device',
    'another-notification-user',
    'ExponentPushToken[another-device]',
    'ios',
    now(),
    now()
  ).run();

  const response = await route(
    '/api/notifications/unregister',
    post({ expoPushToken: 'ExponentPushToken[another-device]', platform: 'ios' })
  );

  assert.equal(response.status, 200);

  const device = await env.DB.prepare(
    'SELECT * FROM notification_devices WHERE id = ?'
  ).bind('another-device').first();

  assert.equal(device.is_active, 1);
});
