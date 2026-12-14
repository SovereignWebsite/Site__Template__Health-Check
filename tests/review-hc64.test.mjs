// Review HC64 (cl-1.google.dev on B2) and Semgrep's design notes HC73: canonical key encodings (HC64-1), the wrap's
// fresh IV and ephemeral key and the signature length (HC64-2), a removal kept pending until the signed list shows it
// (HC64-3), resealing the person keys under a new data key (HC64-4), and the signed device list (HC73-1).
// Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { questions, fakeGoogle } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { createDataKey } from '../site/api/latest/crypto.mjs';
import {
  createPersonKeys, checkJwk, exportedJwk, fingerprint, importPublic, importPrivate, sign, verify, wrapTo, unwrapWith,
  personKeysRecord, openPersonKeys, resealPersonKeys, CANONICAL_LAST,
} from '../site/api/latest/person-keys.mjs';
import { deviceKey, memoryDeviceStore, checkDevices, deviceEntry, signDevices, trustedDevices, devicesBytes, DEVICES_SIGN_CONTEXT } from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { config } from '../site/api/latest/config.js';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const DEVICES = 'health-check.devices.json';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
// The same 32 bytes spelt another way: the last character with one of its 2 unused low bits set.
const respell = (s) => s.slice(0, 42) + ALPHABET[ALPHABET.indexOf(s[42]) + 1];

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

test('HC64-1: a key spelt with its unused bits set is refused, and the fingerprint comes from the bytes', async () => {
  assert.equal(CANONICAL_LAST, 'AEIMQUYcgkosw048');
  const keys = await createPersonKeys();
  for (const use of ['ecdh', 'ecdsa']) for (const part of ['publicJwk', 'privateJwk']) {
    for (const f of part === 'privateJwk' ? ['x', 'y', 'd'] : ['x', 'y']) assert.ok(CANONICAL_LAST.includes(keys[use][part][f].at(-1)), `${use} ${f} is canonical`);
  }
  const pub = keys.ecdsa.publicJwk;
  for (const f of ['x', 'y']) {
    const odd = { ...pub, [f]: respell(pub[f]) };
    assert.notEqual(odd[f], pub[f]);
    assert.deepEqual(Buffer.from(odd[f], 'base64url'), Buffer.from(pub[f], 'base64url'), 'the same key bytes');
    assert.throws(() => checkJwk(odd, 'ecdsa', 'public'), code('jwk_format'), `non-canonical ${f}`);
    await assert.rejects(fingerprint(odd), code('jwk_format'), 'no second fingerprint for the same key');
    await assert.rejects(importPublic(odd, 'ecdsa'), code('jwk_format'));
    await assert.rejects(verify(odd, 'A'.repeat(86) + '==', 'x', 'test'), code('jwk_format'));
  }
  const priv = keys.ecdh.privateJwk;
  assert.throws(() => checkJwk({ ...priv, d: respell(priv.d) }, 'ecdh', 'private'), code('jwk_format'), 'non-canonical d');
  await assert.rejects(importPrivate({ ...priv, d: respell(priv.d) }, 'ecdh'), code('jwk_format'));
  await assert.rejects(wrapTo({ ...keys.ecdh.publicJwk, y: respell(keys.ecdh.publicJwk.y) }, 'x', 'test'), code('jwk_format'));
  // A device list naming a key spelt the other way is refused too.
  const dev = await deviceKey({ store: memoryDeviceStore() });
  const entry = { ...deviceEntry(dev, 'Firefox on Linux', '2026-12-14T09:00:00.000Z'), publicJwk: { ...dev.publicJwk, x: respell(dev.publicJwk.x) } };
  await assert.rejects(checkDevices({ version: 1, kind: 'health-check-devices', devices: [entry] }), code('devices_format'));
  // The fingerprint is still RFC 7638's input, hashed, as hex.
  assert.equal(await fingerprint(pub), createHash('sha256').update(`{"crv":"P-256","kty":"EC","x":"${pub.x}","y":"${pub.y}"}`).digest('hex'));
});

test('HC64-1 / browsers: a key this page just exported is read for its point only; key_ops from outside stay strict', async () => {
  const keys = await createPersonKeys();
  const pub = keys.ecdh.publicJwk;
  // As a browser might export an ECDH public key: key_ops it does not need, ext, any order.
  const exported = { key_ops: ['deriveBits'], ext: true, y: pub.y, x: pub.x, crv: 'P-256', kty: 'EC' };
  assert.deepEqual(exportedJwk(exported, 'ecdh', 'public'), pub);
  assert.deepEqual(exportedJwk({ ...exported, key_ops: undefined }, 'ecdh', 'public'), pub);
  assert.throws(() => checkJwk(exported, 'ecdh', 'public'), code('jwk_format'), 'from outside, key_ops must be exact');
  // Every other field is still checked.
  for (const bad of [{ ...exported, kid: 'x' }, { ...exported, crv: 'P-384' }, { ...exported, x: respell(pub.x) }, { ...exported, d: keys.ecdh.privateJwk.d }, null]) {
    assert.throws(() => exportedJwk(bad, 'ecdh', 'public'), code('jwk_format'), JSON.stringify(bad));
  }
});

test('HC64-2: every wrap has a fresh random IV and a fresh ephemeral key', async () => {
  const { ecdh } = await createPersonKeys();
  const secret = new Uint8Array(32).fill(7);
  const wraps = [];
  for (let i = 0; i < 6; i++) wraps.push(await wrapTo(ecdh.publicJwk, secret, 'data-key'));
  const [a, b] = wraps;
  assert.notEqual(a.iv, b.iv, 'two wraps of the same bytes to the same key differ in iv');
  assert.notDeepEqual(a.epk, b.epk, 'and in epk');
  assert.notEqual(a.ct, b.ct);
  for (const w of wraps) {
    const iv = Buffer.from(w.iv, 'base64');
    assert.equal(iv.length, 12);
    assert.ok(iv.some(x => x !== 0), 'the iv is never all zero');
    assert.deepEqual(await unwrapWith(ecdh.privateJwk, w, 'data-key'), secret);
  }
  assert.equal(new Set(wraps.map(w => w.iv)).size, wraps.length, 'no iv repeats');
  assert.equal(new Set(wraps.map(w => w.epk.x + w.epk.y)).size, wraps.length, 'no ephemeral key repeats');
});

test('HC64-2: a signature of 63, 65 or 70 bytes is refused before WebCrypto sees it', async () => {
  const { ecdsa } = await createPersonKeys();
  const sig = Buffer.from(await sign(ecdsa.privateJwk, 'entry 1 (fictional)', 'entry-row'), 'base64');
  assert.equal(sig.length, 64);
  const subtle = globalThis.crypto.subtle;
  const real = subtle.verify;
  let calls = 0;
  subtle.verify = function (...args) { calls++; return real.apply(this, args); };
  try {
    for (const odd of [sig.subarray(0, 63), Buffer.concat([sig, Buffer.from([0])]), Buffer.concat([Buffer.from([0]), sig]), Buffer.alloc(70, 1)]) {
      assert.equal(await verify(ecdsa.publicJwk, odd.toString('base64'), 'entry 1 (fictional)', 'entry-row'), false, `${odd.length} bytes`);
    }
    assert.equal(calls, 0, 'a signature that is not 64 bytes never reaches WebCrypto');
    assert.equal(await verify(ecdsa.publicJwk, sig.toString('base64'), 'entry 1 (fictional)', 'entry-row'), true);
    assert.equal(calls, 1);
  } finally { subtle.verify = real; }
});

test('HC64-4: resealPersonKeys gives the same keys under a new data key; the old record is unchanged', async () => {
  const keys = await createPersonKeys();
  const { key: oldKey } = await createDataKey();
  const { key: newKey } = await createDataKey();
  const record = await personKeysRecord(keys, oldKey, '2026-12-14T10:00:00.000Z');
  const copy = JSON.stringify(record);
  const next = await resealPersonKeys(record, oldKey, newKey);
  assert.equal(JSON.stringify(record), copy, 'the old record is not changed');
  assert.deepEqual(Object.keys(next), Object.keys(record));
  assert.equal(next.created, record.created);
  assert.deepEqual(next.ecdh, record.ecdh);
  assert.deepEqual(next.ecdsa, record.ecdsa);
  assert.notEqual(next.sealed, record.sealed);
  await assert.rejects(openPersonKeys(next, oldKey), code('person_keys_open_failed'), 'the new record needs the new key');
  const opened = await openPersonKeys(next, newKey);
  // The same private keys: a wrap made to the person before opens, and a signature verifies with the old public half.
  const w = await wrapTo(record.ecdh.publicJwk, 'made before the rotation', 'test');
  assert.equal(new TextDecoder().decode(await unwrapWith(opened.ecdh.privateKey, w, 'test')), 'made before the rotation');
  assert.equal(await verify(record.ecdsa.publicJwk, await sign(opened.ecdsa.privateKey, 'x', 'test'), 'x', 'test'), true);
  assert.ok(await openPersonKeys(record, oldKey), 'the old record still opens with the old key');
  await assert.rejects(resealPersonKeys(record, newKey, oldKey), code('person_keys_open_failed'), 'the wrong old key');
  await assert.rejects(resealPersonKeys({ ...record, extra: 1 }, oldKey, newKey), code('record_format'));
});

test('HC73-1: the device list is signed by the person; a list unsigned, badly signed or changed is not trusted', async () => {
  const person = await createPersonKeys();
  const one = await deviceKey({ store: memoryDeviceStore() });
  const list = { version: 1, kind: 'health-check-devices', devices: [deviceEntry(one, 'Firefox on Linux', '2026-12-14T09:00:00.000Z')] };
  const signed = await signDevices(list, person.ecdsa.privateJwk);
  assert.deepEqual(Object.keys(signed), ['version', 'kind', 'revision', 'devices', 'signature']);
  assert.equal(signed.revision, 1, 'a list with no revision is signed as revision 1 (review HC65-1)');
  assert.equal(await trustedDevices(signed, person.ecdsa.publicJwk), true);
  assert.equal(await verify(person.ecdsa.publicJwk, signed.signature, await devicesBytes({ ...list, revision: 1 }), DEVICES_SIGN_CONTEXT), true);
  assert.deepEqual(await checkDevices(signed), signed, 'a signed list passes the check with its signature');
  assert.equal(await trustedDevices(list, person.ecdsa.publicJwk), false, 'unsigned');
  assert.equal(await trustedDevices(signed, (await createPersonKeys()).ecdsa.publicJwk), false, 'another person');
  assert.equal(await trustedDevices({ ...signed, devices: [{ ...signed.devices[0], removed: '2026-12-14T10:00:00.000Z' }] }, person.ecdsa.publicJwk), false, 'a mark added');
  assert.equal(await trustedDevices({ ...signed, devices: [] }, person.ecdsa.publicJwk), false, 'a device dropped');
  // Signed for another use, it does not count.
  const elsewhere = await sign(person.ecdsa.privateJwk, await devicesBytes(list), 'entry-row');
  assert.equal(await trustedDevices({ ...list, signature: elsewhere }, person.ecdsa.publicJwk), false);
  await assert.rejects(checkDevices({ ...signed, signature: 'short' }), code('devices_format'));
  await assert.rejects(checkDevices({ ...signed, note: 'x' }), code('devices_format'));
});

async function signedDrive(fake, deviceKeys = memoryDeviceStore(), deviceName = 'Firefox on Linux', env = fake.env) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env, deviceKeys, deviceName });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const devicesFile = (fake) => [...fake.files.values()].find(f => f.name === DEVICES);

test('HC73-1 on the fake Google: the list is signed, an unsigned list is shown untrusted and decides nothing', async () => {
  const fake = fakeGoogle();
  const deviceKeys = memoryDeviceStore();
  const drive = await signedDrive(fake, deviceKeys);
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const k = await drive.keys();
  assert.equal(k.devicesTrusted, true);
  const stored = JSON.parse(devicesFile(fake).content);
  assert.equal(await trustedDevices(stored, k.person.ecdsa.publicJwk), true, 'written signed by the person');

  // Someone with access to app data marks this device removed without the person's key: it is shown, untrusted, and
  // this device keeps its key.
  const forged = { version: 1, kind: 'health-check-devices', devices: [{ ...stored.devices[0], removed: '2026-12-14T11:00:00.000Z' }] };
  devicesFile(fake).content = JSON.stringify(forged);
  const r = await drive.keys({ create: false });
  assert.equal(r.devicesTrusted, false);
  assert.ok(r.devices[0].removed, 'shown as it is');
  assert.equal(r.device.fingerprint, k.device.fingerprint, 'the key is not dropped on an unsigned list');
  devicesFile(fake).content = JSON.stringify({ ...forged, signature: stored.signature });
  assert.equal((await drive.keys({ create: false })).devicesTrusted, false, 'a signature over other devices');
  assert.equal((await deviceKeys.get()).fingerprint, k.device.fingerprint);
  // The next connection writes a new signed list; the unsigned entries are not merged into it.
  const again = await drive.keys();
  assert.equal(again.devicesTrusted, true);
  assert.equal(again.device.fingerprint, k.device.fingerprint);
  assert.deepEqual(again.devices.map(d => [d.fingerprint, Boolean(d.removed)]), [[k.device.fingerprint, false]]);
});

test('HC64-3: a removal written over by a racing writer is applied again, and the key goes only after the read-back', async () => {
  const fake = fakeGoogle();
  // A racing writer: a second store that read the list before the removal and writes its copy after the removal's
  // read-back (Drive gave it no modifiedTime to check, or it checked before the removal was written).
  let race = null;
  const env = { ...fake.env, fetch: async (url, init = {}) => {
    const res = await fake.env.fetch(url, init);
    const u = new URL(url);
    if (race && u.searchParams.get('alt') === 'media' && devicesFile(fake) && fake.files.get(u.pathname.split('/').pop()) === devicesFile(fake) &&
        JSON.parse(devicesFile(fake).content).devices.some(d => d.removed)) {
      const write = race; race = null;
      await write();
    }
    return res;
  } };
  const keysA = memoryDeviceStore();
  const a = await signedDrive(fake, keysA, 'Firefox on Linux', env);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await b.keys();
  const before = JSON.parse(devicesFile(fake).content);
  assert.equal(before.devices.length, 2);
  const racer = new GoogleStore(config, { questions, env: fake.env });
  await racer.signIn(); await racer.grantDrive();
  race = () => racer.writeDevices(before);

  const gone = await a.forgetThisDevice();
  assert.equal(gone.forgotten, true);
  assert.equal(race, null, 'the racing write happened after the read-back');
  assert.equal(await keysA.get(), undefined, 'deleted after the read-back showed the mark');
  assert.equal(JSON.parse(devicesFile(fake).content).devices.some(d => d.removed), false, 'the racing writer dropped the mark');
  const pending = await keysA.pending();
  assert.equal(pending.length, 1, 'the removal is still pending');
  assert.equal(pending[0].entry.fingerprint, ka.device.fingerprint);
  assert.equal(pending[0].person, ka.person.ecdsa.fingerprint);

  // The next connection in this page applies it again; the one after sees it and lets it go.
  const k1 = await a.keys();
  assert.ok(k1.devices.find(d => d.fingerprint === ka.device.fingerprint).removed, 'applied again');
  assert.equal(k1.devicesTrusted, true);
  assert.equal((await keysA.pending()).length, 1, 'kept until a later read shows it');
  await a.keys();
  assert.deepEqual(await keysA.pending(), [], 'seen kept: no longer pending');
});

test('HC64-3: a removal is re-applied by a later page from the device key store; never before the read-back', async () => {
  const fake = fakeGoogle();
  const keysA = memoryDeviceStore();
  const a = await signedDrive(fake, keysA);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const before = devicesFile(fake).content;

  // Every write of the list is lost (written over at once): the read-back never shows the mark, so the key stays.
  let lose = true;
  const env = { ...fake.env, fetch: async (url, init = {}) => {
    const res = await fake.env.fetch(url, init);
    if (lose && (init.method === 'PATCH') && devicesFile(fake)) devicesFile(fake).content = before;
    return res;
  } };
  const b = await signedDrive(fake, keysA, 'Firefox on Linux', env);
  await assert.rejects(b.forgetThisDevice(), code('changed'));
  assert.equal((await keysA.get())?.fingerprint, ka.device.fingerprint, 'the key stays until a read-back shows the mark');
  assert.equal((await keysA.pending()).length, 1, 'the removal is kept for a later page');

  // A later page (a new drive store on the same browser's key store) applies it; the mark sticks now.
  lose = false;
  const c = await signedDrive(fake, keysA);
  const kc = await c.keys();
  assert.ok(kc.devices.find(d => d.fingerprint === ka.device.fingerprint).removed, 'the removal reached the list');
  assert.notEqual(kc.device.fingerprint, ka.device.fingerprint, 'the removed key is not used again; a new one is made');
  await c.keys();
  assert.deepEqual(await keysA.pending(), []);

  // A removal kept for another person is never applied to this person's list.
  const { current: _c, ...listed } = kc.devices.find(d => d.current);
  await keysA.setPending([{ person: 'f'.repeat(64), entry: { ...listed, removed: '2026-12-14T12:00:00.000Z' } }]);
  const listBefore = devicesFile(fake).content;
  await c.keys();
  assert.equal(devicesFile(fake).content, listBefore);
  assert.equal((await keysA.pending()).length, 1);
});
