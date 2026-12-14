// Review HC65 (cl-1.google.dev on B2, 3d2bfc8): an older signed device list replayed by anyone able to write app data
// (HC65-1: removals are permanent, and a signed revision that never goes down), and a private key checked against
// its public key by a round trip, not only by x and y (HC65-2). Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { questions, fakeGoogle, installDeviceStorage } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { createDataKey, sealField } from '../site/api/latest/crypto.mjs';
import { createPersonKeys, personKeysRecord, openPersonKeys, resealPersonKeys, privateMatchesPublic, fingerprint } from '../site/api/latest/person-keys.mjs';
import {
  deviceKey, memoryDeviceStore, indexedDbDeviceStore, checkDevices, deviceEntry, signDevices, trustedDevices, withRemovals, devicesRevision,
} from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const DEVICES = 'health-check.devices.json';
const KIND = 'health-check-devices';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

async function signedDrive(fake, deviceKeys = memoryDeviceStore(), deviceName = 'Firefox on Linux') {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys, deviceName });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const devicesFile = (fake) => [...fake.files.values()].find(f => f.name === DEVICES);
const stored = (fake) => JSON.parse(devicesFile(fake).content);
const entryOf = (list, fp) => list.devices.find(d => d.fingerprint === fp);

test('HC65-1: the revision is signed, checked and never lower than one given', async () => {
  const person = await createPersonKeys();
  const one = await deviceKey({ store: memoryDeviceStore() });
  const list = { version: 1, kind: KIND, devices: [deviceEntry(one, 'Firefox on Linux', '2026-12-14T09:00:00.000Z')] };
  const r5 = await signDevices(list, person.ecdsa.privateJwk, 5);
  assert.equal(r5.revision, 5);
  assert.equal(devicesRevision(r5), 5);
  assert.equal(devicesRevision(list), 0, 'a list from before revisions is revision 0');
  assert.equal(await trustedDevices(r5, person.ecdsa.publicJwk), true);
  assert.equal(await trustedDevices({ ...r5, revision: 6 }, person.ecdsa.publicJwk), false, 'the revision is inside the signed bytes');
  assert.equal(await trustedDevices({ ...r5, revision: undefined }, person.ecdsa.publicJwk), false);
  assert.equal((await signDevices(r5, person.ecdsa.privateJwk)).revision, 6, 'by default one more than the list');
  for (const bad of [0, -1, 1.5, '3', 2 ** 53]) {
    await assert.rejects(checkDevices({ ...list, revision: bad }), code('devices_format'), String(bad));
    await assert.rejects(signDevices(list, person.ecdsa.privateJwk, bad), code('devices_format'), String(bad));
  }
  // withRemovals keeps every removal given, at the earlier time, and leaves the rest alone.
  const two = await deviceKey({ store: memoryDeviceStore() });
  const both = await checkDevices({ version: 1, kind: KIND, revision: 3, devices: [...list.devices,
    { ...deviceEntry(two, 'Safari on iPhone', '2026-12-14T09:30:00.000Z'), removed: '2026-12-14T12:00:00.000Z' }] });
  const kept = withRemovals(both, { [one.fingerprint]: '2026-12-14T11:00:00.000Z', [two.fingerprint]: '2026-12-14T10:00:00.000Z', ['f'.repeat(64)]: '2026-12-14T10:00:00.000Z' });
  assert.deepEqual(kept.devices.map(d => d.removed), ['2026-12-14T11:00:00.000Z', '2026-12-14T10:00:00.000Z']);
  assert.equal(kept.devices.length, 2, 'a removal for a device not listed adds nothing');
  assert.equal(kept.signature, undefined);
});

test('HC65-1: the device key stores keep the highest revision and every removal, per person, never lowered', async (t) => {
  const storage = installDeviceStorage(t);
  const A = 'a'.repeat(64), B = 'b'.repeat(64), X = '1'.repeat(64), Y = '2'.repeat(64);
  for (const s of [memoryDeviceStore(), indexedDbDeviceStore()]) {
    assert.deepEqual(await s.seen(A), { revision: 0, removed: {} });
    await s.noteSeen(A, { revision: 4, removed: { [X]: '2026-12-14T11:00:00.000Z' } });
    await s.noteSeen(A, { revision: 2, removed: { [Y]: '2026-12-14T12:00:00.000Z', [X]: '2026-12-14T13:00:00.000Z' } });
    assert.deepEqual(await s.seen(A), { revision: 4, removed: { [X]: '2026-12-14T11:00:00.000Z', [Y]: '2026-12-14T12:00:00.000Z' } });
    assert.deepEqual(await s.seen(B), { revision: 0, removed: {} }, 'scoped to the person');
    await s.noteSeen(B, { revision: 'x', removed: { short: '2026-12-14T11:00:00.000Z', [X]: 'not a time' } });
    assert.deepEqual(await s.seen(B), { revision: 0, removed: {} }, 'anything else is dropped');
  }
  assert.ok(storage.databases.get('health-check-device-keys').get('keys').has('seen'));
});

test('HC65-1 on the fake Google: an older list put back is refused, and a removed device never comes back', async () => {
  const fake = fakeGoogle();
  const keysA = memoryDeviceStore(), keysB = memoryDeviceStore();
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const b = await signedDrive(fake, keysB, 'Safari on iPhone');
  const kb = await b.keys();
  assert.equal(kb.devicesTrusted, true);
  const old = devicesFile(fake).content; // B listed and active
  const oldRevision = JSON.parse(old).revision;
  assert.ok(oldRevision >= 2, 'every write takes the next revision');
  assert.equal((await a.keys()).devicesTrusted, true, 'A sees B');

  // B forgets itself; A reads the list with B removed.
  assert.equal((await b.forgetThisDevice()).forgotten, true);
  const ka2 = await a.keys();
  assert.ok(entryOf(ka2, kb.device.fingerprint).removed);
  assert.ok(stored(fake).revision > oldRevision);

  // A browser that never saw the removal (C) is given the older list put back by someone able to write app data (it
  // verifies: the person signed it), and signs it again with B active, at the next revision. A, which saw B removed,
  // keeps B removed and writes the removal again.
  devicesFile(fake).content = old;
  const c = await signedDrive(fake, memoryDeviceStore(), 'Chrome on Windows');
  const kc = await c.keys();
  assert.equal(kc.devicesTrusted, true);
  assert.equal(entryOf(stored(fake), kb.device.fingerprint).removed, undefined, 'C revived B (it never saw the removal)');
  const ka3 = await a.keys();
  assert.equal(ka3.devicesTrusted, true);
  assert.ok(entryOf(ka3, kb.device.fingerprint).removed, 'shown removed');
  assert.ok(entryOf(stored(fake), kb.device.fingerprint).removed, 'and written removed again');
  assert.equal(entryOf(stored(fake), kc.device.fingerprint).removed, undefined, 'C stays');
  const afterA = stored(fake).revision;

  // The older list put back again: below the revision A has seen, so A does not trust it.
  devicesFile(fake).content = old;
  const stale = await a.keys({ create: false });
  assert.equal(stale.devicesTrusted, false, 'a lower revision than A has seen is not trusted');
  assert.equal(stale.devicesStale, true);
  assert.equal(stale.device.fingerprint, ka.device.fingerprint, 'and decides nothing');
  // A's next connection writes a new signed list above the highest revision it has seen; B is not active on it.
  const again = await a.keys();
  assert.equal(again.devicesTrusted, true);
  assert.ok(stored(fake).revision > afterA);
  assert.ok(!again.devices.some(d => d.fingerprint === kb.device.fingerprint && !d.removed), 'B does not come back');

  // B's old key is gone from B's browser; B signing in again makes a new key, listed as a new device.
  const b2 = await signedDrive(fake, keysB, 'Safari on iPhone');
  const kb2 = await b2.keys();
  assert.notEqual(kb2.device, null);
  assert.notEqual(kb2.device.fingerprint, kb.device.fingerprint, 'a re-added device comes with a new key');
  assert.ok(entryOf(stored(fake), kb.device.fingerprint).removed, 'the old key stays removed');
});

test('HC65-1: a key this browser has seen removed is not used again, even on a list that does not show it', async () => {
  const fake = fakeGoogle();
  const keysA = memoryDeviceStore();
  const a = await signedDrive(fake, keysA);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  // This browser once saw its own key removed in a trusted list (a note kept from earlier).
  await keysA.noteSeen(ka.person.ecdsa.fingerprint, { revision: 1, removed: { [ka.device.fingerprint]: '2026-12-14T11:00:00.000Z' } });
  const k = await a.keys();
  assert.notEqual(k.device.fingerprint, ka.device.fingerprint, 'a new key is made');
  assert.ok(entryOf(stored(fake), ka.device.fingerprint).removed, 'the old one is written removed');
  // The same on a list that decides nothing (here one older than this browser has seen): the note alone is enough.
  await keysA.noteSeen(ka.person.ecdsa.fingerprint, { revision: 1000, removed: { [k.device.fingerprint]: '2026-12-14T12:00:00.000Z' } });
  const r = await a.keys({ create: false });
  assert.equal(r.devicesStale, true);
  assert.equal(r.device, null, 'the key seen removed is forgotten, and none is made without create');
  assert.equal(await keysA.get(), undefined);
});

test('HC65-1: the normal multi-device flow is unchanged, with the revision going up on every write', async () => {
  const fake = fakeGoogle();
  const a = await signedDrive(fake, memoryDeviceStore(), 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const r1 = stored(fake).revision;
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const kb = await b.keys();
  const r2 = stored(fake).revision;
  assert.ok(r2 > r1);
  for (const k of [await a.keys(), await b.keys()]) {
    assert.equal(k.devicesTrusted, true);
    assert.equal(k.devicesStale, false);
    assert.deepEqual(k.devices.map(d => [d.fingerprint, Boolean(d.removed)]).sort(),
      [[ka.device.fingerprint, false], [kb.device.fingerprint, false]].sort());
  }
  assert.equal(stored(fake).revision, r2, 'reading writes nothing');
  await b.forgetThisDevice();
  const k = await a.keys();
  assert.equal(k.devicesTrusted, true);
  assert.ok(entryOf(k, kb.device.fingerprint).removed);
  assert.equal(entryOf(k, ka.device.fingerprint).removed, undefined);
});

// A browser that imports a private JWK without checking d against x and y: the point is taken from d (as a lenient
// importer would), so only the round trip can tell. Node itself refuses such a JWK at import.
function lenientImport() {
  const subtle = globalThis.crypto.subtle;
  const real = subtle.importKey;
  subtle.importKey = function (format, data, ...rest) {
    if (format === 'jwk' && data?.d) {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(Buffer.from(data.d, 'base64url'));
      const point = ecdh.getPublicKey();
      data = { ...data, x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
    }
    return real.call(this, format, data, ...rest);
  };
  return () => { subtle.importKey = real; };
}
const mixed = (mine, theirs) => ({
  ecdh: { publicJwk: mine.ecdh.publicJwk, privateJwk: { ...mine.ecdh.privateJwk, d: theirs.ecdh.privateJwk.d } },
  ecdsa: { publicJwk: mine.ecdsa.publicJwk, privateJwk: { ...mine.ecdsa.privateJwk, d: theirs.ecdsa.privateJwk.d } },
});
// A record sealed as personKeysRecord seals it, but with d from another key.
async function mixedRecord(mine, theirs, dataKey, created = '2026-12-14T10:00:00.000Z') {
  const keys = mixed(mine, theirs);
  const ecdhFp = await fingerprint(mine.ecdh.publicJwk), ecdsaFp = await fingerprint(mine.ecdsa.publicJwk);
  const sealed = await sealField(dataKey, { sheet: 'person-keys', responseId: ecdhFp, fieldId: ecdsaFp, savedAt: created },
    { ecdh: keys.ecdh.privateJwk, ecdsa: keys.ecdsa.privateJwk });
  return { version: 1, kind: 'health-check-person-keys', created,
    ecdh: { publicJwk: mine.ecdh.publicJwk, fingerprint: ecdhFp }, ecdsa: { publicJwk: mine.ecdsa.publicJwk, fingerprint: ecdsaFp }, sealed };
}

test('HC65-2: a private key is checked against its public key by a round trip', async () => {
  const mine = await createPersonKeys(), theirs = await createPersonKeys();
  for (const use of ['ecdh', 'ecdsa']) {
    assert.equal(await privateMatchesPublic(mine[use].privateJwk, mine[use].publicJwk, use), true, use);
    assert.equal(await privateMatchesPublic(theirs[use].privateJwk, mine[use].publicJwk, use), false, `${use}: another key`);
    assert.equal(await privateMatchesPublic({ ...mine[use].privateJwk, d: theirs[use].privateJwk.d }, mine[use].publicJwk, use), false, `${use}: d of another key`);
  }
  const { key } = await createDataKey();
  const { key: newKey } = await createDataKey();
  const good = await personKeysRecord(mine, key, '2026-12-14T10:00:00.000Z');
  assert.ok(await openPersonKeys(good, key));
  const bad = await mixedRecord(mine, theirs, key);
  await assert.rejects(personKeysRecord(mixed(mine, theirs), key), code('jwk_format'));
  await assert.rejects(openPersonKeys(bad, key), code('person_keys_open_failed'));
  await assert.rejects(resealPersonKeys(bad, key, newKey), code('jwk_format'));

  // In a browser that does not check d on import, only the round trip stops it.
  const restore = lenientImport();
  try {
    assert.equal(await privateMatchesPublic(mine.ecdsa.privateJwk, mine.ecdsa.publicJwk, 'ecdsa'), true, 'a real pair still passes');
    for (const use of ['ecdh', 'ecdsa']) {
      assert.equal(await privateMatchesPublic({ ...mine[use].privateJwk, d: theirs[use].privateJwk.d }, mine[use].publicJwk, use), false, `${use}: lenient import`);
    }
    // Only one of the two halves mixed is enough to be refused.
    const halfMixed = { ...mine, ecdsa: mixed(mine, theirs).ecdsa };
    await assert.rejects(personKeysRecord(halfMixed, key), code('jwk_format'));
    await assert.rejects(personKeysRecord(mixed(mine, theirs), key), code('jwk_format'));
    await assert.rejects(openPersonKeys(bad, key), code('person_keys_open_failed'));
    await assert.rejects(resealPersonKeys(bad, key, newKey), code('jwk_format'));
    assert.ok(await openPersonKeys(good, key), 'a good record still opens');
  } finally { restore(); }
});
