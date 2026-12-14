// Plan item B6, phase 1: agent keys, grants (the data key wrapped to an agent, signed by the person), the signed grants
// list, and the QR encoder. Fictional keys and data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import {
  parseAgentKey, agentKeyText, agentKeyJson, createAgentKey, grantTo, openGrant, verifyGrant, readGrant, grantBytes, checkGrant,
  checkGrants, signGrants, trustedGrants, mergeGrants, withRevocations, grantEntry, grantsRevision, checkAgentName, AGENT_KEY_KIND,
} from '../site/api/latest/agent-grants.mjs';
import { createPersonKeys, fingerprint, CANONICAL_LAST } from '../site/api/latest/person-keys.mjs';
import { qrEncode, qrDecodeData, qrCapacity, qrSvgPath, qrInternals, QR_MAX_BYTES } from '../site/api/latest/qr.mjs';
import { memoryDeviceStore } from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';

const code = c => e => e?.code === c;
const [{ response }] = syntheticUsers(questions, 1, 2026);
const KIND = 'health-check-grants';
const dataKey = () => globalThis.crypto.getRandomValues(new Uint8Array(32));
const personFor = async () => {
  const keys = await createPersonKeys();
  return { keys, personKeys: { ecdsa: { fingerprint: await fingerprint(keys.ecdsa.publicJwk), privateKey: keys.ecdsa.privateJwk } } };
};

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

test('agent key: JSON and compact text both read, to the same key and fingerprint', async () => {
  const agent = await createAgentKey('Example agent');
  const a = await parseAgentKey(agent.text);
  const b = await parseAgentKey(agentKeyJson(agent));
  const c = await parseAgentKey(`  ${agent.text}\n`);
  for (const k of [a, b, c]) {
    assert.equal(k.name, 'Example agent');
    assert.equal(k.fingerprint, agent.fingerprint);
    assert.deepEqual(k.publicJwk, agent.publicJwk);
  }
  assert.match(agent.text, /^hcak1\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]+$/);
  assert.equal(agentKeyText(a), agent.text);
  // Pretty-printed JSON with key_ops [] and ext true (as a browser exports) is read too.
  const pretty = JSON.stringify({ v: 1, kind: AGENT_KEY_KIND, name: 'Claude (session 2)', publicJwk: { ...agent.publicJwk, ext: true } }, null, 2);
  assert.equal((await parseAgentKey(pretty)).name, 'Claude (session 2)');
});

test('agent key: strict, canonical, on the curve', async () => {
  const agent = await createAgentKey('Example agent');
  const json = JSON.parse(agentKeyJson(agent));
  const bad = [
    '', 'hello', '{', JSON.stringify({ ...json, extra: 1 }), JSON.stringify({ ...json, v: 2 }), JSON.stringify({ ...json, kind: 'other' }),
    JSON.stringify({ ...json, name: '' }), JSON.stringify({ ...json, name: ' padded' }), JSON.stringify({ ...json, name: 'x'.repeat(41) }),
    JSON.stringify({ ...json, name: 'bad<name>' }), JSON.stringify({ ...json, name: 'zero​width' }),
    JSON.stringify({ ...json, publicJwk: { ...json.publicJwk, crv: 'P-384' } }),
    JSON.stringify({ ...json, publicJwk: { ...json.publicJwk, d: json.publicJwk.x } }),
    JSON.stringify({ ...json, publicJwk: { ...json.publicJwk, key_ops: ['verify'] } }),
    JSON.stringify({ ...json, publicJwk: { ...json.publicJwk, y: json.publicJwk.x } }), // off the curve (almost surely)
    'hcak2' + agent.text.slice(5), agent.text + '.x', agent.text.replace(/\.[^.]+$/, '.'), 'x'.repeat(2000),
  ];
  for (const t of bad) await assert.rejects(parseAgentKey(t), code('agent_key_format'), t.slice(0, 60));
  await assert.rejects(parseAgentKey(42), code('agent_key_format'));
  // A non-canonical spelling of x (same bytes, unused bits set) is refused, so a key has one fingerprint.
  const last = json.publicJwk.x.at(-1);
  const other = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(last)) + 1];
  assert.ok(CANONICAL_LAST.includes(last) && !CANONICAL_LAST.includes(other));
  const x = json.publicJwk.x.slice(0, -1) + other;
  await assert.rejects(parseAgentKey(JSON.stringify({ ...json, publicJwk: { ...json.publicJwk, x } })), code('agent_key_format'));
  await assert.rejects(parseAgentKey(`hcak1.${x}.${json.publicJwk.y}.${agent.text.split('.')[3]}`), code('agent_key_format'));
  // The name's base64url must be the canonical one for its text.
  const nameB64 = agent.text.split('.')[3];
  await assert.rejects(parseAgentKey(agent.text.replace(nameB64, nameB64 + 'A')), code('agent_key_format'));
  assert.equal(checkAgentName('Example agent'), true);
  assert.equal(checkAgentName('Example agent '), false);
});

test('grant round trip: the agent opens it; another key, another context or any changed byte fails', async () => {
  const agent = await createAgentKey('Example agent');
  const { keys, personKeys } = await personFor();
  const bytes = dataKey();
  const parsed = await parseAgentKey(agent.text);
  const { grant, text } = await grantTo(parsed, bytes, { personKeys, now: () => '2026-12-14T10:00:00.000Z' });
  assert.deepEqual(Object.keys(grant), ['v', 'kind', 'to', 'name', 'wrapped', 'granted', 'by', 'signature']);
  assert.equal(grant.to, agent.fingerprint);
  assert.equal(grant.by, personKeys.ecdsa.fingerprint);
  assert.equal(grant.wrapped.context, 'data-key');
  assert.equal(text, JSON.stringify(grant));
  assert.ok(!text.includes(Buffer.from(bytes).toString('base64')), 'the data key is not in clear');
  assert.deepEqual(await openGrant(text, agent.privateJwk), bytes);
  assert.deepEqual(await openGrant(grant, agent.privateJwk, { personPublicJwk: keys.ecdsa.publicJwk }), bytes);
  assert.equal(await verifyGrant(grant, keys.ecdsa.publicJwk), true);
  // The opened bytes work as an AES-GCM key.
  const k = await crypto.subtle.importKey('raw', await openGrant(text, agent.privateJwk), 'AES-GCM', false, ['encrypt']);
  assert.equal(k.algorithm.name, 'AES-GCM');

  const other = await createAgentKey('Other agent');
  await assert.rejects(openGrant(text, other.privateJwk), code('wrong_key'));
  // A grant whose recipient is rewritten to the other agent: the wrap's additional data no longer matches.
  const moved = JSON.parse(text);
  moved.to = other.fingerprint; moved.wrapped.to = other.fingerprint;
  await assert.rejects(openGrant(JSON.stringify(moved), other.privateJwk), code('unwrap_failed'));
  // Any byte of the wrap changed.
  for (const field of ['iv', 'ct']) {
    const g = JSON.parse(text);
    const b = Buffer.from(g.wrapped[field], 'base64'); b[0] ^= 1; g.wrapped[field] = b.toString('base64');
    await assert.rejects(openGrant(JSON.stringify(g), agent.privateJwk), code('unwrap_failed'), field);
  }
  // Another person's key, or a changed name or time: the signature fails.
  const stranger = await createPersonKeys();
  assert.equal(await verifyGrant(grant, stranger.ecdsa.publicJwk), false);
  await assert.rejects(openGrant(text, agent.privateJwk, { personPublicJwk: stranger.ecdsa.publicJwk }), code('grant_signature'));
  for (const change of [{ name: 'Renamed agent' }, { granted: '2026-12-15T10:00:00.000Z' }]) {
    const g = { ...grant, ...change };
    assert.equal(await verifyGrant(g, keys.ecdsa.publicJwk), false, Object.keys(change)[0]);
    await assert.rejects(openGrant(JSON.stringify(g), agent.privateJwk, { personPublicJwk: keys.ecdsa.publicJwk }), code('grant_signature'));
  }
  // Strict shape.
  for (const g of [{ ...grant, extra: 1 }, { ...grant, v: 2 }, { ...grant, wrapped: { ...grant.wrapped, context: 'other' } },
    { ...grant, wrapped: { ...grant.wrapped, to: 'f'.repeat(64) } }, { ...grant, signature: 'short' }]) {
    assert.throws(() => checkGrant(g), code('grant_format'));
  }
  assert.throws(() => readGrant('not json'), code('grant_format'));
  assert.equal(grantBytes(grant), JSON.stringify({ ...grant, signature: undefined }));
  // Wrong sizes for the data key.
  await assert.rejects(grantTo(parsed, new Uint8Array(16), { personKeys }), code('data_format'));
  await assert.rejects(grantTo({ ...parsed, fingerprint: 'a'.repeat(64) }, bytes, { personKeys }), code('agent_key_format'));
});

test('grants list: signed with a revision, strict, merged, revocations kept', async () => {
  const { keys } = await personFor();
  const a = await parseAgentKey((await createAgentKey('Agent one')).text);
  const b = await parseAgentKey((await createAgentKey('Agent two')).text);
  const list = { version: 1, kind: KIND, grants: [grantEntry(a, '2026-12-14T09:00:00.000Z')] };
  const r3 = await signGrants(list, keys.ecdsa.privateJwk, 3);
  assert.equal(grantsRevision(r3), 3);
  assert.equal(await trustedGrants(r3, keys.ecdsa.publicJwk), true);
  assert.equal(await trustedGrants({ ...r3, revision: 4 }, keys.ecdsa.publicJwk), false, 'the revision is signed');
  assert.equal(await trustedGrants({ ...r3, grants: [{ ...r3.grants[0], revoked: '2026-12-14T10:00:00.000Z' }] }, keys.ecdsa.publicJwk), false);
  assert.equal(await trustedGrants(r3, (await createPersonKeys()).ecdsa.publicJwk), false);
  assert.equal((await signGrants(r3, keys.ecdsa.privateJwk)).revision, 4);
  for (const bad of [{ ...list, revision: 0 }, { ...list, extra: 1 }, { ...list, grants: [{ ...list.grants[0], fingerprint: 'a'.repeat(64) }] },
    { ...list, grants: [list.grants[0], list.grants[0]] }, { ...list, grants: [{ ...list.grants[0], name: '' }] },
    { ...list, grants: [{ ...list.grants[0], revoked: 'never' }] }, { ...list, grants: [{ ...list.grants[0], wrapped: {} }] }]) {
    await assert.rejects(checkGrants(bad), code('grants_format'));
  }
  const merged = mergeGrants(await checkGrants({ ...list, grants: [{ ...list.grants[0], revoked: '2026-12-14T12:00:00.000Z' }] }),
    { grants: [{ ...list.grants[0], revoked: '2026-12-14T11:00:00.000Z' }, grantEntry(b, '2026-12-14T09:30:00.000Z')] });
  assert.deepEqual(merged.grants.map(g => [g.name, g.revoked]), [['Agent one', '2026-12-14T11:00:00.000Z'], ['Agent two', undefined]]);
  const kept = withRevocations(merged, { [b.fingerprint]: '2026-12-14T13:00:00.000Z' });
  assert.equal(kept.grants[1].revoked, '2026-12-14T13:00:00.000Z');
});

async function signedDrive(fake, deviceKeys = memoryDeviceStore()) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: true }, deviceKeys, deviceName: 'Firefox on Linux' });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const grantsFile = (fake) => [...fake.files.values()].find(f => f.name === 'health-check.grants.json');
const dataKeyRaw = (fake) => JSON.parse([...fake.files.values()].find(f => f.name === 'health-check-data-key.json').content).raw;

test('drive store: grant an agent, the list signed and read back; revoke marks it, permanently', async () => {
  const fake = fakeGoogle();
  const keysA = memoryDeviceStore();
  const drive = await signedDrive(fake, keysA);
  const agent = await createAgentKey('Example agent');
  await assert.rejects(drive.grantAgent(agent.text), code('waiting'), 'no data key before the first save');
  await drive.save({ ...response, label: 'Synthetic check 1' });
  assert.deepEqual((await drive.grants()).grants, []);
  await assert.rejects(drive.grantAgent('not a key'), code('agent_key'));
  const { grant, text, agent: who } = await drive.grantAgent(agent.text);
  assert.deepEqual(who, { name: 'Example agent', fingerprint: agent.fingerprint });
  const opened = await openGrant(text, agent.privateJwk);
  assert.equal(Buffer.from(opened).toString('base64'), dataKeyRaw(fake), 'the agent holds the data key');
  const keys = await drive.keys({ create: false });
  assert.equal(await verifyGrant(grant, keys.person.ecdsa.publicJwk), true, 'signed by the person');
  const g = await drive.grants();
  assert.equal(g.trusted, true);
  assert.deepEqual(g.grants.map(x => [x.name, x.fingerprint, Boolean(x.revoked)]), [['Example agent', agent.fingerprint, false]]);
  const stored = JSON.parse(grantsFile(fake).content);
  assert.ok(!grantsFile(fake).content.includes(grant.wrapped.ct), 'the list holds no wrapped key');
  assert.equal(stored.revision, 1);

  const r = await drive.revokeGrant(agent.fingerprint);
  assert.ok(r.grants[0].revoked);
  await assert.rejects(drive.grantAgent(agent.text), code('revoked'), 'a revoked key is never granted again');
  await assert.rejects(drive.revokeGrant('e'.repeat(64)), code('unknown_grant'));

  // An older list put back (the grant active again): stale, shown with nothing decided; the next write keeps the revocation.
  const revokedContent = grantsFile(fake).content;
  grantsFile(fake).content = JSON.stringify(stored);
  const stale = await drive.grants();
  assert.equal(stale.trusted, false);
  assert.equal(stale.stale, true);
  await assert.rejects(drive.grantAgent(agent.text), code('revoked'), 'this browser saw the revocation');
  const two = await createAgentKey('Second agent');
  await drive.grantAgent(two.text);
  const after = await drive.grants();
  assert.equal(after.trusted, true);
  assert.ok(after.grants.find(x => x.fingerprint === agent.fingerprint).revoked, 'the revocation survives the stale list');
  assert.ok(JSON.parse(grantsFile(fake).content).revision > JSON.parse(revokedContent).revision);

  // An unsigned list (changed by hand) is shown, not trusted.
  const edited = JSON.parse(grantsFile(fake).content);
  delete edited.grants[0].revoked;
  grantsFile(fake).content = JSON.stringify(edited);
  assert.equal((await drive.grants()).trusted, false);
});

test('drive store: an unreadable seen note refuses a grant', async () => {
  const fake = fakeGoogle();
  const inner = memoryDeviceStore();
  let failing = false;
  const drive = await signedDrive(fake, { ...inner, seen: async p => { if (failing) throw new Error('blocked'); return inner.seen(p); } });
  await drive.save({ ...response, label: 'Synthetic check 1' });
  await drive.keys();
  failing = true;
  await assert.rejects(drive.grantAgent((await createAgentKey('Example agent')).text), code('seen_unknown'));
  assert.equal(grantsFile(fake), undefined);
});

// QR: the standard's published values, then round trips through a reader of the symbol.
test('QR: capacities, Reed-Solomon, format and version bits and alignment positions match ISO/IEC 18004', () => {
  // Byte mode, level M, versions 1 to 40 (ISO/IEC 18004 Table 7).
  assert.deepEqual([...Array(40)].map((_, i) => qrCapacity(i + 1)), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504,
    560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331]);
  assert.equal(QR_MAX_BYTES, 2331);
  // The worked 1-M example's data codewords and their 10 error correction codewords.
  assert.deepEqual(qrInternals.reedSolomon([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // Format information for level M, masks 0 to 7 (Annex C, Table C.1).
  assert.deepEqual([...Array(8)].map((_, m) => qrInternals.formatBits(m).toString(2).padStart(15, '0')), ['101010000010010', '101000100100101',
    '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000']);
  // Version information (Annex D, Table D.1).
  assert.equal(qrInternals.versionBits(7), 0x07c94);
  assert.equal(qrInternals.versionBits(21), 0x15683);
  assert.equal(qrInternals.versionBits(40), 0x28c69);
  // Alignment pattern centres (Annex E, Table E.1).
  assert.deepEqual(qrInternals.alignment(1), []);
  assert.deepEqual(qrInternals.alignment(2), [6, 18]);
  assert.deepEqual(qrInternals.alignment(7), [6, 22, 38]);
  assert.deepEqual(qrInternals.alignment(32), [6, 34, 60, 86, 112, 138]);
  assert.deepEqual(qrInternals.alignment(40), [6, 30, 58, 86, 114, 142, 170]);
});

test('QR: every size round trips, each mask reads back, the finder patterns are in place', async () => {
  for (const n of [0, 1, 14, 15, 26, 27, 100, 213, 214, 500, 1000, 1500, 2331]) {
    const s = Buffer.alloc(n, 0).map((_, i) => (i * 37 + 11) & 255);
    const q = qrEncode(new Uint8Array(s));
    assert.equal(q.size, q.version * 4 + 17);
    assert.ok(q.version === 1 || qrCapacity(q.version - 1) < n, 'the smallest version that fits');
    assert.deepEqual(Buffer.from(qrDecodeData(q.modules)), Buffer.from(s), String(n));
  }
  for (let mask = 0; mask < 8; mask++) {
    const q = qrEncode('Example agent grant', { mask });
    assert.equal(q.mask, mask);
    assert.equal(new TextDecoder().decode(qrDecodeData(q.modules)), 'Example agent grant');
  }
  assert.throws(() => qrEncode('x'.repeat(2332)), RangeError);
  const q = qrEncode('hcak1');
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [r0, c0] of [[0, 0], [0, q.size - 7], [q.size - 7, 0]]) {
    assert.deepEqual(finder.map((_, r) => q.modules[r0 + r].slice(c0, c0 + 7).join('')), finder);
  }
  assert.equal(q.modules[q.size - 8][8], 1, 'the dark module');
  // A flipped data module is caught by the reader's Reed-Solomon check.
  const broken = q.modules.map(r => [...r]);
  broken[q.size - 1][q.size - 1] ^= 1;
  assert.throws(() => qrDecodeData(broken));
  assert.match(qrSvgPath(q), /^(M\d+ \d+h1v1h-1z)+$/);
  // A real grant fits.
  const agent = await createAgentKey('Example agent');
  const { personKeys } = await personFor();
  const { text } = await grantTo(await parseAgentKey(agent.text), dataKey(), { personKeys });
  const g = qrEncode(text);
  assert.ok(g.version <= 25, `a grant is version ${g.version}`);
  assert.equal(new TextDecoder().decode(qrDecodeData(g.modules)), text);
});
