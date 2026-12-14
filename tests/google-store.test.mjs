// GoogleStore (on the vendored G17 v0.11.0) against an in-memory stand-in for Google: google.accounts.oauth2 and the
// Drive and Sheets APIs. No network: the real fetch is replaced by one that throws.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { questions, fakeGoogle } from './helpers.mjs';
import { GoogleStore, StoreError, profilePhoto, PHOTO_HOST, SIGN_IN_SCOPES, DRIVE_SCOPES, API_HOSTS, KEY_FILE, CONFIG_FILE, DATA_KEY_FILE, storeFiles } from '../site/api/latest/store.mjs';
import { createUserKey, unwrapUserKey, createDataKey, isEncrypted } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { config } from '../site/api/latest/config.js';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';

const PASS = 'test passphrase (synthetic)';
const APPDATA = DRIVE_SCOPES[0], FILE = DRIVE_SCOPES[1];

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const newStore = (fake, extra = {}) => new GoogleStore({ clientId: config.clientId, ...extra }, { questions, env: fake.env });

test('sign-in asks once for identity, drive.appdata and drive.file, with include_granted_scopes false, and revokes nothing', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  const me = await g.signIn();
  assert.equal(me.email, 'synthetic-sub-0001@example.invalid');
  assert.equal(g.keyOwner, 'synthetic-sub-0001');
  assert.deepEqual(fake.log.tokenRequests, [{ scope: ['openid', 'email', 'profile', APPDATA, FILE].join(' '), include_granted_scopes: false, client_id: config.clientId }]);
  assert.deepEqual(fake.log.fetches.map((f) => new URL(f.url).pathname), ['/oauth2/v3/userinfo']);
  assert.equal(g.driveGranted, true);
  assert.deepEqual([...SIGN_IN_SCOPES], ['openid', 'email', 'profile', APPDATA, FILE]);
  assert.deepEqual(fake.log.revoked, []);
});

test('after sign-in, Drive set-up asks Google for no second consent', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive();
  assert.equal(fake.log.tokenRequests.length, 1);
  assert.deepEqual(fake.log.revoked, [], 'no revoke on grant (R1)');
  assert.match(g.sheetId, /^synthetic-sheet-/);
  // The spreadsheet pointer is in the app data folder.
  assert.deepEqual([...fake.files.values()].map((f) => [f.name, f.parents]), [[CONFIG_FILE, ['appDataFolder']]]);
});

test('a token with a scope beyond the five is refused and revoked', async () => {
  const fake = fakeGoogle({ grant: (s) => `${s} https://www.googleapis.com/auth/drive` });
  const g = newStore(fake);
  await assert.rejects(g.signIn(), (e) => e instanceof StoreError && e.code === 'scope_refused' && /auth\/drive/.test(e.message));
  assert.deepEqual(fake.log.revoked, ['token-1']);
  assert.equal(fake.log.fetches.length, 0, 'the refused token was never used');
  assert.equal(g.user, null);
});

test('Drive declined at the one consent fails sign-in with a clear message and touches no file', async () => {
  const fake = fakeGoogle({ grant: (s) => s.split(' ').filter((x) => x !== FILE).join(' ') });
  const g = newStore(fake);
  await assert.rejects(g.signIn(), (e) => e.code === 'scope_missing' && /files this app makes \(drive\.file\)/.test(e.message));
  assert.equal(g.driveGranted, false);
  assert.equal(g.user, null);
  assert.equal(fake.log.fetches.length, 0);
});

test('the token goes only to the two API hosts, over https, and is held in memory only', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive();
  const made = await createUserKey(PASS, g.keyOwner);
  await g.saveKey(made.wrapped);
  g.useKey(made.key);
  await g.saveResponse(syntheticUsers(questions, 1, 5)[0].response);
  await g.listResponses();
  assert.deepEqual([...API_HOSTS], ['www.googleapis.com', 'sheets.googleapis.com']);
  for (const f of fake.log.fetches) {
    const u = new URL(f.url);
    assert.equal(u.protocol, 'https:');
    assert.ok(API_HOSTS.includes(u.hostname), f.url);
    assert.match(f.auth, /^Bearer token-\d+$/);
  }
  // No property of the store holds the token.
  const seen = JSON.stringify(g, (k, v) => (typeof v === 'object' && v && !Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && !(v instanceof GoogleStore) ? undefined : v));
  assert.ok(!/token-\d/.test(seen), seen);
  for (const v of Object.values(g)) assert.ok(!/token-\d/.test(String(v)));
  // And the site's modules use no browser storage for it (static.test.mjs checks site/js; G17 keeps it in a closure).
  const dir = fileURLToPath(new URL('../site/vendor/g17/v0.11.0/', import.meta.url));
  // Since v0.7.0 token.mjs can keep { email, scopes, expires } in local storage, but only with the opt-in remember
  // option, which the health check does not pass (not asked for). Since v0.9.0 it can keep the sealed sign-in in this
  // tab's session storage (persist 'tab'), and since v0.10.0 in this browser's local storage (persist 'device'), with
  // its key pair in IndexedDB (tabseal.mjs). The store passes persist 'device' only with persist on (the live Google
  // visit, config.staySignedIn: see the "Stay signed in" tests). Those are the only storage uses in G17 (the two
  // comment lines name them).
  const storage = /localStorage|sessionStorage|indexedDB|document\.cookie/;
  const uses = {
    'token.mjs': ['  const store = () => (remember ? env.storage ?? globalThis.localStorage : null);',
      "  // in this browser and kept in its IndexedDB (private key non-extractable), in this tab's sessionStorage; gone when the",
      "  // sealed entry under its own name (so neither can be moved to the other), in this browser's localStorage, so it",
      "  const tabStore = () => (persist === 'device' ? env.deviceStorage ?? globalThis.localStorage",
      '    : persist ? env.tabStorage ?? globalThis.sessionStorage : null);'],
    'tabseal.mjs': ['export function indexedDbKeys({ idb = globalThis.indexedDB } = {}) {'],
  };
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.mjs'))) {
    const lines = readFileSync(join(dir, f), 'utf8').split('\n').filter((line) => storage.test(line));
    assert.deepEqual(lines, uses[f] ?? [], f);
  }
  const site = readFileSync(fileURLToPath(new URL('../site/api/latest/store.mjs', import.meta.url)), 'utf8');
  const calls = site.split('\n').filter((line) => line.includes('createSession('));
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], /remember/, 'the health check never turns on remember');
  assert.match(calls[0], /\.\.\.\(this\.persist \? \{ account: 'verified', persist: 'device' \} : \{\}\)/, 'persist only when this store may');
  // This store was made without persist: nothing was kept in this browser.
  assert.equal(g.persist, false);
});

test('the site refuses a port or user info on an API host, and so does G17 itself since v0.2.0', async () => {
  const fake = fakeGoogle();
  // G17 v0.2.0 refuses a port or user info itself, before any request is made.
  const { createSession } = await import('../site/vendor/g17/v0.11.0/index.mjs');
  const s = createSession({ clientId: config.clientId, env: fake.env });
  await s.signIn();
  for (const bad of ['https://www.googleapis.com:8443/oauth2/v3/userinfo', 'https://user@sheets.googleapis.com/x', 'https://user:pw@www.googleapis.com/x']) {
    await assert.rejects(s.fetch(bad), (e) => e.status === 0 && /^refused: the token is never sent to /.test(e.message), bad);
  }
  assert.equal(fake.log.fetches.length, 0);
  // The site checks every address GoogleStore and G17's modules send the token to (assertApiUrl, wired as the
  // session's fetch for createAppData and createSheets).
  const { assertApiUrl } = await import('../site/api/latest/store.mjs');
  for (const bad of ['https://www.googleapis.com:8443/x', 'https://user@sheets.googleapis.com/x', 'https://oauth2.googleapis.com/token', 'https://accounts.google.com/gsi/x', 'http://www.googleapis.com/x']) {
    assert.throws(() => assertApiUrl(bad), (e) => e.code === 'host_refused', bad);
  }
  const store = readFileSync(fileURLToPath(new URL('../site/api/latest/store.mjs', import.meta.url)), 'utf8');
  assert.match(store, /fetch: \(url, init\) => \{ assertApiUrl\(url\); return s\.fetch\(url, init\); \}/);
});

test('sheet write and read round trip: confidential columns are ciphertext in the sheet, the key is saved wrapped only to appDataFolder', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive();
  assert.equal(await g.loadKey(), null);
  const made = await createUserKey(PASS, g.keyOwner);
  await g.saveKey(made.wrapped);
  g.useKey(made.key);
  await assert.rejects(g.saveKey({ raw: 'clear key' }), (e) => e.code === 'key_not_wrapped');
  const users = syntheticUsers(questions, 3, 2026);
  for (const u of users) await g.saveResponse(u.response);

  // The sheet: G17's _row column, then the site's columns; confidential cells are enc2: ciphertext, the rest clear.
  const [rows] = [...fake.sheets.values()];
  const [header, ...body] = rows;
  assert.deepEqual(header.slice(0, 4), ['_row', 'response_id', 'saved_at', 'label']);
  assert.equal(body.length, 3);
  body.forEach((row, i) => {
    for (const q of questions) {
      const cell = row[header.indexOf(q.id)];
      const want = users[i].response.answers[q.id];
      // The envelope is enc2, a 16-character IV and a base64 payload, nothing else: no clear field can hide in it.
      // (A substring check on the base64 was flaky: "30" appears in about 0.7% of random ciphertexts.)
      if (q.confidential) { assert.ok(isEncrypted(cell), q.id); assert.match(cell, /^enc2:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]+={0,2}$/, q.id); assert.ok(!cell.split(':').includes(String(want)), q.id); } else assert.equal(cell, q.type === 'boolean' ? (want ? 'yes' : 'no') : String(want), q.id);
    }
  });

  // App data: exactly the wrapped key and the spreadsheet pointer, both in appDataFolder; the key opens only with the passphrase.
  const app = [...fake.files.values()];
  assert.deepEqual(app.map((f) => f.name).sort(), [CONFIG_FILE, KEY_FILE].sort());
  for (const f of app) assert.deepEqual(f.parents, ['appDataFolder']);
  const stored = JSON.parse(app.find((f) => f.name === KEY_FILE).content);
  assert.ok(stored.wrappedKey && !('raw' in stored) && !('k' in stored));
  assert.equal(stored.kdf.iterations, 600000);
  await assert.rejects(unwrapUserKey(stored, PASS, 'synthetic-sub-0002'), (e) => e.code === 'key_open_failed');

  // Read back, decrypted.
  assert.deepEqual((await g.listResponses()).map((r) => r.answers), users.map((u) => u.response.answers));

  // A second session (same account, new page): restores the key from app data and reads every answer with its type.
  const g2 = newStore(fake);
  await g2.signIn();
  await g2.grantDrive();
  assert.equal(g2.sheetId, g.sheetId, 'the same spreadsheet, found through app data');
  g2.useKey(await unwrapUserKey(await g2.loadKey(), PASS, g2.keyOwner));
  assert.deepEqual((await g2.listResponses()).map((r) => r.answers), users.map((u) => u.response.answers));

  // A confidential cell moved to another row fails to decrypt (bound to sheet, response and question).
  const col = header.indexOf('mood');
  body[1][col] = body[0][col];
  await assert.rejects(g2.listResponses(), (e) => e.code === 'cell_open_failed');
});

test('Cancel at Google (access_denied, G17 v0.2.0 "Sign-in was cancelled") is sign_in_cancelled, not an expired session', async () => {
  const fake = fakeGoogle();
  let deny = true;
  const gis = fake.env.gis;
  const env = { ...fake.env, gis: { ...gis, initTokenClient: (cfg) => (deny ? { requestAccessToken: () => cfg.callback({ error: 'access_denied' }) } : gis.initTokenClient(cfg)) } };
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env });
  const cancelled = (e) => e instanceof StoreError && e.code === 'sign_in_cancelled' && e.status === 401 && /^Sign-in was cancelled/.test(e.message);
  await assert.rejects(g.signIn(), cancelled);
  assert.equal(g.driveGranted, false);
  assert.deepEqual(fake.log.fetches, []);
  deny = false;
  await g.signIn();
  assert.equal(g.driveGranted, true);
});

test('without the GIS script, sign-in fails with a plain message; with no client ID, "not configured"', async () => {
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: { fetch: fakeGoogle().env.fetch } });
  delete globalThis.google;
  await assert.rejects(g.signIn(), (e) => e.code === 'gis_missing');
  const none = new GoogleStore({ clientId: '' }, { questions });
  await assert.rejects(none.signIn(), (e) => e.code === 'not_configured');
});

test('the client ID is the public one, and no client secret appears anywhere in the repository', () => {
  assert.equal(config.clientId, '374618197906-2s8j54sf9ggcdmodhl1mdlvk0o3a6b8r.apps.googleusercontent.com');
  assert.match(config.clientId, /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  const root = fileURLToPath(new URL('../', import.meta.url));
  const skip = new Set(['.git', 'node_modules', '_site']);
  const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (skip.has(e.name)) continue; const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
  const secret = new RegExp(['GOCSPX', '-'].join(''));
  for (const f of walk(root)) if (/\.(html|mjs|js|json|md|txt|css|sh|yml|yaml)$/.test(f)) assert.ok(!secret.test(readFileSync(f, 'utf8')), f);
});

test('opening empty history never writes, and ending a visit leaves other project grants alone', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive({ create: false });
  assert.equal(g.hasSheet, false);
  assert.equal(await g.loadKey(), null);
  assert.deepEqual(await g.listResponses(), []);
  assert.ok(fake.log.fetches.every(f => f.method === 'GET'));
  g.endSession();
  assert.equal(g.driveGranted, false);
  assert.equal(g.user, null);
  assert.deepEqual(fake.log.revoked, []);
  await assert.rejects(g.shareSnapshot({}), { code: 'not_signed_in' });
  await assert.rejects(g.revokeShare({}), { code: 'not_signed_in' });
});

test('the check and visit can restore each other’s rows through one key and one sheet', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive({ create: false });
  await g.ensureSpreadsheet();
  const firstKey = await createUserKey(PASS, g.keyOwner);
  await g.saveKey(firstKey.wrapped);
  g.useKey(firstKey.key);
  const [visit, check] = syntheticUsers(questions, 2, 2026).map(u => u.response);
  await g.saveResponse(visit, { encryptAll: true });
  g.endSession();

  const k = newStore(fake);
  await k.signIn();
  await k.grantDrive();
  k.useKey(await unwrapUserKey(await k.loadKey(), PASS, k.keyOwner));
  assert.deepEqual((await k.listResponses())[0].answers, visit.answers);
  await k.saveResponse(check);
  assert.equal(fake.sheets.size, 1);
  const [header, all, flags] = fake.sheets.get(k.sheetId);
  for (const q of questions) {
    assert.ok(isEncrypted(all[header.indexOf(q.id)]));
    assert.equal(isEncrypted(flags[header.indexOf(q.id)]), q.confidential);
  }
  const reader = newStore(fake);
  await reader.signIn();
  await reader.grantDrive({ create: false });
  assert.equal((await reader.listResponses())[0].locked.length, questions.length);
  reader.useKey(await unwrapUserKey(await reader.loadKey(), PASS, reader.keyOwner));
  assert.deepEqual((await reader.listResponses()).map(r => r.answers), [visit.answers, check.answers]);
  assert.equal(fake.files.size, 2);
  await assert.rejects(reader.saveKey(firstKey.wrapped), { code: 'invalid_record' });
  assert.ok(!fake.log.fetches.some(f => f.method === 'PATCH'));
});

test('refuse changed or ambiguous sheet references, and check the header again before append', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  await g.signIn();
  await g.grantDrive();
  const [id, file] = [...fake.files][0];
  const original = file.content;
  for (const bad of [null, {}, { version: 1, spreadsheetId: '../bad' }, { version: 1, spreadsheetId: 'swapped' }]) {
    file.content = JSON.stringify(bad);
    await assert.rejects(g.refreshSpreadsheet(), { code: 'invalid_record' });
  }
  file.content = original;
  fake.files.set('duplicate', file);
  await assert.rejects(g.ensureSpreadsheet(), { code: 'invalid_record' });
  fake.files.delete('duplicate');
  fake.sheets.get(g.sheetId)[0].reverse();
  await assert.rejects(g.listResponses(), { code: 'invalid_record' });
  g.useKey((await createUserKey(PASS, g.keyOwner)).key);
  await assert.rejects(g.saveResponse(syntheticUsers(questions, 1)[0].response), { code: 'invalid_record' });
  assert.equal(fake.sheets.get(g.sheetId).length, 1);
  fake.files.delete(id);
  await assert.rejects(g.ensureSpreadsheet(), { code: 'invalid_record' });
  assert.equal(fake.sheets.size, 1);
});

test('the visit data key: written once to app data, imported non-extractable, never replaced, and a wrapped key is deleted only once it exists', async () => {
  const fake = fakeGoogle();
  const g = newStore(fake);
  const invalid = (e) => e.code === 'invalid_record';
  await g.signIn();
  await g.grantDrive({ create: false });
  assert.equal(await g.loadDataKey(), null);
  const { key, record } = await createDataKey();
  await assert.rejects(g.saveDataKey(record), invalid, 'no spreadsheet yet');
  await g.ensureSpreadsheet();
  await assert.rejects(g.retireWrappedKey(), invalid, 'nothing replaces the wrapped key yet');
  await g.saveDataKey(record);
  await assert.rejects(g.saveDataKey((await createDataKey()).record), invalid, 'never replaced');
  const loaded = await g.loadDataKey();
  assert.equal(loaded.extractable, false);
  assert.deepEqual([...loaded.usages].sort(), ['decrypt', 'encrypt']);
  // The original check cannot add a wrapped key beside it.
  await assert.rejects(g.saveKey((await createUserKey(PASS, g.keyOwner)).wrapped), invalid);
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  g.useKey(key);
  await g.saveResponse(response, { encryptAll: true });
  g.useKey(loaded);
  assert.deepEqual((await g.listResponses()).map((r) => r.answers), [response.answers]);
  const app = [...fake.files.values()];
  assert.deepEqual(app.map((f) => f.name).sort(), [CONFIG_FILE, DATA_KEY_FILE].sort());
  for (const f of app) assert.deepEqual(f.parents, ['appDataFolder']);
  // The key is in app data only: not in the sheet, and nothing was deleted.
  assert.ok(!JSON.stringify([...fake.sheets.values()]).includes(record.raw));
  assert.ok(!fake.log.fetches.some((f) => f.method === 'DELETE'));
  assert.equal((await g.inspectStorage()).keyFile, DATA_KEY_FILE);
});

test('sign-in returns the name, email and a Google-hosted photo from userinfo, with no extra scope; other photo addresses are dropped', async () => {
  const photo = 'https://lh3.googleusercontent.com/a/synthetic-photo=s96-c';
  const fake = fakeGoogle();
  const env = { gis: fake.env.gis, fetch: async (url, init) => {
    const res = await fake.env.fetch(url, init);
    if (!url.endsWith('/oauth2/v3/userinfo') || !res.ok) return res;
    return Response.json({ ...(await res.json()), picture: photo });
  } };
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env });
  assert.deepEqual(await g.signIn(), { email: 'synthetic-sub-0001@example.invalid', name: 'Test Person 01', picture: photo });
  assert.deepEqual(fake.log.tokenRequests.map(r => r.scope), [SIGN_IN_SCOPES.join(' ')]);
  assert.equal(PHOTO_HOST, 'lh3.googleusercontent.com');
  for (const bad of ['http://lh3.googleusercontent.com/a/x', 'https://evil.example/a.png', 'https://lh3.googleusercontent.com:8443/a',
    'https://user@lh3.googleusercontent.com/a', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 42, null, undefined]) {
    assert.equal(profilePhoto(bad), '', String(bad));
  }
  // Nothing about the person is put in storage: static.test.mjs keeps browser storage to device.mjs, meter.mjs and the layout preferences in visit-layout.mjs.
});

// cl-1.google.dev's review S2: once Google has granted a token, any failure in sign-in revokes it, not only forgets it.
test('sign-in revokes the token when userinfo fails after Google granted it', async () => {
  const fake = fakeGoogle();
  const env = { gis: fake.env.gis, fetch: async (url, init) => url.endsWith('/oauth2/v3/userinfo')
    ? new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } }) : fake.env.fetch(url, init) };
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env });
  await assert.rejects(g.signIn(), (e) => e.status === 500);
  assert.deepEqual(fake.log.revoked, ['token-1']);
  assert.equal(g.user, null);
  await assert.rejects(g.grantDrive(), (e) => e.code === 'not_signed_in');
});

test('the visit store revokes the token when the account cannot be confirmed after the token arrived', async () => {
  const fake = fakeGoogle();
  const env = { gis: fake.env.gis, fetch: async (url, init) => {
    const res = await fake.env.fetch(url, init);
    if (!url.endsWith('/oauth2/v3/userinfo') || !res.ok) return res;
    const { email, ...rest } = await res.json();
    return Response.json(rest);
  } };
  const visit = createDriveStore({ clientId: config.clientId, questions, env });
  await assert.rejects(visit.signIn(), (e) => e.code === 'sign_in');
  assert.deepEqual(fake.log.revoked, ['token-1']);
  await assert.rejects(visit.grantDrive(), (e) => e.code === 'sign_in');
  // A cancel at Google brings no token, so there is nothing to revoke.
  const cancel = fakeGoogle();
  cancel.env.gis.initTokenClient = (cfg) => ({ requestAccessToken: () => cfg.error_callback({ type: 'popup_failed_to_open' }) });
  await assert.rejects(createDriveStore({ clientId: config.clientId, questions, env: cancel.env }).signIn(), (e) => e.code === 'popup_blocked');
  assert.deepEqual(cancel.log.revoked, []);
});

// Safari opens Google's window only from the tap itself (v0.1.67): GoogleStore.signIn() (and grantDrive(), after an
// automatic sign-in, no token held) call GIS requestAccessToken before their first await, so a click handler that
// calls them first keeps the tap. The visit and /check/ both rely on it.
test('Safari: signIn() calls requestAccessToken synchronously; a blocked and a closed window get their own codes', async () => {
  const fake = fakeGoogle();
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  const pending = g.signIn();
  assert.equal(fake.log.tokenRequests.length, 1, 'asked before signIn() returned its promise');
  await pending;
  const grant = new GoogleStore({ clientId: config.clientId }, { questions, env: { ...fake.env, gis: { ...fake.env.gis,
    initTokenClient: (cfg) => ({ requestAccessToken: () => cfg.error_callback({ type: 'popup_failed_to_open' }) }) } } });
  await assert.rejects(grant.signIn(), (e) => e.code === 'popup_blocked' && e instanceof StoreError);
  const closed = new GoogleStore({ clientId: config.clientId }, { questions, env: { ...fake.env, gis: { ...fake.env.gis,
    initTokenClient: (cfg) => ({ requestAccessToken: () => cfg.error_callback({ type: 'popup_closed' }) }) } } });
  await assert.rejects(closed.signIn(), (e) => e.code === 'sign_in_cancelled');
});

// Another health site reusing drive-store.mjs unchanged, with the same Google client (cl-1.health.conductor's request,
// 13 Dec 2026: one Google sign-in across the health sites, each site its own data). Its files carry its own prefix,
// its spreadsheets their own titles, its checks their own number of questions; the health check's defaults hold.
test('a second site on the same account: its own app data names, spreadsheet title and question count', async () => {
  const fake = fakeGoogle();
  const env = fake.env;
  const health = createDriveStore({ clientId: config.clientId, questions, env });
  await health.signIn(); await health.grantDrive();
  const [{ response: hc }] = syntheticUsers(questions, 1, 2026);
  await health.save(hc);

  const ten = questions.slice(0, 10);
  const site = { ...config, storePrefix: 'knee-score', spreadsheetTitle: 'Knee score responses', painTitle: 'Knee score pains' };
  const pains = { calls: 0, savePains: async () => { pains.calls++; return { created: 0 }; }, listPains: async () => ({}) };
  const knee = createDriveStore({ clientId: config.clientId, questions: ten, env, questionCount: 10, config: site, painStore: pains });
  await knee.signIn();
  assert.equal((await knee.grantDrive()).exists, false, 'the health check\'s data is not the knee site\'s');
  const [{ response: kr }] = syntheticUsers(ten, 1, 2027);
  await knee.save(kr);
  assert.deepEqual(await knee.history(), [kr]);
  await knee.savePains({ checkId: kr.id, savedAt: kr.savedAt, pains: [], areaIds: [] });
  assert.equal(pains.calls, 1, 'the pain store passed in is the one used');
  assert.deepEqual(await health.history(), [hc], 'and the health check still sees only its own');

  const names = [...fake.files.values()].map(f => f.name).sort();
  assert.deepEqual(names, [CONFIG_FILE, DATA_KEY_FILE, 'knee-score-config.json', 'knee-score-data-key.json'].sort());
  assert.deepEqual([...fake.titles.values()], ['Health check responses', 'Knee score responses']);
  assert.deepEqual(storeFiles(), { key: KEY_FILE, dataKey: DATA_KEY_FILE, config: CONFIG_FILE, painConfig: 'health-check-pains-config.json', questions: 'health-check.questions.json',
    personKeys: 'health-check.person-keys.json', devices: 'health-check.devices.json', grants: 'health-check.grants.json' });
});

test('the reuse options refuse what would mix sites or loosen checks by mistake', () => {
  for (const bad of ['', 'Knee', 'knee_score', '-knee', 'knee--score', 'a'.repeat(41), '../x']) assert.throws(() => storeFiles(bad), (e) => e.code === 'configuration', bad);
  assert.throws(() => new GoogleStore({ clientId: config.clientId, responseLabel: /synthetic/g }, { questions }), (e) => e.code === 'configuration');
  const ten = questions.slice(0, 10);
  assert.throws(() => createDriveStore({ clientId: config.clientId, questions: ten }), (e) => e.code === 'invalid_record', 'default count is 18');
  assert.throws(() => createDriveStore({ clientId: config.clientId, questions: [...ten, ten[0]], questionCount: null }), (e) => e.code === 'invalid_record', 'duplicate ids');
  assert.throws(() => createDriveStore({ clientId: config.clientId, questions: ten, questionCount: 10, labelRule: /test/y }), (e) => e.code === 'configuration');
  assert.throws(() => createDriveStore({ clientId: config.clientId, questions: ten, questionCount: 10, painStore: {} }), (e) => e.code === 'configuration');
  assert.ok(createDriveStore({ clientId: config.clientId, questions: ten, questionCount: null }));
});

test('the site origin is one setting: Google mode and the doctor link both follow config.origin', async () => {
  const { liveOrigin } = await import('../site/js/visit-config.mjs');
  const { doctorUrl } = await import('../site/api/latest/doctor-link.mjs');
  assert.equal(config.origin, 'https://health-check.template.sovereignweb.site');
  assert.equal(liveOrigin, config.origin);
  assert.equal(doctorUrl(), `${config.origin}/doctor/`);
});

test('config.origin is checked once: https and a host name only', async () => {
  const { siteOrigin } = await import('../site/api/latest/site-origin.mjs');
  assert.equal(siteOrigin(config), 'https://health-check.template.sovereignweb.site');
  for (const bad of ['https://health.sovereignweb.site/', 'http://health.sovereignweb.site', 'https://health.sovereignweb.site:8443', 'https://health.sovereignweb.site/x', 'https://localhost', '', undefined])
    assert.throws(() => siteOrigin({ origin: bad }), String(bad));
});

test('store prefixes never share a file name, and the prefixes that would are refused (review M1)', () => {
  for (const bad of ['health-check-data', 'health-check-pains', 'data', 'pains', 'knee-data']) assert.throws(() => storeFiles(bad), (e) => e.code === 'configuration', bad);
  const ok = ['health-check', 'health', 'knee-score', 'health-check-data2', 'data-health', 'pains-x', 'a', 'a-b', 'key', 'config', 'health-check-key', 'health-check-config', 'mykneescore', 'supplements', 'metrics'];
  const owner = new Map();
  for (const p of ok) for (const name of Object.values(storeFiles(p))) {
    assert.ok(!owner.has(name), `${name}: ${owner.get(name)} and ${p}`);
    owner.set(name, p);
  }
});

test('a live site may lift the synthetic-only rule (labelRule and responseLabel null); the template keeps it', async () => {
  assert.throws(() => new GoogleStore({ clientId: config.clientId, responseLabel: 'synthetic' }, { questions }), (e) => e.code === 'configuration');
  assert.equal(new GoogleStore({ clientId: config.clientId }, { questions }).responseLabel.test('My own check'), false);
  assert.equal(new GoogleStore({ clientId: config.clientId, responseLabel: null }, { questions }).responseLabel, null);
  const fake = fakeGoogle();
  const live = createDriveStore({ clientId: config.clientId, questions, env: fake.env, labelRule: null, config: { ...config, responseLabel: null, storePrefix: 'health' } });
  await live.signIn(); await live.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const mine = { ...response, label: 'Morning check' };
  await live.save(mine);
  assert.deepEqual(await live.history(), [mine]);
  const template = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, storePrefix: 'health-check-copy' } });
  await template.signIn(); await template.grantDrive();
  await assert.rejects(template.save(mine), (e) => e.code === 'invalid_response');
});

test('the client ID is checked against the site\'s Google Cloud project (config.clientProject)', async () => {
  const other = '123456789012-abcdef.apps.googleusercontent.com';
  await assert.rejects(createDriveStore({ clientId: other, questions, env: fakeGoogle().env }).signIn(), (e) => e.code === 'configuration');
  const fake = fakeGoogle();
  const site = createDriveStore({ clientId: other, questions, env: fake.env, config: { ...config, clientProject: '123456789012' } });
  assert.ok((await site.signIn()).email);
  assert.throws(() => createDriveStore({ clientId: other, questions, config: { ...config, clientProject: '12-3' } }), (e) => e.code === 'configuration');
});

test('a site without sharing (config.sharing false) refuses to share; the template shares as before', async () => {
  const fake = fakeGoogle();
  const site = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, sharing: false, storePrefix: 'health' } });
  await site.signIn(); await site.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await site.save(response);
  await assert.rejects(site.shareSnapshot({ recipient: 'synthetic-reader@example.invalid', text: 'Fictional report' }), (e) => e.code === 'disabled');
  await assert.rejects(site.revokeShare({ fileId: 'f', permissionId: 'p' }), (e) => e.code === 'disabled');
  const g = new GoogleStore({ clientId: config.clientId, sharing: false }, { questions, env: fake.env });
  await g.signIn(); await g.grantDrive({ create: false });
  await assert.rejects(g.shareSnapshot({ recipient: 'x@example.invalid', text: 't' }), (e) => e.code === 'disabled');
  // The module graph: store.mjs and drive-store.mjs no longer import report-file.mjs statically.
  for (const f of ['store.mjs', 'drive-store.mjs']) assert.doesNotMatch(readFileSync(new URL(`../site/api/latest/${f}`, import.meta.url), 'utf8'), /^import[^;]*report-file/m, f);
});

test('config.productName names the product in UI strings; the health check is the default', () => {
  assert.equal(config.productName, 'Health check');
  for (const f of ['js/meter.mjs', 'api/latest/sheet-format.mjs', 'js/visit-model.mjs', 'js/visit.mjs']) {
    const src = readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8');
    assert.match(src, /(?:const PRODUCT = getConfig\(\)|config\?\.productName \|\| getConfig\(\))\.productName \|\| 'Health check';/, f);
    assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ''), /'[^']*\bHealth check\b(?! pains)[^']*'(?<!'Health check')/, `${f}: no product name left in a string`);
  }
});

test('the visit: the template labels saves "Synthetic test visit" and keeps the label rule; a live site sets visitLabel and labelRule', async () => {
  const vc = await import('../site/js/visit-config.mjs');
  assert.equal(vc.visitLabel, 'Synthetic test visit');
  assert.deepEqual(vc.liveStoreOptions, {});
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  // Every live store (Sign in, the sign-in kept in this tab, automatic sign-in) is made by liveDrive(), with the site options.
  assert.equal(src.match(/createDriveStore\(\{ questions, clientId, \.\.\.liveStoreOptions, staySignedIn: true \}\)/g)?.length, 1);
  assert.equal(src.match(/createDriveStore\(/g)?.length, 2, 'liveDrive() and the rehearsal');
  assert.equal(src.match(/drive = liveDrive\(\);/g)?.length, 2, 'Sign in and the load path use it');
  // API v0.7: the silent sign-in reuses the load path's store once its aborted resume() has settled, else a new one.
  assert.equal(src.match(/drive = reuse \? kept : liveDrive\(\);/g)?.length, 1, 'the silent sign-in after resume');
  assert.equal(src.match(/label: live \? visitLabel : SYNTHETIC_LABEL/g)?.length, 3, 'the rehearsal always saves the synthetic label');
  assert.doesNotMatch(src, /label: 'Synthetic test visit'/);
  for (const bad of [undefined, null, '', '   ', 'x'.repeat(121), 42]) assert.equal(vc.pickVisitLabel(bad), 'Synthetic test visit', String(bad));
  assert.equal(vc.pickVisitLabel('Check-up'), 'Check-up');
  assert.equal(vc.pickVisitLabel('x'.repeat(120)), 'x'.repeat(120));
});

test('the Google entry copy follows the site options; the template keeps its sharing and fictional-answers lines', async () => {
  const vc = await import('../site/js/visit-config.mjs');
  assert.equal(vc.realData, false);
  assert.equal(vc.shareOn, true);
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.match(src, /shareOn && journey\('Share a report'/);
  assert.match(src, /\(realData \? '' : ' Use fictional answers only\.'\)/);
  assert.match(src, /shareOn && alt\('Share latest check'/);
});

// Stay signed in, in this browser, for the token's hour (Dinis, 13 Dec 2026: sign in once; 14 Dec 2026: "Keep it in
// local storage, I think"; G17 v0.10.0 persist 'device', config.staySignedIn). `items` stands in for this browser's
// local storage (env.deviceStorage) and `pairs` for G17's key store (env.tabKeys, IndexedDB in a browser); a new
// GoogleStore on the same two is a reload, a new tab or a browser restart.
const DEVICE_KEY = `g17.device.v1.${config.clientId}`;
function tabEnv(fake) {
  const items = new Map(), pairs = new Map();
  const deviceStorage = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) };
  const tabKeys = { get: async (name) => pairs.get(name), put: async (name, pair) => { pairs.set(name, pair); } };
  return { items, pairs, env: { ...fake.env, deviceStorage, tabKeys } };
}
const LONG = 'synthetic-access-token-';
const staying = (fake, tab, extra = {}) => new GoogleStore({ clientId: config.clientId, staySignedIn: true, ...extra }, { questions, env: tab.env, persist: true });

test('Stay signed in: after sign-in, a reload or a browser restart resumes with no token request and no pop-up, Drive included', async () => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  const first = staying(fake, tab);
  assert.equal(first.persist, true);
  const me = await first.signIn();
  await first.grantDrive();
  const made = await createDataKey();
  await first.saveDataKey(made.record);
  assert.equal(fake.log.tokenRequests.length, 1);
  // Kept sealed, in this browser's local storage under G17's device name: the token and the email are not in it in
  // clear, and the key pair cannot be read out.
  const [[name, sealed]] = [...tab.items];
  assert.equal(name, DEVICE_KEY);
  assert.deepEqual([...tab.pairs.keys()], [DEVICE_KEY], 'the key pair is named for the device entry');
  assert.match(sealed, /^s1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!/access-token|example\.invalid|synthetic/.test(sealed), sealed);
  assert.equal([...tab.pairs.values()][0].privateKey.extractable, false);

  const reload = staying(fake, tab);
  const seen = fake.log.fetches.length;
  const back = await reload.resume();
  assert.deepEqual(back, me, 'the same person as after sign-in');
  assert.equal(fake.log.tokenRequests.length, 1, 'no token request, so no pop-up');
  assert.deepEqual(fake.log.fetches.slice(seen).map((f) => new URL(f.url).host + new URL(f.url).pathname),
    ['openidconnect.googleapis.com/v1/userinfo', 'www.googleapis.com/oauth2/v3/userinfo'], 'G17 checks the account, then the same userinfo as sign-in');
  assert.equal(reload.keyOwner, 'synthetic-sub-0001');
  assert.equal(reload.driveGranted, true);
  await reload.grantDrive({ create: false });
  assert.equal(fake.log.tokenRequests.length, 1, 'Drive came with the kept token: no second consent');
  assert.ok(await reload.loadDataKey(), 'the data opens after the reload');
  assert.deepEqual(fake.log.revoked, []);
});

test('Stay signed in: End session and sign-out remove what this browser kept; End session revokes nothing', async () => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  const first = staying(fake, tab);
  await first.signIn();
  assert.deepEqual([...tab.items.keys()], [DEVICE_KEY]);
  first.endSession();
  assert.equal(tab.items.has(DEVICE_KEY), false, 'End session removes the g17.device.v1 entry');
  assert.equal(tab.items.size, 0);
  assert.deepEqual(fake.log.revoked, [], 'and leaves this person\'s grant at Google alone');
  assert.equal(await staying(fake, tab).resume(), null, 'a reload asks for a tap again');

  const second = staying(fake, tab);
  await second.signIn();
  assert.equal(tab.items.size, 1);
  await second.signOut();
  assert.equal(tab.items.has(DEVICE_KEY), false, 'sign-out (G17 signOut) removes it');
  assert.deepEqual(fake.log.revoked, [LONG + '2'], 'sign-out still revokes, once');
  const after = staying(fake, tab);
  assert.equal(await after.resume(), null);
  assert.equal(after.user, null);
  assert.equal(fake.log.tokenRequests.length, 2);
});

// End session before any G17 session is open in this page (a new tab or a restarted browser, before resume() ran, or
// after one was ended): the entry another page kept in this browser is still removed, and nothing is revoked.
test('Stay signed in: End session with no G17 session open still removes the g17.device.v1 entry, revoking nothing', async () => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  await staying(fake, tab).signIn();
  assert.ok(tab.items.has(DEVICE_KEY));
  const other = staying(fake, tab); // another tab, or the page after a browser restart
  other.endSession();
  assert.equal(tab.items.has(DEVICE_KEY), false, 'removed from the injected device storage');
  assert.deepEqual(fake.log.revoked, []);
  assert.equal(await staying(fake, tab).resume(), null, 'nothing to take back');
  // Twice, or on a store that never kept anything: harmless.
  assert.doesNotThrow(() => other.endSession());
  const off = new GoogleStore({ clientId: config.clientId }, { questions, env: tab.env });
  assert.doesNotThrow(() => off.endSession());
  assert.equal(tab.items.size, 0);
});

test('Stay signed in: the drive store resumes in the exclusive wrapper; End session clears it; a failure is quiet', async () => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  const live = () => createDriveStore({ clientId: config.clientId, questions, env: tab.env, staySignedIn: true });
  const first = live();
  const me = await first.signIn();
  assert.equal(first.driveGranted, true);
  const reload = live();
  assert.deepEqual(await reload.resume(), me);
  assert.equal(reload.driveGranted, true);
  assert.equal(fake.log.tokenRequests.length, 1);
  await reload.history();
  await reload.signOut();
  assert.equal(tab.items.has(DEVICE_KEY), false, 'End session removes the kept sign-in');
  assert.equal(await live().resume(), null, 'nothing to resume: null, no error');
  // A kept entry that will not open (another browser's, or changed) is removed, quietly.
  tab.items.set(DEVICE_KEY, 's1.' + 'A'.repeat(87) + '.' + 'A'.repeat(16) + '.' + 'A'.repeat(22));
  const broken = live();
  assert.equal(await broken.resume(), null);
  assert.equal(tab.items.size, 0);
  assert.equal(broken.driveGranted, false);
  await assert.rejects(broken.history(), (e) => e.code === 'sign_in' || e.code === 'consent');
});

test('Stay signed in: off with config.staySignedIn false, without persist (check page, rehearsal, example), and the template default is on', async () => {
  assert.equal(config.staySignedIn, true, 'the template keeps the sign-in in this browser (Dinis, 13 and 14 Dec 2026)');
  for (const [label, make] of [
    ['config.staySignedIn false', (fake, tab) => staying(fake, tab, { staySignedIn: false })],
    ['config.staySignedIn left out', (fake, tab) => new GoogleStore({ clientId: config.clientId }, { questions, env: tab.env, persist: true })],
    ['no persist (the check page)', (fake, tab) => new GoogleStore({ ...config }, { questions, env: tab.env })],
  ]) {
    const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
    const g = make(fake, tab);
    assert.equal(g.persist, false, label);
    await g.signIn();
    assert.equal(tab.items.size, 0, label + ': nothing kept in this browser');
    assert.equal(tab.pairs.size, 0, label + ': no key pair made');
    assert.ok(!fake.log.fetches.some((f) => f.url.includes('openidconnect')), label + ': no extra account check');
    assert.equal(await make(fake, tab).resume(), null, label);
  }
  // The drive store keeps it only when the live visit asks (staySignedIn: true); the rehearsal and example do not.
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  await createDriveStore({ clientId: config.clientId, questions, env: tab.env }).signIn();
  assert.equal(tab.items.size, 0);
});

test('Stay signed in: an expired entry, or another account behind the kept token, leaves nobody signed in', async () => {
  let now = Date.now();
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  tab.env.now = () => now;
  await staying(fake, tab).signIn();
  now += 59 * 60 * 1000; // under a minute left: G17 will not take it back
  const late = staying(fake, tab);
  assert.equal(await late.resume(), null);
  assert.equal(tab.items.size, 0, 'removed');
  assert.equal(late.user, null);

  now = Date.now();
  await staying(fake, tab).signIn();
  fake.log.userinfoSub = 'synthetic-sub-0002'; // the profile answer names someone else than the account G17 checked
  const other = staying(fake, tab);
  assert.equal(await other.resume(), null);
  assert.equal(other.user, null);
  assert.equal(tab.items.size, 0);
  assert.deepEqual(fake.log.revoked, [LONG + '2'], 'that token is revoked');
});

// API v0.7, G17 v0.11.0: resume({ signal }). The page's time limit (resume-within.mjs) aborts a resume that has not
// answered. heldCheck(tab) holds G17's account check (openidconnect userinfo) until release(response).
function heldCheck(tab) {
  let release, asked = 0;
  const waiting = new Promise((resolve) => { release = resolve; });
  const fetch = async (url, init) => {
    if (new URL(url).hostname === 'openidconnect.googleapis.com') { asked++; const answer = await waiting; if (answer) return answer; }
    return tab.env.fetch(url, init);
  };
  return { env: { ...tab.env, fetch }, release: (response) => release(response), asked: () => asked };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
// Until G17 is waiting on its account check (opening the sealed entry runs in WebCrypto, off the event loop).
const checking = async (held) => { for (let i = 0; i < 2000 && !held.asked(); i++) await new Promise((resolve) => setTimeout(resolve, 1)); assert.equal(held.asked(), 1, 'G17 is checking the account'); };

test('v0.7 resume({ signal }): the drive store passes the signal to the store, and an aborted resume resolves null at once and frees the store', async (t) => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  const seen = [];
  const original = GoogleStore.prototype.resume;
  t.mock.method(GoogleStore.prototype, 'resume', function (opts) { seen.push(opts); return original.call(this, opts); });
  const live = (env = tab.env) => createDriveStore({ clientId: config.clientId, questions, env, staySignedIn: true });
  const me = await live().signIn();
  const kept = tab.items.get(DEVICE_KEY);
  const held = heldCheck(tab);
  const drive = live(held.env);
  const controller = new AbortController();
  const resuming = drive.resume({ signal: controller.signal });
  await checking(held);
  assert.equal(seen.at(-1).signal, controller.signal, 'the drive store passes the same signal on');
  controller.abort();
  assert.equal(await resuming, null, 'aborted: null, while Google has still not answered');
  assert.equal(tab.items.get(DEVICE_KEY), kept, 'an abort removes nothing');
  assert.deepEqual(fake.log.revoked, []);
  // The store is free again (not busy): the same store can resume once more.
  held.release(null);
  assert.deepEqual(await drive.resume(), me, 'the same drive store, reused');
  assert.equal(seen.at(-1), undefined, 'no signal: called as before');
});

test('v0.7 resume({ signal }): a late failure of an aborted resume no longer clears a newer kept sign-in (HC72-1)', async () => {
  const fake = fakeGoogle({ prefix: LONG }), tab = tabEnv(fake);
  const live = (env = tab.env) => createDriveStore({ clientId: config.clientId, questions, env, staySignedIn: true });
  await live().signIn();
  const held = heldCheck(tab);
  const old = live(held.env);
  const controller = new AbortController();
  const resuming = old.resume({ signal: controller.signal });
  await checking(held);
  controller.abort();
  assert.equal(await resuming, null);
  // The person signs in again meanwhile (the page's Sign in button): a newer entry under the same name.
  const me = await live().signIn();
  const newer = tab.items.get(DEVICE_KEY);
  assert.ok(newer);
  // Google at last refuses the old resume's account check: the old resume must remove nothing.
  held.release(new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }));
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(tab.items.get(DEVICE_KEY), newer, 'the newer sign-in is still kept');
  assert.deepEqual(await live().resume(), me, 'and a reload takes it back');
  // And a store-level resume that was aborted before it began asks Google nothing.
  const before = fake.log.fetches.length;
  const aborted = new AbortController();
  aborted.abort();
  assert.equal(await staying(fake, tab).resume({ signal: aborted.signal }), null);
  assert.equal(fake.log.fetches.length, before);
  assert.equal(tab.items.get(DEVICE_KEY), newer);
});
