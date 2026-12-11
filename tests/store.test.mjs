import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { DemoStore, GoogleStore, SCOPES, NOT_CONFIGURED, createStore, KEY_FILE } from '../site/js/store.mjs';
import { createUserKey, unwrapUserKey, isEncrypted } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { toCSV, summarise } from '../site/js/results.mjs';
import { config } from '../site/js/config.js';

const PASS = 'test passphrase (synthetic)';

test('DemoStore: save and list round trip; confidential cells are ciphertext, the rest clear', async () => {
  const store = new DemoStore({ questions });
  await assert.rejects(store.saveResponse({}), /sign in/);
  await store.signIn();
  const made = await createUserKey(PASS);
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
  const key = await unwrapUserKey(blob, PASS);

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
