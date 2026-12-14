// Plan item B2: a key pair per person (ECDH and ECDSA P-256, private halves sealed with the data key in Drive app
// data) and one per device (non-extractable, in this browser), with the device list. Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, fakeGoogle, root } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { createDataKey } from '../site/api/latest/crypto.mjs';
import {
  createPersonKeys, checkJwk, fingerprint, showFingerprint, sign, verify, wrapTo, unwrapWith, importPrivate,
  personKeysRecord, openPersonKeys, checkPersonKeysRecord, publicPersonKeys, WRAP_CONTEXT, SIGN_CONTEXT,
} from '../site/api/latest/person-keys.mjs';
import { deviceKey, forgetDeviceKey, memoryDeviceStore, indexedDbDeviceStore, checkDevices, mergeDevices, deviceEntry, deviceLabel, DEVICE_KEYS_DATABASE } from '../site/api/latest/device-key.mjs';
import { DemoStore, storeFiles } from '../site/api/latest/store.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { config } from '../site/api/latest/config.js';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const KEYS = 'health-check.person-keys.json', DEVICES = 'health-check.devices.json';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

test('B2 keys: two P-256 pairs, strict JWKs, and a fingerprint that depends on the point only', async () => {
  const keys = await createPersonKeys();
  assert.deepEqual(Object.keys(keys), ['ecdh', 'ecdsa']);
  assert.deepEqual(keys.ecdh.publicJwk.key_ops, []);
  assert.deepEqual(keys.ecdh.privateJwk.key_ops, ['deriveBits']);
  assert.deepEqual(keys.ecdsa.publicJwk.key_ops, ['verify']);
  assert.deepEqual(keys.ecdsa.privateJwk.key_ops, ['sign']);
  assert.equal(keys.ecdsa.publicJwk.d, undefined);
  assert.deepEqual(Object.keys(keys.ecdsa.privateJwk).sort(), ['crv', 'd', 'key_ops', 'kty', 'x', 'y']);

  const pub = keys.ecdsa.publicJwk;
  // Refused: another curve, an extra field (a private d on a public key too), wrong key_ops, ext false, short x.
  for (const bad of [{ ...pub, crv: 'P-384' }, { ...pub, kty: 'RSA' }, { ...pub, kid: 'x' }, { ...pub, d: keys.ecdsa.privateJwk.d },
    { ...pub, key_ops: ['sign'] }, { ...pub, key_ops: ['verify', 'verify'] }, { ...pub, ext: false }, { ...pub, x: pub.x.slice(1) },
    { ...pub, x: pub.x.replace(/.$/, '+') }, null, [], 'jwk']) {
    assert.throws(() => checkJwk(bad, 'ecdsa', 'public'), code('jwk_format'), JSON.stringify(bad));
  }
  assert.throws(() => checkJwk(keys.ecdh.publicJwk, 'ecdsa', 'public'), code('jwk_format'), 'an ECDH key is not an ECDSA key');
  assert.throws(() => checkJwk(pub, 'rsa'), code('jwk_use'));
  // A browser's export (with ext: true, any field order) is accepted and made canonical.
  const { x, y, kty, crv } = pub;
  assert.deepEqual(checkJwk({ ext: true, y, x, crv, kty, key_ops: ['verify'] }, 'ecdsa'), pub);
  // A point off the curve fails at import.
  await assert.rejects(importPrivate({ ...keys.ecdsa.privateJwk, y: 'A'.repeat(43) }, 'ecdsa'), code('jwk_format'));

  const fp = await fingerprint(pub);
  assert.match(fp, /^[0-9a-f]{64}$/);
  assert.equal(await fingerprint({ y, x, crv, kty }), fp, 'field order and key_ops do not change it');
  assert.equal(await fingerprint(pub), fp, 'stable');
  assert.notEqual(await fingerprint(keys.ecdh.publicJwk), fp);
  // RFC 7638's example form: sha256 of {"crv","kty","x","y"} with no spaces.
  const { createHash } = await import('node:crypto');
  assert.equal(fp, createHash('sha256').update(`{"crv":"P-256","kty":"EC","x":"${x}","y":"${y}"}`).digest('hex'));
  assert.match(showFingerprint(fp), /^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
  assert.equal(showFingerprint(fp).replace(/ /g, ''), fp.slice(0, 32));
});

test('B2 sign and verify: bound to the context and the bytes', async () => {
  const { ecdsa } = await createPersonKeys();
  const sig = await sign(ecdsa.privateJwk, 'entry 1 (fictional)', 'entry-row');
  assert.equal(Buffer.from(sig, 'base64').length, 64);
  assert.equal(await verify(ecdsa.publicJwk, sig, 'entry 1 (fictional)', 'entry-row'), true);
  assert.equal(await verify(ecdsa.publicJwk, sig, 'entry 2 (fictional)', 'entry-row'), false);
  assert.equal(await verify(ecdsa.publicJwk, sig, 'entry 1 (fictional)', 'another-use'), false);
  assert.equal(await verify((await createPersonKeys()).ecdsa.publicJwk, sig, 'entry 1 (fictional)', 'entry-row'), false);
  assert.equal(await verify(ecdsa.publicJwk, 'not base64!', 'x', 'entry-row'), false);
  await assert.rejects(sign(ecdsa.privateJwk, 'x', 'Bad Context'), code('context_format'));
  assert.equal(SIGN_CONTEXT, 'health-check/sign/v1');
});

test('B2 wrap and unwrap: a round trip; another key, another context or any changed byte is refused', async () => {
  const { ecdh } = await createPersonKeys();
  const secret = new Uint8Array(32).map((_, i) => i);
  const wrapped = await wrapTo(ecdh.publicJwk, secret, 'data-key');
  assert.deepEqual(Object.keys(wrapped), ['v', 'kind', 'alg', 'context', 'to', 'epk', 'iv', 'ct']);
  assert.equal(wrapped.to, await fingerprint(ecdh.publicJwk));
  assert.equal(JSON.stringify(wrapped).includes(ecdh.privateJwk.d), false);
  assert.deepEqual(await unwrapWith(ecdh.privateJwk, wrapped, 'data-key'), secret);
  // A non-extractable CryptoKey opens it too.
  assert.deepEqual(await unwrapWith(await importPrivate(ecdh.privateJwk, 'ecdh'), wrapped, 'data-key'), secret);
  assert.deepEqual(await unwrapWith(ecdh.privateJwk, await wrapTo(ecdh.publicJwk, 'text works', 'note'), 'note'), new TextEncoder().encode('text works'));

  const other = await createPersonKeys();
  await assert.rejects(unwrapWith(other.ecdh.privateJwk, wrapped, 'data-key'), code('wrong_key'));
  await assert.rejects(unwrapWith(await importPrivate(other.ecdh.privateJwk, 'ecdh'), wrapped, 'data-key'), code('unwrap_failed'));
  await assert.rejects(unwrapWith(ecdh.privateJwk, wrapped, 'another'), code('wrap_format'));
  const flip = (b64) => { const b = Buffer.from(b64, 'base64'); b[b.length - 1] ^= 1; return b.toString('base64'); };
  await assert.rejects(unwrapWith(ecdh.privateJwk, { ...wrapped, ct: flip(wrapped.ct) }, 'data-key'), code('unwrap_failed'));
  await assert.rejects(unwrapWith(ecdh.privateJwk, { ...wrapped, iv: flip(wrapped.iv) }, 'data-key'), code('unwrap_failed'));
  await assert.rejects(unwrapWith(ecdh.privateJwk, { ...wrapped, epk: other.ecdh.publicJwk }, 'data-key'), code('unwrap_failed'));
  // The recipient named in the wrap is bound in: claiming another one fails even with the right key.
  await assert.rejects(unwrapWith(await importPrivate(ecdh.privateJwk, 'ecdh'), { ...wrapped, to: 'a'.repeat(64) }, 'data-key'), code('unwrap_failed'));
  await assert.rejects(unwrapWith(ecdh.privateJwk, { ...wrapped, extra: 1 }, 'data-key'), code('wrap_format'));
  await assert.rejects(unwrapWith(ecdh.privateJwk, { ...wrapped, v: 2 }, 'data-key'), code('wrap_format'));
  await assert.rejects(wrapTo(other.ecdsa.publicJwk, secret, 'data-key'), code('jwk_format'), 'an ECDSA key cannot receive a wrap');
  await assert.rejects(wrapTo(ecdh.publicJwk, new Uint8Array(16 * 1024 + 1), 'data-key'), code('data_format'));
  assert.equal(WRAP_CONTEXT, 'health-check/wrap/v1');
});

test('B2 record: private halves sealed under the data key (enc3), public halves clear; it opens only with that key', async () => {
  const keys = await createPersonKeys();
  const { key } = await createDataKey();
  const record = await personKeysRecord(keys, key, '2026-12-14T10:00:00.000Z');
  assert.deepEqual(Object.keys(record), ['version', 'kind', 'created', 'ecdh', 'ecdsa', 'sealed']);
  assert.match(record.sealed, /^enc3:/);
  const text = JSON.stringify(record);
  for (const use of ['ecdh', 'ecdsa']) assert.equal(text.includes(keys[use].privateJwk.d), false, 'no private half in clear');
  assert.equal(record.ecdsa.fingerprint, await fingerprint(keys.ecdsa.publicJwk));
  assert.deepEqual((await publicPersonKeys(record)).ecdh.publicJwk, keys.ecdh.publicJwk);

  const opened = await openPersonKeys(record, key);
  assert.equal(opened.ecdsa.privateKey.extractable, false);
  const sig = await sign(opened.ecdsa.privateKey, 'hello', 'test');
  assert.equal(await verify(keys.ecdsa.publicJwk, sig, 'hello', 'test'), true);
  const w = await wrapTo(record.ecdh.publicJwk, 'to the person', 'test');
  assert.equal(new TextDecoder().decode(await unwrapWith(opened.ecdh.privateKey, w, 'test')), 'to the person');

  await assert.rejects(openPersonKeys(record, (await createDataKey()).key), code('person_keys_open_failed'));
  await assert.rejects(openPersonKeys({ ...record, created: '2026-12-14T10:00:01.000Z' }, key), code('person_keys_open_failed'), 'created is bound');
  // Public halves swapped for another person's (with their right fingerprints): the sealed part no longer opens.
  const other = await personKeysRecord(await createPersonKeys(), key, record.created);
  await assert.rejects(openPersonKeys({ ...record, ecdsa: other.ecdsa }, key), code('person_keys_open_failed'));
  await assert.rejects(openPersonKeys({ ...record, sealed: other.sealed }, key), code('person_keys_open_failed'));
  await assert.rejects(publicPersonKeys({ ...record, ecdh: { ...record.ecdh, fingerprint: other.ecdh.fingerprint } }), code('record_format'));
  assert.throws(() => checkPersonKeysRecord({ ...record, note: 'x' }), code('record_format'));
  assert.throws(() => checkPersonKeysRecord({ ...record, ecdh: { ...record.ecdh, privateJwk: keys.ecdh.privateJwk } }), code('record_format'));
  await assert.rejects(personKeysRecord({ ecdh: keys.ecdh, ecdsa: { ...keys.ecdsa, privateJwk: (await createPersonKeys()).ecdsa.privateJwk } }, key), code('jwk_format'), 'a private half that is not its public half\'s');
});

test('B2 device key: made non-extractable, kept, signs; exportKey refused; forget deletes it', async () => {
  const store = memoryDeviceStore();
  assert.equal(await deviceKey({ store, create: false }), null);
  const a = await deviceKey({ store });
  const b = await deviceKey({ store });
  assert.equal(a.fingerprint, b.fingerprint, 'the same key on each use');
  assert.equal(a.fingerprint, await fingerprint(a.publicJwk));
  assert.equal('privateKey' in a, false, 'the handle carries no private key');
  const kept = await store.get();
  assert.equal(kept.privateKey.extractable, false);
  await assert.rejects(globalThis.crypto.subtle.exportKey('jwk', kept.privateKey));
  await assert.rejects(globalThis.crypto.subtle.exportKey('pkcs8', kept.privateKey));
  const sig = await a.sign('row 1', 'entry-row');
  assert.equal(await verify(a.publicJwk, sig, 'row 1', 'entry-row'), true);
  // An extractable key slipped into the store is not used.
  const loose = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const tampered = memoryDeviceStore();
  await tampered.create({ ...kept, privateKey: loose.privateKey });
  assert.equal(await deviceKey({ store: tampered, create: false }), null);
  assert.notEqual((await deviceKey({ store: tampered })).fingerprint, a.fingerprint, 'replaced by a fresh one');

  assert.equal(await forgetDeviceKey({ store }), true);
  assert.equal(await deviceKey({ store, create: false }), null);
  assert.notEqual((await deviceKey({ store })).fingerprint, a.fingerprint);
  assert.equal(DEVICE_KEYS_DATABASE, 'health-check-device-keys');
  assert.equal(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'), 'Firefox on Linux');
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), 'Safari on iPhone');
  assert.equal(deviceLabel(''), 'A browser');
});

test('B2 device key in IndexedDB: its own database, kept across uses, untouched by End session', async (t) => {
  const { installDeviceStorage } = await import('./helpers.mjs');
  const storage = installDeviceStorage(t);
  const { forgetDevice } = await import('../site/api/latest/device.mjs');
  const a = await deviceKey({ store: indexedDbDeviceStore() });
  assert.ok(storage.databases.get(DEVICE_KEYS_DATABASE)?.get('keys')?.has('device'));
  await forgetDevice(); // End session
  assert.equal((await deviceKey({ store: indexedDbDeviceStore(), create: false }))?.fingerprint, a.fingerprint, 'End session keeps the device key');
  // Two makers at once keep the first.
  const s = indexedDbDeviceStore();
  assert.equal((await s.create({ version: 1, privateKey: null })).fingerprint, a.fingerprint);
  await forgetDeviceKey({ store: s });
  assert.equal(await deviceKey({ store: s, create: false }), null);
});

test('B2 device list: strict, merged without losing a device, removed stays removed', async () => {
  const one = await deviceKey({ store: memoryDeviceStore() }), two = await deviceKey({ store: memoryDeviceStore() });
  const a = await checkDevices({ version: 1, kind: 'health-check-devices', devices: [deviceEntry(one, 'Firefox on Linux', '2026-12-14T09:00:00.000Z')] });
  const b = await checkDevices({ version: 1, kind: 'health-check-devices', devices: [{ ...deviceEntry(one, 'Chrome on Mac', '2026-12-14T08:00:00.000Z'), removed: '2026-12-14T11:00:00.000Z' }, deviceEntry(two, 'Safari on iPhone', '2026-12-14T10:00:00.000Z')] });
  const m = mergeDevices(a, b);
  assert.deepEqual(m.devices.map(d => [d.fingerprint, d.label, d.added, d.removed]), [
    [one.fingerprint, 'Firefox on Linux', '2026-12-14T08:00:00.000Z', '2026-12-14T11:00:00.000Z'],
    [two.fingerprint, 'Safari on iPhone', '2026-12-14T10:00:00.000Z', undefined]]);
  // Either order keeps the same devices and times (the name is the first list's).
  const strip = l => l.devices.map(({ label, ...d }) => d);
  assert.deepEqual(strip(mergeDevices(b, a)), strip(m));
  for (const bad of [{ ...a, extra: 1 }, { ...a, version: 2 }, { ...a, devices: [{ ...a.devices[0], fingerprint: two.fingerprint }] },
    { ...a, devices: [a.devices[0], a.devices[0]] }, { ...a, devices: [{ ...a.devices[0], label: '<b>' }] }, { ...a, devices: [{ ...a.devices[0], note: 'x' }] },
    { ...a, devices: [{ ...a.devices[0], removed: 'soon' }] }]) {
    await assert.rejects(checkDevices(bad), code('devices_format'), JSON.stringify(bad).slice(0, 80));
  }
});

async function signedDrive(fake, deviceKeys = memoryDeviceStore(), deviceName = 'Firefox on Linux') {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys, deviceName });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const appFiles = (fake, name) => [...fake.files.values()].filter(f => f.name === name);

test('B2 on the fake Google: nothing before the first save; then the keys once, sealed, listed, and read back on another device', async () => {
  const fake = fakeGoogle();
  const deviceKeys = memoryDeviceStore();
  const drive = await signedDrive(fake, deviceKeys);
  const before = await drive.keys();
  assert.deepEqual(before, { person: null, device: null, devices: [], devicesTrusted: false, devicesStale: false, devicesUnknown: false, waiting: true });
  assert.equal(appFiles(fake, KEYS).length, 0);
  assert.equal(await deviceKeys.get(), undefined, 'no device key before the first save');

  await drive.save({ ...response, label: 'Synthetic check 1' });
  const k = await drive.keys();
  assert.equal(k.waiting, false);
  assert.equal(k.person.made, true);
  assert.equal(k.person.ecdh.fingerprint, await fingerprint(k.person.ecdh.publicJwk));
  assert.equal(JSON.stringify(k).includes('"d"'), false, 'no private half leaves the drive store');
  assert.equal(appFiles(fake, KEYS).length, 1);
  const stored = JSON.parse(appFiles(fake, KEYS)[0].content);
  assert.match(stored.sealed, /^enc3:/);
  assert.equal(k.devices.length, 1);
  assert.equal(k.devices[0].current, true);
  assert.equal(k.devices[0].label, 'Firefox on Linux');
  assert.equal(k.device.fingerprint, k.devices[0].fingerprint);

  // Again: nothing new is written.
  const writes = fake.log.fetches.filter(f => f.method !== 'GET').length;
  const again = await drive.keys();
  assert.equal(again.person.made, false);
  assert.equal(again.person.ecdsa.fingerprint, k.person.ecdsa.fingerprint);
  assert.equal(fake.log.fetches.filter(f => f.method !== 'GET').length, writes, 'no write when all is in place');

  // Another device: the same person keys, a second device in the list.
  const other = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const o = await other.keys();
  assert.equal(o.person.ecdh.fingerprint, k.person.ecdh.fingerprint);
  assert.equal(o.devices.length, 2);
  assert.deepEqual(o.devices.map(d => d.current), [false, true]);
  assert.equal(appFiles(fake, KEYS).length, 1);
  assert.equal(appFiles(fake, DEVICES).length, 1, 'one device list, replaced in place');
  // keys({ create: false }) only reads.
  const reader = await signedDrive(fake, memoryDeviceStore());
  const r = await reader.keys({ create: false });
  assert.equal(r.device, null);
  assert.equal(r.devices.length, 2);
});

test('B2 race: two devices making the keys at once both end up with the oldest file', async () => {
  const fake = fakeGoogle();
  const a = await signedDrive(fake);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const [ka, kb] = await Promise.all([a.keys(), b.keys()]);
  const files = appFiles(fake, KEYS);
  assert.ok(files.length >= 1);
  const oldest = files.slice().sort((x, y) => x.createdTime.localeCompare(y.createdTime))[0];
  const fp = JSON.parse(oldest.content).ecdh.fingerprint;
  assert.equal(ka.person.ecdh.fingerprint, fp);
  assert.equal(kb.person.ecdh.fingerprint, fp);
  // Read again later: still the oldest, and both devices are listed (a lost list write is merged back).
  const [ra, rb] = [await a.keys(), await b.keys()];
  assert.equal(ra.person.ecdh.fingerprint, fp);
  assert.equal(rb.devices.length, 2);
  // A later duplicate (made by a tab that lost the race) never wins.
  const late = { ...JSON.parse(oldest.content), created: '2026-12-15T00:00:00.000Z' };
  fake.files.set('file-late', { name: KEYS, content: JSON.stringify(late), createdTime: '2026-12-15T00:00:00.000Z', modifiedTime: '2026-12-15T00:00:00.000Z' });
  assert.equal((await b.keys()).person.created, ka.person.created);
});

test('B2 race in the store: a write that finds a file already there keeps it and returns the one kept', async () => {
  const fake = fakeGoogle();
  const drive = await signedDrive(fake);
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const first = await drive.keys();
  // The GoogleStore directly: a second record is not written over the first.
  const { GoogleStore } = await import('../site/api/latest/store.mjs');
  const g = new GoogleStore(config, { questions, env: fake.env });
  await g.signIn();
  await g.grantDrive();
  const { key } = await createDataKey();
  const second = await personKeysRecord(await createPersonKeys(), key);
  const kept = await g.writePersonKeys(second);
  assert.equal(kept.ecdh.fingerprint, first.person.ecdh.fingerprint);
  assert.equal(appFiles(fake, KEYS).length, 1);
  await assert.rejects(g.writePersonKeys({ ...second, extra: 1 }), code('invalid_record'));
});

test('B2 forget this device: marked removed in the list, deleted here, not made again this session', async () => {
  const fake = fakeGoogle();
  const deviceKeys = memoryDeviceStore();
  const drive = await signedDrive(fake, deviceKeys);
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const k = await drive.keys();
  const gone = await drive.forgetThisDevice();
  assert.deepEqual(gone, { forgotten: true, fingerprint: k.device.fingerprint });
  assert.equal(await deviceKeys.get(), undefined);
  const after = await drive.keys();
  assert.equal(after.device, null, 'no new key until the next sign-in');
  assert.equal(after.devices.length, 1);
  assert.match(after.devices[0].removed, /^2\d{3}-/);
  assert.equal(after.person.ecdh.fingerprint, k.person.ecdh.fingerprint, 'the person keys stay');
  // End session (sign out) keeps a device key; a new sign-in after Forget makes a new one.
  const again = await signedDrive(fake, deviceKeys);
  const n = await again.keys();
  assert.notEqual(n.device.fingerprint, k.device.fingerprint);
  assert.deepEqual(n.devices.map(d => Boolean(d.removed)), [true, false]);
  await again.signOut();
  assert.ok(await deviceKeys.get(), 'End session does not delete the device key');
});

test('B2 DemoStore and the rehearsal: the same files in memory', async () => {
  const demo = new DemoStore({ questions });
  await demo.signIn(); await demo.grantDrive();
  const { key } = await createDataKey();
  const rec = await personKeysRecord(await createPersonKeys(), key);
  assert.equal((await demo.writePersonKeys(rec)).sealed, rec.sealed);
  const other = await personKeysRecord(await createPersonKeys(), key);
  assert.equal((await demo.writePersonKeys(other)).sealed, rec.sealed, 'write once: the first is kept');
  const { version } = await demo.readDevices({ withVersion: true });
  assert.equal(version, null);
  await demo.writeDevices({ version: 1, kind: 'health-check-devices', devices: [] }, { expect: null });
  await assert.rejects(demo.writeDevices({ version: 1, kind: 'health-check-devices', devices: [] }, { expect: null }), code('changed'));
  assert.deepEqual(Object.keys(demo.snapshot().appData).sort(), [storeFiles().devices, storeFiles().personKeys]);

  // The rehearsal's in-memory Google, as the example visit uses it.
  const sim = createRehearsal();
  const drive = createDriveStore({ clientId: sim.driveClientId, env: sim.driveEnv, questions, deviceKeys: memoryDeviceStore() });
  await drive.signIn(); await drive.grantDrive();
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const k = await drive.keys();
  assert.ok(k.person && k.device);
  assert.equal(k.devices.length, 1);
  const f = await drive.forgetThisDevice();
  assert.equal(f.forgotten, true);
});

test('B2 files: names per prefix, and the pages say what the keys are', () => {
  assert.equal(storeFiles().personKeys, KEYS);
  assert.equal(storeFiles().devices, DEVICES);
  assert.equal(storeFiles('knee-score').personKeys, 'knee-score.person-keys.json');
  const privacy = readFileSync(new URL('site/privacy/index.html', root), 'utf8');
  for (const words of [KEYS, DEVICES, DEVICE_KEYS_DATABASE, 'Forget this device']) assert.ok(privacy.includes(words), words);
  const how = readFileSync(new URL('site/how-it-works/index.html', root), 'utf8');
  assert.ok(how.includes('Your keys'));
});
