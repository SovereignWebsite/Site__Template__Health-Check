// What stays on the device: only the sign-in flag (a time, set by the Google visit page, removed at End session, an
// account change or after seven idle days). No key, answer or account detail; sign-in, sign-out and every end of
// session remove whatever an earlier version ("Remember me") left behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDeviceStorage, questions } from './helpers.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { config } from '../site/js/config.js';
import { forgetDevice, rememberSignIn, signInRemembered, SIGNED_IN_FLAG, IDLE_DAYS } from '../site/js/device.mjs';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const error = code => e => e.code === code;

// A browser with the fake device storage and the in-memory Google rehearsal. `otherAccount` makes the Drive grant
// come back for a different Google account than the one signed in.
function browser(t) {
  const device = installDeviceStorage(t);
  const sim = createRehearsal(), state = { otherAccount: false, refuseSilent: false, requests: [] };
  const env = {
    gis: { initTokenClient: options => {
      state.requests.push({ scope: options.scope, prompt: options.prompt });
      if (options.prompt === 'none' && state.refuseSilent) {
        return { requestAccessToken: () => options.callback({ error: 'interaction_required' }) };
      }
      return sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
    } },
    fetch: (url, init) => {
      if (url.endsWith('/userinfo') && state.otherAccount) {
        return Response.json({ sub: 'another-account', email: 'another@example.org', name: 'Another' });
      }
      return sim.driveEnv.fetch(url, init);
    },
  };
  const open = () => createDriveStore({ clientId: config.clientId, questions, env });
  return { device, open, state };
}
// What an earlier version left: the return marker and remembered keys, one of them orphaned by a changed wrapped key.
function earlierVersion(device) {
  device.items.set('health.return.v1', 'an-earlier-marker');
  device.databases.set('health-device-v1', new Map([['keys', new Map([['key-for-this-account', {}], ['orphaned-key', {}]])]]));
  assert.equal(device.leftovers().length, 3);
}
function nothingLeft(device) {
  assert.deepEqual(device.leftovers(), []);
  assert.equal(device.databases.size, 0);
}

test('Device: a full visit stores no key, marker or answer in browser storage', async t => {
  const { device, open } = browser(t);
  const first = open();
  await first.signIn();
  await first.grantDrive();
  await first.save(response);
  assert.deepEqual(await first.history(), [response]);
  nothingLeft(device);
  const second = open();
  await second.signIn();
  await second.grantDrive();
  assert.deepEqual(await second.history(), [response]);
  nothingLeft(device);
});

test('Device: sign-in removes a key remembered by an earlier version, whether or not it was ticked this time (case 1)', async t => {
  const { device, open } = browser(t);
  earlierVersion(device);
  await open().signIn();
  nothingLeft(device);
});

test('Device: sign-out removes everything even when the session had already ended (case 2)', async t => {
  const { device, open } = browser(t);
  earlierVersion(device);
  await open().signOut(); // No user in this tab: the visit ended or never started.
  nothingLeft(device);
});

test('Device: sign-out removes orphaned keys from a changed wrapped key, not only the current one (case 3)', async t => {
  const { device, open } = browser(t);
  const store = open();
  await store.signIn();
  await store.grantDrive();
  earlierVersion(device);
  await store.signOut();
  nothingLeft(device);
});

test('Device: a changed account forgets the device (case 4)', async t => {
  const { device, open, state } = browser(t);
  const store = open();
  await store.signIn();
  earlierVersion(device);
  state.otherAccount = true;
  await assert.rejects(store.grantDrive(), error('account_changed'));
  nothingLeft(device);
});

test('Device: a storage failure never blocks sign-in or sign-out', async t => {
  const { device, open } = browser(t);
  earlierVersion(device);
  device.state.failLocal = device.state.failDelete = true;
  const store = open();
  await store.signIn();
  await store.signOut();
  await assert.rejects(store.history(), error('sign_in'));
  await assert.doesNotReject(forgetDevice());
  assert.doesNotThrow(() => rememberSignIn());
  assert.equal(signInRemembered(), false);
});

const DAY = 24 * 60 * 60 * 1000;

test('Device: the sign-in flag is a time only, read back within seven idle days and removed after', t => {
  const device = installDeviceStorage(t);
  assert.equal(IDLE_DAYS, 7);
  assert.equal(signInRemembered(), false);
  const now = Date.UTC(2026, 11, 13, 1);
  rememberSignIn(now);
  assert.deepEqual([...device.items], [[SIGNED_IN_FLAG, String(now)]]);
  assert.equal(signInRemembered(now + 7 * DAY), true);
  assert.ok(device.items.has(SIGNED_IN_FLAG));
  assert.equal(signInRemembered(now + 7 * DAY + 1), false);
  assert.ok(!device.items.has(SIGNED_IN_FLAG), 'expired: removed');
  // Renewed at each sign-in, so the seven days count from the last one.
  rememberSignIn(now);
  rememberSignIn(now + 6 * DAY);
  assert.equal(signInRemembered(now + 12 * DAY), true);
  for (const bad of ['yes', 'person@example.org', '', '-5', String(now + 2 * DAY)]) {
    device.items.set(SIGNED_IN_FLAG, bad);
    assert.equal(signInRemembered(now), false, bad);
    assert.ok(!device.items.has(SIGNED_IN_FLAG), bad);
  }
});

test('Device: sign-in keeps the sign-in flag; sign-out and a changed account remove it', async t => {
  const { device, open, state } = browser(t);
  rememberSignIn();
  const store = open();
  await store.signIn();
  assert.ok(device.items.has(SIGNED_IN_FLAG));
  await store.signOut();
  assert.ok(!device.items.has(SIGNED_IN_FLAG));
  rememberSignIn();
  const other = open();
  await other.signIn();
  state.otherAccount = true;
  await assert.rejects(other.grantDrive(), error('account_changed'));
  nothingLeft(device);
});

test('Device: a silent sign-in asks Google with prompt none and identity only; a refusal removes nothing', async t => {
  const { device, open, state } = browser(t);
  rememberSignIn();
  const store = open();
  const me = await store.signIn({ silent: true });
  assert.ok(me.email);
  assert.deepEqual(state.requests.at(-1), { scope: 'openid email profile', prompt: 'none' });
  await store.grantDrive();
  assert.equal(state.requests.at(-1).prompt, undefined, 'Drive is asked for normally, from a click');
  state.refuseSilent = true;
  await assert.rejects(open().signIn({ silent: true }), error('sign_in'));
  assert.ok(device.items.has(SIGNED_IN_FLAG));
});
