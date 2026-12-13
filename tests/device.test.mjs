// "Remember me" on a device: what stays and what sign-out removes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDeviceStorage, questions } from './helpers.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { config } from '../site/js/config.js';
import { deviceKey, fingerprint, forgetDevice, returning } from '../site/js/device.mjs';

// The marker as this visit page writes it.
const remember = async sub => returning(await fingerprint(sub)) !== null;

const [{ response }] = syntheticUsers(questions, 1, 2026);
const error = code => e => e.code === code;
const aesKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

// One browser with the fake device storage, the in-memory Google rehearsal and a first visit that ticked
// Remember me (as the visit page does: rememberDevice after sign-in) and saved, so the key is on the device.
async function rememberedDevice(t) {
  const device = installDeviceStorage(t);
  const sim = createRehearsal();
  const env = {
    gis: { initTokenClient: options => sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId }) },
    fetch: (url, init) => sim.driveEnv.fetch(url, init),
  };
  const open = () => createDriveStore({ clientId: config.clientId, questions, env });
  const first = open();
  const { owner } = await first.startVisit(null, true);
  assert.equal(await remember(owner.sub), true);
  const phrase = first.generatePhrase();
  await first.save(response, phrase);
  assert.equal(first.remembered, true);
  assert.equal(device.leftovers().length, 2, 'marker and key');
  return { device, open, first, owner };
}
function nothingLeft(device) {
  assert.deepEqual(device.leftovers(), []);
  assert.equal(device.databases.size, 0);
  assert.equal(returning(), null);
}

test('Device: Remember me then signing in again opens history without the phrase', async t => {
  const { device, open, first } = await rememberedDevice(t);
  const marker = returning();
  // The first tab is closed without signing out; a new visit resumes from the marker.
  const second = open();
  await second.startVisit(marker, true);
  assert.deepEqual(await second.history(''), [response]);
  assert.equal(second.remembered, true);
  await second.signOut();
  nothingLeft(device);
});

test('Device: sign-out leaves nothing when Remember me was not ticked this time (case 1)', async t => {
  const { device, open } = await rememberedDevice(t);
  const second = open();
  await second.startVisit(null, false);
  assert.equal(second.remembered, false);
  await second.signOut();
  nothingLeft(device);
});

test('Device: sign-out leaves nothing when the session had already ended (case 2)', async t => {
  const { device, open } = await rememberedDevice(t);
  const ended = open(); // No user: the visit ended or never started in this tab.
  await ended.signOut();
  nothingLeft(device);
});

test('Device: sign-out leaves nothing when the wrapped key changed since it was stored (case 3)', async t => {
  const { device, open, owner } = await rememberedDevice(t);
  await deviceKey(owner.sub, 'an-earlier-wrapped-key', await aesKey());
  const second = open();
  await second.startVisit(returning(), true);
  assert.deepEqual(await second.history(''), [response]);
  await second.signOut();
  nothingLeft(device);
});

test('Device: a changed account forgets the device (case 4)', async t => {
  const { device, open } = await rememberedDevice(t);
  // This device is now remembered for another account; Google's live session is still the first one.
  await forgetDevice();
  assert.equal(await remember('another-account'), true);
  await deviceKey('another-account', 'its-wrapped-key', await aesKey());
  assert.equal(device.leftovers().length, 2);
  await assert.rejects(open().startVisit(returning(), true), error('account_changed'));
  nothingLeft(device);
});

test('Device: a storage failure never blocks sign-out', async t => {
  const { device, first } = await rememberedDevice(t);
  device.state.failLocal = device.state.failDelete = true;
  await first.signOut();
  await assert.rejects(first.history(''), error('sign_in'));
  await assert.doesNotReject(forgetDevice());
});
