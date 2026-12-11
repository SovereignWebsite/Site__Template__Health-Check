import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { DemoStore, GoogleStore, SCOPES, SIGN_IN_SCOPES, DRIVE_SCOPES, API_HOSTS, NOT_CONFIGURED, createStore, KEY_FILE, checkGrantedScopes, assertApiUrl, googleFetch, StoreError, GoogleApiError } from '../site/js/store.mjs';
import { createUserKey, unwrapUserKey, isEncrypted } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { toCSV, summarise } from '../site/js/results.mjs';
import { config } from '../site/js/config.js';

const PASS = 'test passphrase (synthetic)';

test('DemoStore: save and list round trip; confidential cells are ciphertext, the rest clear', async () => {
  const store = new DemoStore({ questions });
  await assert.rejects(store.saveResponse({}), /sign in/);
  await store.signIn();
  await assert.rejects(store.saveKey({ wrappedKey: 'x' }), (e) => e.code === 'drive_not_granted');
  await store.grantDrive();
  const made = await createUserKey(PASS, store.keyOwner);
  await store.saveKey(made.wrapped);
  store.useKey(made.key);
  const users = syntheticUsers(questions, 5, 2026);
  for (const u of users) await store.saveResponse(u.response);

  const snap = store.snapshot();
  assert.equal(snap.rows.length, 5);
  assert.deepEqual(snap.header.slice(0, 3), ['response_id', 'saved_at', 'label']);
  snap.rows.forEach((row, i) => {
    for (const q of questions) {
      const cell = row[snap.header.indexOf(q.id)];
      const want = users[i].response.answers[q.id];
      if (q.confidential) {
        assert.ok(isEncrypted(cell), `${q.id} is ciphertext`);
        assert.notEqual(cell, want);
      } else assert.equal(cell, q.type === 'boolean' ? (want ? 'yes' : 'no') : want, `${q.id} is clear`);
    }
  });

  const listed = await store.listResponses();
  assert.deepEqual(listed.map((r) => r.answers), users.map((u) => u.response.answers));
  assert.deepEqual(listed.map((r) => r.locked), users.map(() => []));

  // The app data folder holds the wrapped key only, and it opens with the passphrase.
  assert.deepEqual(Object.keys(snap.appData), [KEY_FILE]);
  const blob = await store.loadKey();
  assert.ok(blob.wrappedKey && !('raw' in blob) && !('k' in blob));
  const key = await unwrapUserKey(blob, PASS, 'demo');

  // Without the key, confidential answers are locked; with the unwrapped key they come back.
  store.useKey(null);
  const locked = await store.listResponses();
  assert.deepEqual(locked[0].locked.sort(), questions.filter((q) => q.confidential).map((q) => q.id).sort());
  store.useKey(key);
  assert.deepEqual((await store.listResponses()).map((r) => r.answers), users.map((u) => u.response.answers));
});

test('DemoStore refuses confidential answers without a key, and refuses a clear key blob', async () => {
  const store = new DemoStore({ questions });
  await store.signIn();
  await store.grantDrive();
  await assert.rejects(store.saveResponse(syntheticUsers(questions, 1, 3)[0].response), /user key/);
  await assert.rejects(store.saveKey({ raw: 'x' }), /wrapped/);
});

test('GoogleStore without a clientId throws "not configured"', async () => {
  const g = new GoogleStore({ clientId: '' }, { questions });
  for (const call of [() => g.signIn(), () => g.saveResponse({}), () => g.listResponses(), () => g.saveKey({ wrappedKey: 'x' }), () => g.loadKey()]) {
    await assert.rejects(call(), (e) => e.message === NOT_CONFIGURED);
  }
  assert.equal(NOT_CONFIGURED, "not configured: needs the site's own OAuth client");
});

test('GoogleStore declares exactly the five scopes', () => {
  const five = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.appdata', 'https://www.googleapis.com/auth/drive.file'];
  assert.deepEqual([...SCOPES], five);
  assert.deepEqual([...GoogleStore.SCOPES], five);
  assert.deepEqual(new GoogleStore({}).scopes, five);
});

test('config is demo mode with no client id, and createStore gives the demo twin', () => {
  assert.equal(config.mode, 'demo');
  assert.equal(config.clientId, '');
  assert.ok(createStore(config, questions) instanceof DemoStore);
  assert.ok(createStore({ mode: 'google', clientId: '' }, questions) instanceof DemoStore);
});

test('results: summary and CSV export', () => {
  const r = syntheticUsers(questions, 1, 9)[0].response;
  const s = summarise(questions, r);
  assert.equal(s.answered, 18);
  for (const o of s.outside) assert.ok(o.value < o.typical.min || o.value > o.typical.max);
  const csv = toCSV(questions, [r, { ...r, label: '=SUM(A1), "quoted"' }]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[2].includes(`"'=SUM(A1), ""quoted"""`));
});

test('H4: in the demo twin, a confidential cell copied to another row fails to decrypt', async () => {
  const store = new DemoStore({ questions });
  await store.signIn();
  await store.grantDrive();
  const made = await createUserKey(PASS, store.keyOwner);
  store.useKey(made.key);
  const [a, b] = syntheticUsers(questions, 2, 11);
  await store.saveResponse(a.response);
  await store.saveResponse(b.response);
  const col = store.sheet.values[0].indexOf('mood');
  store.sheet.values[2][col] = store.sheet.values[1][col]; // row 1's mood cell pasted into row 2
  await assert.rejects(store.listResponses(), (e) => e.code === 'cell_open_failed');
  // and into another confidential column of the same row
  store.sheet.values[2][col] = store.sheet.values[1][store.sheet.values[0].indexOf('stress')];
  await assert.rejects(store.listResponses(), (e) => e.code === 'cell_open_failed');
});

// A stand-in for Google Identity Services and the Google APIs: records every token request and every fetch.
function fakeGoogle({ grant = (scope) => scope, files = {} } = {}) {
  const log = { tokenRequests: [], fetches: [], revoked: [] };
  let n = 0;
  globalThis.google = { accounts: { oauth2: {
    initTokenClient(cfg) {
      return { requestAccessToken() { log.tokenRequests.push({ scope: cfg.scope, include_granted_scopes: cfg.include_granted_scopes }); cfg.callback({ access_token: `token-${++n}`, scope: grant(cfg.scope) }); } };
    },
    revoke(t, done) { log.revoked.push(t); done?.(); },
  } } };
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (url, init = {}) => {
    log.fetches.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization });
    const u = new URL(url);
    if (u.pathname === '/oauth2/v3/userinfo') return json({ sub: 'synthetic-sub-0001', email: 'synthetic.user@example.invalid', name: 'Test Person 01' });
    if (u.pathname === '/drive/v3/files') return json({ files: files[u.searchParams.get('q')] || [] });
    if (u.pathname === '/v4/spreadsheets' && init.method === 'POST') return json({ spreadsheetId: 'synthetic-sheet-1' });
    if (u.pathname.endsWith(':append')) return json({ updates: { updatedRange: 'responses!A2' } });
    if (u.pathname.startsWith('/v4/spreadsheets/')) return json({ values: [] });
    if (u.pathname.startsWith('/upload/')) return json({ id: 'f1' });
    return json({ error: { code: 404, message: 'not found here' } }, 404);
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  const restore = () => { globalThis.fetch = realFetch; delete globalThis.google; };
  return { log, restore };
}

test('H1: sign-in asks for openid email profile only, Drive comes on a later action, include_granted_scopes is false', async () => {
  const { log, restore } = fakeGoogle();
  try {
    const g = new GoogleStore({ clientId: 'test-client.invalid' }, { questions });
    const me = await g.signIn();
    assert.equal(me.email, 'synthetic.user@example.invalid');
    assert.equal(g.keyOwner, 'synthetic-sub-0001');
    assert.deepEqual(log.tokenRequests, [{ scope: 'openid email profile', include_granted_scopes: false }]);
    assert.ok(!log.fetches.some((f) => /drive|sheets/.test(new URL(f.url).pathname + new URL(f.url).hostname)), 'no Drive or Sheets call at sign-in');
    await assert.rejects(g.saveKey({ wrappedKey: 'x' }), (e) => e.code === 'drive_not_granted');
    await g.grantDrive();
    assert.deepEqual(log.tokenRequests[1], { scope: `openid email profile ${DRIVE_SCOPES[0]} ${DRIVE_SCOPES[1]}`, include_granted_scopes: false });
    assert.deepEqual(log.revoked, [], 'R1: the identity token is not revoked when Drive is granted');
    assert.equal(g.sheetId, 'synthetic-sheet-1');
    assert.deepEqual([...SIGN_IN_SCOPES], ['openid', 'email', 'profile']);
  } finally { restore(); }
});

test('H1: a token with a scope beyond the five is refused and revoked', async () => {
  const { log, restore } = fakeGoogle({ grant: (s) => `${s} https://www.googleapis.com/auth/drive` });
  try {
    const g = new GoogleStore({ clientId: 'test-client.invalid' }, { questions });
    await assert.rejects(g.signIn(), (e) => e instanceof StoreError && e.code === 'scope_refused' && /auth\/drive/.test(e.message));
    assert.deepEqual(log.revoked, ['token-1']);
    assert.equal(g.token, null);
  } finally { restore(); }
  assert.throws(() => checkGrantedScopes('openid email profile https://www.googleapis.com/auth/spreadsheets', ['openid']), (e) => e.code === 'scope_refused');
  // Google's long names for email and profile are the same two scopes.
  assert.deepEqual(checkGrantedScopes('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile', [...SIGN_IN_SCOPES]).sort(), ['email', 'openid', 'profile']);
});

test('H1: a Drive grant missing a scope fails early with a clear message', async () => {
  const { restore } = fakeGoogle({ grant: (s) => s.split(' ').filter((x) => !x.endsWith('drive.file')).join(' ') });
  try {
    const g = new GoogleStore({ clientId: 'test-client.invalid' }, { questions });
    await g.signIn();
    await assert.rejects(g.grantDrive(), (e) => e.code === 'scope_missing' && /did not grant access to files this app makes \(drive\.file\)/.test(e.message));
    assert.equal(g.driveGranted, false);
  } finally { restore(); }
});

test('H10 and H11: app data queries skip trashed files; Sheets reads are unformatted', async () => {
  const { log, restore } = fakeGoogle();
  try {
    const g = new GoogleStore({ clientId: 'test-client.invalid' }, { questions });
    await g.signIn();
    await g.grantDrive();
    await g.loadKey();
    await g.listResponses();
    const lists = log.fetches.filter((f) => new URL(f.url).pathname === '/drive/v3/files');
    assert.ok(lists.length >= 2);
    for (const f of lists) assert.match(new URL(f.url).searchParams.get('q'), / and trashed = false$/);
    const reads = log.fetches.filter((f) => f.method === 'GET' && new URL(f.url).hostname === 'sheets.googleapis.com');
    assert.equal(reads.length, 1);
    assert.equal(new URL(reads[0].url).searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE');
    // H3: every call carried the token to an allowed host only.
    for (const f of log.fetches) { assert.ok(API_HOSTS.includes(new URL(f.url).hostname), f.url); assert.match(f.auth, /^Bearer token-/); }
  } finally { restore(); }
});

test('H3: the token is only ever sent to https://www.googleapis.com and https://sheets.googleapis.com', async () => {
  assert.deepEqual([...API_HOSTS], ['www.googleapis.com', 'sheets.googleapis.com']);
  for (const ok of ['https://www.googleapis.com/oauth2/v3/userinfo', 'https://sheets.googleapis.com/v4/spreadsheets']) assert.ok(assertApiUrl(ok));
  const bad = ['http://www.googleapis.com/drive/v3/files', 'https://example.com/', 'https://www.googleapis.com.example.com/', 'https://evil.example/www.googleapis.com',
    'https://www.googleapis.com:8443/x', 'https://user@www.googleapis.com/x', 'https://accounts.google.com/o/oauth2/revoke', 'https://oauth2.googleapis.com/token', '/relative', 'not a url'];
  let called = 0;
  const fetchImpl = async () => { called++; return new Response('{}'); };
  for (const url of bad) {
    assert.throws(() => assertApiUrl(url), (e) => e.code === 'host_refused', url);
    await assert.rejects(googleFetch('token-x', url, {}, fetchImpl), (e) => e.code === 'host_refused', url);
  }
  assert.equal(called, 0, 'the token never left for a refused host');
});

test('H9: errors carry a code, and Google errors keep the HTTP status and Google\'s message', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { code: 403, message: 'The caller does not have permission' } }), { status: 403, headers: { 'content-type': 'application/json' } });
  await assert.rejects(googleFetch('token-x', 'https://sheets.googleapis.com/v4/spreadsheets/x', {}, fetchImpl), (e) => e instanceof GoogleApiError
    && e.status === 403 && e.code === 'google_api' && e.googleMessage === 'The caller does not have permission' && /403/.test(e.message));
  const g = new GoogleStore({ clientId: '' }, { questions });
  await assert.rejects(g.signIn(), (e) => e.code === 'not_configured' && e.message === NOT_CONFIGURED);
  const d = new DemoStore({ questions });
  await assert.rejects(d.listResponses(), (e) => e.code === 'not_signed_in');
});
