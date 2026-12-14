// Review HC66 (cl-1.google.dev on B2, e54ea18): a write made while the device list in Drive is stale starts from the
// last trusted list this browser kept (HC66-1), a failed read of what this browser has seen trusts nothing and writes
// nothing (HC66-2), and a seen note is read, merged and written in one transaction (HC66-3). Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, installDeviceStorage } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { memoryDeviceStore, indexedDbDeviceStore } from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const DEVICES = 'health-check.devices.json';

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

// Drive: A, B and C listed, B removed. A has seen it. Then an older list (only A) is put back.
async function threeDevices() {
  const fake = fakeGoogle();
  const keysA = memoryDeviceStore();
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const onlyA = devicesFile(fake).content;
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const kb = await b.keys();
  const c = await signedDrive(fake, memoryDeviceStore(), 'Chrome on Windows');
  const kc = await c.keys();
  const withB = devicesFile(fake).content;
  await b.forgetThisDevice();
  const seenByA = await a.keys();
  assert.equal(seenByA.devicesTrusted, true);
  assert.ok(entryOf(seenByA, kb.device.fingerprint).removed);
  return { fake, keysA, a, ka, kb, kc, c, onlyA, withB, latest: devicesFile(fake).content };
}

test('HC66-1: with an older list put back, the next write starts from the last trusted list, not from nothing', async () => {
  const { fake, a, ka, kb, kc, onlyA, latest } = await threeDevices();
  const top = JSON.parse(latest).revision;
  devicesFile(fake).content = onlyA;
  // A's next connection (with create) finds the list stale and writes a new one.
  const k = await a.keys();
  assert.equal(k.devicesTrusted, true);
  const now = stored(fake);
  assert.ok(now.revision > top, 'above the highest revision seen');
  assert.equal(entryOf(now, kc.device.fingerprint)?.removed, undefined, 'C is kept');
  assert.ok(entryOf(now, kb.device.fingerprint)?.removed, 'B stays removed');
  assert.equal(entryOf(now, ka.device.fingerprint)?.removed, undefined, 'A is kept');
});

test('HC66-1: a list put back at exactly one revision below the one seen is refused', async () => {
  const fake = fakeGoogle();
  const a = await signedDrive(fake, memoryDeviceStore(), 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  await a.keys();
  const before = devicesFile(fake).content;
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await b.keys();
  const seen = await a.keys();
  assert.equal(seen.devicesTrusted, true);
  assert.equal(JSON.parse(before).revision, stored(fake).revision - 1, 'the list put back is exactly one below');
  devicesFile(fake).content = before;
  const r = await a.keys({ create: false });
  assert.equal(r.devicesTrusted, false);
  assert.equal(r.devicesStale, true);
});

test('HC66-2: when what this browser has seen cannot be read, no list is trusted and nothing is written', async () => {
  const fake = fakeGoogle();
  const inner = memoryDeviceStore();
  let failing = false;
  const keysA = { ...inner, seen: async (p) => { if (failing) throw new Error('storage unavailable'); return inner.seen(p); } };
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  await a.keys();
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await b.keys();
  const content = devicesFile(fake).content;
  failing = true;
  const k = await a.keys();
  assert.equal(k.devicesUnknown, true);
  assert.equal(k.devicesTrusted, false, 'a signed list is not trusted when the seen note is unknown');
  assert.equal(k.devicesStale, false);
  assert.equal(devicesFile(fake).content, content, 'nothing written');
  await assert.rejects(a.forgetThisDevice(), e => e?.code === 'seen_unknown');
  assert.ok(await keysA.get(), 'the device key is kept');
  failing = false;
  assert.equal((await a.keys()).devicesTrusted, true, 'once readable again, as before');
});

test('HC66-1: a device this browser has seen removed is shown removed, even on a trusted list that shows it active', async () => {
  const { fake, a, kb, latest, withB } = await threeDevices();
  // Changed by hand: the signature fails, so the list is not trusted and decides nothing.
  const revived = JSON.parse(latest);
  delete entryOf(revived, kb.device.fingerprint).removed;
  devicesFile(fake).content = JSON.stringify(revived);
  assert.equal((await a.keys({ create: false })).devicesTrusted, false);
  // The older list (B active) put back, and a fresh browser D that never saw the removal signs it again, above A's
  // revision, with B active.
  devicesFile(fake).content = withB;
  const d = await signedDrive(fake, memoryDeviceStore(), 'Edge on Windows');
  await d.keys();
  assert.equal(entryOf(stored(fake), kb.device.fingerprint).removed, undefined, 'D wrote B active');
  assert.ok(stored(fake).revision >= JSON.parse(latest).revision, 'at or above the revision A has seen');
  const k = await a.keys({ create: false });
  assert.equal(k.devicesTrusted, true);
  assert.ok(entryOf(k, kb.device.fingerprint).removed, 'shown removed');
  assert.equal(entryOf(stored(fake), kb.device.fingerprint).removed, undefined, 'without create nothing is written');
});

test('HC66-3: two notes at once both count, in IndexedDB and in memory', async (t) => {
  installDeviceStorage(t);
  const P = 'a'.repeat(64), X = '1'.repeat(64), Y = '2'.repeat(64);
  for (const s of [indexedDbDeviceStore(), memoryDeviceStore()]) {
    await s.noteSeen(P, { revision: 4, removed: {} });
    await Promise.all([
      s.noteSeen(P, { revision: 6, removed: { [X]: '2026-12-14T11:00:00.000Z' } }),
      s.noteSeen(P, { revision: 5, removed: { [Y]: '2026-12-14T12:00:00.000Z' } }),
    ]);
    const seen = await s.seen(P);
    assert.equal(seen.revision, 6, 'never lowered');
    assert.deepEqual(Object.keys(seen.removed).sort(), [X, Y], 'no removal lost');
  }
});

test('HC66-1: the seen note keeps the trusted list with the higher revision', async (t) => {
  installDeviceStorage(t);
  const P = 'b'.repeat(64);
  for (const s of [indexedDbDeviceStore(), memoryDeviceStore()]) {
    await s.noteSeen(P, { revision: 3, removed: {}, list: { revision: 3, devices: [] } });
    await s.noteSeen(P, { revision: 2, removed: {}, list: { revision: 2, devices: [] } });
    assert.equal((await s.seen(P)).list.revision, 3);
  }
});
