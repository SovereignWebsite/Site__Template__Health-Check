// Nothing stays on the device: the visit keeps no key or marker in browser storage, and sign-in, sign-out and every
// end of session remove whatever an earlier version ("Remember me") left behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDeviceStorage, questions } from './helpers.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { config } from '../site/js/config.js';
import { forgetDevice } from '../site/js/device.mjs';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const error = code => e => e.code === code;

// A browser with the fake device storage and the in-memory Google rehearsal. `otherAccount` makes the Drive grant
// come back for a different Google account than the one signed in.
function browser(t) {
  const device = installDeviceStorage(t);
  const sim = createRehearsal(), state = { otherAccount: false };
  const env = {
    gis: { initTokenClient: options => sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId }) },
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
});
