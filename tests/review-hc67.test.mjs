// Review HC67 (cl-1.google.dev gen 6 on e3fc3e2 and 99394b6): the in-page note when the store cannot keep one
// (HC67-1), a seen note from before review HC66 (no kept list) on an upgraded browser (HC67-2), a revocation made on
// another device while a grant is being made (HC67-3), the nits (HC67-4), and tests that pin what the mutants showed
// was untested. Fictional keys and data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { memoryDeviceStore } from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { config } from '../site/api/latest/config.js';
import {
  parseAgentKey, agentKeyJson, createAgentKey, grantTo, verifyGrant, readGrant, signGrants, trustedGrants, grantsBytes,
  GRANTS_SIGN_CONTEXT, GRANT_SIGN_CONTEXT, MAX_AGENT_KEY_TEXT,
} from '../site/api/latest/agent-grants.mjs';
import { createPersonKeys, fingerprint, sign } from '../site/api/latest/person-keys.mjs';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const DEVICES = 'health-check.devices.json';
const GRANTS = 'health-check.grants.json';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

async function signedDrive(fake, deviceKeys = memoryDeviceStore(), deviceName = 'Firefox on Linux') {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: true }, deviceKeys, deviceName });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const fileOf = (fake, name) => [...fake.files.values()].find(f => f.name === name);
const stored = (fake, name = DEVICES) => JSON.parse(fileOf(fake, name).content);
const entryOf = (list, fp) => list.devices.find(d => d.fingerprint === fp);

// A, B and C listed, then B removed; A has seen the removal. keysA is A's device key store.
async function threeDevices(keysA) {
  const fake = fakeGoogle();
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  const ka = await a.keys();
  const onlyA = fileOf(fake, DEVICES).content;
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const kb = await b.keys();
  const c = await signedDrive(fake, memoryDeviceStore(), 'Chrome on Windows');
  const kc = await c.keys();
  await b.forgetThisDevice();
  const seen = await a.keys();
  assert.equal(seen.devicesTrusted, true);
  assert.ok(entryOf(seen, kb.device.fingerprint).removed);
  return { fake, a, ka, kb, kc, onlyA, latest: fileOf(fake, DEVICES).content };
}

test('HC67-1: when the store cannot keep a note, this page still refuses an older list put back', async () => {
  const inner = memoryDeviceStore();
  // seen() works; noteSeen() always throws, so what this browser has seen lives only in this page's memory.
  const keysA = { ...inner, noteSeen: async () => { throw new Error('storage full'); } };
  const fake = fakeGoogle();
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  await a.keys();
  const before = fileOf(fake, DEVICES).content;
  const b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await b.keys();
  assert.equal((await a.keys()).devicesTrusted, true);
  assert.deepEqual(await inner.seen((await a.keys({ create: false })).person.ecdsa.fingerprint), { revision: 0, removed: {} }, 'the store kept nothing');
  fileOf(fake, DEVICES).content = before;
  const r = await a.keys({ create: false });
  assert.equal(r.devicesTrusted, false, 'the older list is not trusted');
  assert.equal(r.devicesStale, true);
  assert.equal(r.devicesUnknown, false, 'this page kept the list it trusted, so it can still write from it');
  const w = await a.keys();
  assert.equal(w.devicesTrusted, true);
  assert.ok(stored(fake).devices.length >= 2, 'B is kept: the write started from the list this page kept');
});

test('HC67-2: a seen note from before HC66 (a revision, no list) on an upgraded browser: a stale list is unknown, nothing written', async () => {
  const inner = memoryDeviceStore();
  // The HC65 code kept { revision, removed } only: notes written through it carry no list.
  const old = { ...inner, noteSeen: (p, note) => inner.noteSeen(p, { revision: note.revision, removed: note.removed }) };
  const { fake, ka, kb, kc, onlyA, latest } = await threeDevices(old);
  assert.equal((await inner.seen(ka.person.ecdsa.fingerprint)).list, undefined, 'the note has no list');
  // The browser is upgraded: a new page, the same store, now keeping lists.
  const a2 = await signedDrive(fake, inner, 'Firefox on Linux');
  fileOf(fake, DEVICES).content = onlyA;
  const k = await a2.keys();
  assert.equal(k.devicesTrusted, false);
  assert.equal(k.devicesStale, true);
  assert.equal(k.devicesUnknown, true, 'treated as unknown');
  assert.equal(fileOf(fake, DEVICES).content, onlyA, 'nothing written: C is not dropped');
  assert.equal((await a2.keys()).devicesUnknown, true, 'still unknown on the next connection');
  assert.equal(fileOf(fake, DEVICES).content, onlyA);
  // The newer list read again (from a device that has it): trusted, kept; an older list put back after that is
  // written over from the kept list, as review HC66-1.
  fileOf(fake, DEVICES).content = latest;
  assert.equal((await a2.keys()).devicesTrusted, true);
  assert.equal((await inner.seen(ka.person.ecdsa.fingerprint)).list.revision, JSON.parse(latest).revision, 'kept now');
  fileOf(fake, DEVICES).content = onlyA;
  const again = await a2.keys();
  assert.equal(again.devicesTrusted, true);
  assert.equal(entryOf(stored(fake), kc.device.fingerprint)?.removed, undefined, 'C is kept');
  assert.ok(entryOf(stored(fake), kb.device.fingerprint)?.removed, 'B stays removed');
});

test('HC67-2: a kept list whose signature fails is not a base: refused, nothing written (pins the check in lastTrusted)', async () => {
  const inner = memoryDeviceStore();
  let forge = false;
  const keysA = { ...inner, seen: async (p) => {
    const s = await inner.seen(p);
    if (!forge || !s.list) return s;
    // The same revision, C taken out: the signature no longer holds.
    return { ...s, list: { ...s.list, devices: s.list.devices.slice(0, 1) } };
  } };
  const { fake, kc, onlyA } = await threeDevices(keysA);
  // A new page: no list in its memory, so only the store's (forged) one.
  const a2 = await signedDrive(fake, keysA, 'Firefox on Linux');
  forge = true;
  fileOf(fake, DEVICES).content = onlyA;
  const k = await a2.keys();
  assert.equal(k.devicesUnknown, true);
  assert.equal(fileOf(fake, DEVICES).content, onlyA, 'the forged list wrote nothing');
  assert.equal(entryOf(JSON.parse(onlyA), kc.device.fingerprint), undefined);
});

test('HC67-3: a revocation made on another device while a grant is being made: refused, no grant given', async () => {
  const fake = fakeGoogle();
  const innerA = memoryDeviceStore();
  let armed = false, reads = 0, b = null, agent = null;
  // A's grantAgent reads its grants note twice: once for its own check (1), once in the write (2, after the list's
  // version is read). B revokes at the second: after A checked, before A's write.
  const keysA = { ...innerA, seen: async (p) => {
    if (armed && p.startsWith('grants:') && ++reads === 2) await b.revokeGrant(agent.fingerprint);
    return innerA.seen(p);
  } };
  const a = await signedDrive(fake, keysA, 'Firefox on Linux');
  await a.save({ ...response, label: 'Synthetic check 1' });
  agent = await createAgentKey('Example agent');
  await a.grantAgent(agent.text);
  b = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await b.keys();
  assert.equal((await b.grants()).trusted, true);
  armed = true;
  await assert.rejects(a.grantAgent(agent.text), code('revoked'));
  armed = false;
  assert.ok(reads >= 2, 'B revoked during the grant');
  const g = await a.grants();
  assert.equal(g.trusted, true);
  assert.ok(g.grants.find(x => x.fingerprint === agent.fingerprint).revoked, 'the revocation stays');
  await assert.rejects(a.grantAgent(agent.text), code('revoked'));
});

test('HC67-3: the data key bytes handed to the wrap are zeroed after it', async () => {
  const fake = fakeGoogle();
  const a = await signedDrive(fake);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const real = GoogleStore.prototype.loadDataKeyBytes;
  const given = [];
  GoogleStore.prototype.loadDataKeyBytes = async function () { const b = await real.call(this); given.push(b); return b; };
  try { await a.grantAgent((await createAgentKey('Example agent')).text); }
  finally { GoogleStore.prototype.loadDataKeyBytes = real; }
  assert.equal(given.length, 1);
  assert.equal(given[0].length, 32);
  assert.ok(given[0].every(x => x === 0), 'zeroed');
});

test('HC67: a trusted list that shows active a grant this browser saw revoked is shown revoked (pins withRevocations in grantsNow)', async () => {
  const fake = fakeGoogle();
  const a = await signedDrive(fake);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const agent = await createAgentKey('Example agent');
  await a.grantAgent(agent.text);
  const active = fileOf(fake, GRANTS).content;
  await a.revokeGrant(agent.fingerprint);
  const top = stored(fake, GRANTS).revision;
  // The older list put back, then a fresh browser that never saw the revocation signs it again, at A's revision.
  fileOf(fake, GRANTS).content = active;
  const d = await signedDrive(fake, memoryDeviceStore(), 'Edge on Windows');
  await d.grantAgent((await createAgentKey('Second agent')).text);
  assert.ok(stored(fake, GRANTS).revision >= top);
  assert.equal(stored(fake, GRANTS).grants.find(x => x.fingerprint === agent.fingerprint).revoked, undefined, 'D wrote it active');
  const g = await a.grants();
  assert.equal(g.trusted, true);
  assert.ok(g.grants.find(x => x.fingerprint === agent.fingerprint).revoked, 'shown revoked');
});

const personFor = async () => {
  const keys = await createPersonKeys();
  return { keys, personKeys: { ecdsa: { fingerprint: await fingerprint(keys.ecdsa.publicJwk), privateKey: keys.ecdsa.privateJwk } } };
};
const dataKey = () => globalThis.crypto.getRandomValues(new Uint8Array(32));

test('HC67-4: verifyGrant needs by to name the key that signed (a grant signed by the person naming another by fails)', async () => {
  const { keys, personKeys } = await personFor();
  const agent = await createAgentKey('Example agent');
  const other = 'c'.repeat(64);
  const { grant } = await grantTo(agent, dataKey(), { personKeys: { ecdsa: { ...personKeys.ecdsa, fingerprint: other } } });
  assert.equal(grant.by, other);
  assert.equal(await verifyGrant(grant, keys.ecdsa.publicJwk), false, 'signed by the person, but by names another key');
  const ok = await grantTo(agent, dataKey(), { personKeys });
  assert.equal(await verifyGrant(ok.grant, keys.ecdsa.publicJwk), true);
});

test('HC67-4: the grants list is signed in the context "grants", apart from a grant\'s "grant"', async () => {
  assert.equal(GRANTS_SIGN_CONTEXT, 'grants');
  assert.equal(GRANT_SIGN_CONTEXT, 'grant');
  const { keys } = await personFor();
  const list = { version: 1, kind: 'health-check-grants', revision: 1, grants: [] };
  const bytes = await grantsBytes(list);
  const byHand = { ...list, signature: await sign(keys.ecdsa.privateJwk, bytes, 'grants') };
  assert.equal(await trustedGrants(byHand, keys.ecdsa.publicJwk), true, 'a list signed by hand in the context grants');
  const asGrant = { ...list, signature: await sign(keys.ecdsa.privateJwk, bytes, 'grant') };
  assert.equal(await trustedGrants(asGrant, keys.ecdsa.publicJwk), false, 'the same bytes signed as a grant');
  const signed = await signGrants(list, keys.ecdsa.privateJwk, 1);
  assert.equal(signed.signature.length, byHand.signature.length);
  assert.equal(await trustedGrants({ ...byHand, signature: signed.signature }, keys.ecdsa.publicJwk), true);
});

test('HC67-4: the compact name must be its canonical base64url', async () => {
  const agent = await createAgentKey('A');
  const parts = agent.text.split('.');
  assert.equal(parts[3], 'QQ');
  assert.equal((await parseAgentKey(agent.text)).name, 'A');
  // "QR" decodes to "A" too (the unused low bits set): not canonical.
  assert.equal(atob('QR=='), 'A');
  await assert.rejects(parseAgentKey([...parts.slice(0, 3), 'QR'].join('.')), code('agent_key_format'));
});

test('HC67-4: an agent key over the cap is refused before trim, however it is padded', async () => {
  const agent = await createAgentKey('Example agent');
  const json = agentKeyJson(agent);
  assert.ok(json.length < MAX_AGENT_KEY_TEXT);
  // Spaces inside the JSON: still a valid key, but too long.
  const inside = json.replace('{', '{' + ' '.repeat(MAX_AGENT_KEY_TEXT + 1 - json.length));
  assert.equal(inside.length, MAX_AGENT_KEY_TEXT + 1);
  await assert.rejects(parseAgentKey(inside), code('agent_key_format'));
  const atCap = json.replace('{', '{' + ' '.repeat(MAX_AGENT_KEY_TEXT - json.length));
  assert.equal((await parseAgentKey(atCap)).fingerprint, agent.fingerprint, 'at the cap it reads');
  // Around it: the cap counts the text as given.
  await assert.rejects(parseAgentKey(' '.repeat(MAX_AGENT_KEY_TEXT) + agent.text), code('agent_key_format'));
  await assert.rejects(parseAgentKey(agent.text + '\n'.repeat(MAX_AGENT_KEY_TEXT)), code('agent_key_format'));
  assert.equal((await parseAgentKey(' ' + agent.text + '\n')).fingerprint, agent.fingerprint);
});

test('HC67-4: JSON with a key twice is refused, in an agent key and in a grant', async () => {
  const agent = await createAgentKey('Example agent');
  const other = await createAgentKey('Other agent');
  const json = agentKeyJson(agent);
  // JSON.parse keeps the last: two readers could see two keys.
  const twice = json.replace('"publicJwk":', `"publicJwk":${JSON.stringify(other.publicJwk)},"publicJwk":`);
  assert.equal(JSON.parse(twice).publicJwk.x, agent.publicJwk.x);
  await assert.rejects(parseAgentKey(twice), code('agent_key_format'));
  const nested = json.replace('"kty":"EC"', '"kty":"EC","kty":"EC"');
  assert.notEqual(nested, json);
  await assert.rejects(parseAgentKey(nested), code('agent_key_format'), 'a key twice in the inner object');
  // The same key in two different objects, and a value that looks like a key, are fine.
  const fine = json.replace('"name":"Example agent"', '"name":"Example agent"');
  assert.equal((await parseAgentKey(fine)).name, 'Example agent');

  const { personKeys } = await personFor();
  const { text } = await grantTo(agent, dataKey(), { personKeys });
  assert.equal(readGrant(text).to, agent.fingerprint);
  assert.throws(() => readGrant(text.replace('"to":', `"to":"${'d'.repeat(64)}","to":`)), code('grant_format'));
  assert.throws(() => readGrant(text.replace('"iv":', '"iv":"x","iv":')), code('grant_format'), 'inside the wrap');
  // Escaped quotes and backslashes inside strings do not confuse the check.
  assert.throws(() => readGrant('{"a\\"b":1,"a\\"b":2}'), code('grant_format'));
  assert.throws(() => readGrant('{"a":"x\\\\","b":{"a":1},"c":[{"a":1},{"a":2}]}'), code('grant_format'), 'distinct keys: refused only for its fields');
});

test('HC67-2: the grants list too: a stale list with a note from before HC66 refuses a grant and a revocation', async () => {
  const fake = fakeGoogle();
  const inner = memoryDeviceStore();
  const old = { ...inner, noteSeen: (p, note) => inner.noteSeen(p, { revision: note.revision, removed: note.removed }) };
  const a = await signedDrive(fake, old);
  await a.save({ ...response, label: 'Synthetic check 1' });
  const one = await createAgentKey('Example agent');
  await a.grantAgent(one.text);
  const first = fileOf(fake, GRANTS).content;
  await a.grantAgent((await createAgentKey('Second agent')).text);
  const a2 = await signedDrive(fake, inner);
  fileOf(fake, GRANTS).content = first;
  const g = await a2.grants();
  assert.deepEqual([g.trusted, g.stale, g.unknown], [false, true, true]);
  await assert.rejects(a2.revokeGrant(one.fingerprint), code('seen_unknown'));
  await assert.rejects(a2.grantAgent((await createAgentKey('Third agent')).text), code('seen_unknown'));
  assert.equal(fileOf(fake, GRANTS).content, first, 'nothing written: the second agent is not dropped');
});

test('HC67-2: a kept list below the revision noted is not a base either (pins the revision check in lastTrusted)', async () => {
  const inner = memoryDeviceStore();
  let early = null, swap = false;
  const keysA = { ...inner, seen: async (p) => {
    const s = await inner.seen(p);
    if (s.list && !early) early = s.list;
    return swap && s.list ? { ...s, list: early } : s;
  } };
  const { fake, kc, onlyA, latest } = await threeDevices(keysA);
  assert.ok(early.revision < JSON.parse(latest).revision, 'a signed list, but an older one');
  const a2 = await signedDrive(fake, keysA, 'Firefox on Linux');
  swap = true;
  fileOf(fake, DEVICES).content = onlyA;
  assert.equal((await a2.keys()).devicesUnknown, true);
  assert.equal(fileOf(fake, DEVICES).content, onlyA, 'nothing written');
  assert.equal(entryOf(JSON.parse(onlyA), kc.device.fingerprint), undefined);
});
