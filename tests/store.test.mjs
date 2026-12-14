import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { DemoStore, GoogleStore, SCOPES, SIGN_IN_SCOPES, DRIVE_SCOPES, API_HOSTS, NOT_CONFIGURED, createStore, KEY_FILE, checkGrantedScopes, assertApiUrl, googleFetch, StoreError, GoogleApiError } from '../site/api/latest/store.mjs';
import { createUserKey, unwrapUserKey, isEncrypted } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { toCSV, summarise } from '../site/api/latest/results.mjs';
import { config } from '../site/api/latest/config.js';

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

test('config starts in demo mode with the public client ID, and createStore gives the demo twin unless Google is chosen', () => {
  assert.equal(config.mode, 'demo');
  assert.equal(config.clientId, '374618197906-2s8j54sf9ggcdmodhl1mdlvk0o3a6b8r.apps.googleusercontent.com');
  assert.ok(createStore(config, questions) instanceof DemoStore);
  assert.ok(createStore({ mode: 'google', clientId: '' }, questions) instanceof DemoStore);
  assert.ok(createStore({ ...config, mode: 'google' }, questions) instanceof GoogleStore);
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

// GoogleStore against a stand-in for Google (sign-in, Drive grant, scopes, hosts, sheets, app data): tests/google-store.test.mjs.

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
