import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { isEncrypted } from '../site/js/crypto.mjs';
import { CONFIG_FILE, KEY_FILE } from '../site/js/store.mjs';
import { SCOPES, SIGN_IN_SCOPES } from '../site/vendor/g17/v0.2.0/index.mjs';

const [{ response }, { response: another }] = syntheticUsers(questions, 2, 2026);
const recipient = 'reader@example.test';
const text = 'Fictional preview only\nTest Person 01\nAnswers: 18';
const error = code => e => e.code === code;

// Injected services own the data. A fresh adapter has only the public client ID and question set.
function testDrive() {
  const calls = [], grants = [], accounts = new Map();
  const origin = 'https://www.googleapis.com';
  const files = '/drive/v3/files', upload = '/upload/drive/v3/files';
  const state = { now: 100, consent: true, expires: 3600, profiles: 0 };
  const ids = { [CONFIG_FILE]: 'config', [KEY_FILE]: 'key' };
  function browser(subject = 'A', grantAs = subject) {
    let account;
    const gis = {
      initTokenClient({ scope, include_granted_scopes, callback, error_callback, login_hint }) {
        assert.equal(include_granted_scopes, false);
        const drive = scope.includes(SCOPES.file);
        assert.equal(login_hint, drive ? subject : undefined);
        assert.deepEqual(scope.split(' '), drive ? Object.values(SCOPES) : SIGN_IN_SCOPES);
        grants.push(scope);
        return { requestAccessToken() {
          if (!state.consent) return error_callback({ type: 'popup_closed' });
          if (state.denied) return callback({ error: 'access_denied' });
          account = drive ? grantAs : subject;
          callback({ scope, expires_in: state.expires, access_token: state.missing ? '' : 'test-' + account });
        } };
      },
      revoke() { assert.fail('Local sign-out must leave shared project consent alone'); },
    };
    async function fetch(url, { method = 'GET', headers, body, credentials, referrerPolicy, cache, redirect }) {
      assert.equal(headers.get('authorization'), 'Bearer test-' + account);
      assert.equal(credentials, 'omit');
      assert.equal(referrerPolicy, 'no-referrer');
      assert.equal(cache, 'no-store');
      assert.equal(redirect, 'error');
      const { pathname: path, searchParams: query, origin: host } = new URL(url);
      if (host === origin && path === '/oauth2/v3/userinfo') {
        state.profiles++;
        return Response.json({ sub: account, email: account + '@example.test', name: 'Test ' + account });
      }
      calls.push({ method, path, body, account });
      if (!accounts.has(account)) accounts.set(account, { rows: [], reports: [], appData: {} });
      const data = accounts.get(account);
      if (host === origin) {
        if (path === files && method === 'GET') {
          assert.equal(query.get('spaces'), 'appDataFolder');
          assert.match(query.get('q'), /^name = 'health-check-[\w.-]+\.json' and trashed = false$/);
          const name = query.get('q').split("'")[1];
          assert.ok(Object.hasOwn(ids, name), name);
          const matches = name in data.appData ? [{ id: ids[name], name }] : [];
          if (state.duplicate) matches.push({ id: 'extra' });
          return Response.json({ files: matches });
        }
        if (method === 'GET' && path.startsWith(files + '/')) {
          assert.equal(query.get('alt'), 'media');
          const name = Object.keys(ids).find(name => path === files + '/' + ids[name]);
          assert.ok(name && name in data.appData);
          return Response.json(data.appData[name]);
        }
        if (path === upload && method === 'POST') {
          assert.equal(query.get('uploadType'), 'multipart');
          const boundary = headers.get('content-type').split('boundary=')[1];
          const [metaPart, content] = body.split('--' + boundary).slice(1, 3)
            .map(part => part.slice(part.indexOf('\r\n\r\n') + 4, -2));
          const meta = JSON.parse(metaPart);
          if (meta.parents?.[0] === 'appDataFolder') {
            assert.ok(Object.hasOwn(ids, meta.name));
            assert.ok(!(meta.name in data.appData));
            data.appData[meta.name] = JSON.parse(content);
            return Response.json({ id: ids[meta.name], name: meta.name });
          }
          assert.equal(meta.mimeType, 'text/plain');
          assert.equal(meta.parents, undefined);
          const id = 'snapshot-' + (data.reports.length + 1);
          data.reports.push({ id, content });
          return Response.json({ id, webViewLink: 'https://drive.google.com/file/d/' + id + '/view' });
        }
        const permissions = files + '/snapshot-1/permissions';
        if (method === 'POST' && path === permissions) {
          assert.equal(query.get('sendNotificationEmail'), 'false');
          assert.deepEqual(JSON.parse(body), { type: 'user', role: 'reader', emailAddress: recipient });
          if (state.shareDenied) return Response.json({ error: { message: recipient } }, { status: 403 });
          return Response.json({ type: 'user', role: 'reader', id: 'permission-1' });
        }
        if (method === 'DELETE' && path === permissions + '/permission-1') return new Response(null, { status: 204 });
      }
      if (host === 'https://sheets.googleapis.com') {
        const base = '/v4/spreadsheets';
        if (path === base && method === 'POST') {
          assert.equal(data.sheet, undefined);
          data.sheet = 'safeSheetId';
          return Response.json({ spreadsheetId: data.sheet });
        }
        const table = base + '/' + data.sheet + '/values/data';
        if (method === 'GET' && path === table + '!1:1') return Response.json({ values: data.rows.slice(0, 1) });
        if (method === 'GET' && path === table) {
          assert.equal(query.get('valueRenderOption'), 'UNFORMATTED_VALUE');
          return Response.json({ values: data.rows });
        }
        if (method === 'POST' && path === table + '!A1:append') {
          assert.equal(query.get('valueInputOption'), 'RAW');
          data.rows.push(...JSON.parse(body).values);
          if (state.loseReply && data.rows.length > 1) {
            state.loseReply = false;
            throw new Error('Reply lost');
          }
          return Response.json({});
        }
      }
      assert.fail('Unexpected request ' + method + ' ' + path);
    }
    return createDriveStore({ clientId: '374618197906-test.apps.googleusercontent.com', questions, env: { gis, fetch, now: () => state.now } });
  }
  async function connect() {
    const store = browser();
    await store.signIn();
    await store.grantDrive();
    return store;
  }
  return { browser, connect, accounts, calls, grants, state };
}

test('Drive: reject a different project and a missing grant before requesting profile or Drive', async () => {
  for (const clientId of ['', '235486550409-test.apps.googleusercontent.com']) {
    const store = createDriveStore({ clientId, questions });
    await assert.rejects(store.signIn(), error('configuration'));
  }
  const { browser, state, calls } = testDrive();
  state.missing = true;
  await assert.rejects(browser().signIn(), error('sign_in'));
  state.missing = false;
  for (const expiry of [0, -1, 'invalid']) {
    state.expires = expiry;
    await assert.rejects(browser().signIn(), error('sign_in'));
  }
  assert.equal(state.profiles, 0);
  assert.deepEqual(calls, []);
});

test('Drive: explicit staged consent, empty history never writes, sign-out clears access', async () => {
  const { browser, calls, grants, state } = testDrive();
  const store = browser();
  assert.deepEqual(grants, []);
  await assert.rejects(store.grantDrive(), error('sign_in'));
  assert.deepEqual(await store.signIn(), { sub: 'A', email: 'A@example.test', name: 'Test A' });
  assert.equal(grants.length, 1);
  await assert.rejects(store.save(response, store.generatePhrase()), error('consent'));
  state.consent = false;
  await assert.rejects(store.grantDrive());
  assert.deepEqual(calls, []);
  state.consent = true;
  assert.deepEqual(await store.grantDrive(), { exists: false });
  assert.deepEqual(await store.history(''), []);
  await store.signOut();
  await assert.rejects(store.history(''), error('sign_in'));
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: Cancel at Google (access_denied) on the Drive grant shows the consent message, not "access expired"', async () => {
  const { browser, calls, state } = testDrive();
  const store = browser();
  state.denied = true;
  await assert.rejects(store.signIn(), error('sign_in'));
  state.denied = false;
  await store.signIn();
  state.denied = true;
  await assert.rejects(store.grantDrive(), error('consent'));
  assert.deepEqual(calls, []);
});

test('Drive: reject a changed subject before any file access and refuse expired requests', async () => {
  const { browser, calls, state, connect } = testDrive();
  const mismatch = browser('A', 'B');
  await mismatch.signIn();
  await assert.rejects(mismatch.grantDrive(), error('account_changed'));
  assert.deepEqual(calls, []);
  const current = await connect();
  state.now += 3600001;
  const n = calls.length;
  await assert.rejects(current.save(response, current.generatePhrase()), error('expired'));
  assert.equal(calls.length, n);
});

test('Drive: restore typed synthetic answers across fresh sessions, refuse wrong phrase and isolate accounts', async () => {
  const { connect, accounts, calls, browser } = testDrive();
  const first = await connect(), phrase = first.generatePhrase();
  assert.deepEqual(await first.save(response, phrase), { created: true });
  await first.signOut();
  const { rows, appData } = accounts.get('A');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['_row', 'response_id', 'saved_at', 'label', ...questions.map(q => q.id)]);
  assert.equal(rows[1].length, 22);
  assert.deepEqual(rows[1].slice(1, 4), [response.id, response.savedAt, response.label]);
  assert.ok(rows[1].slice(4).every(isEncrypted));
  assert.deepEqual(Object.keys(appData).sort(), [CONFIG_FILE, KEY_FILE].sort());
  assert.ok(!JSON.stringify(appData).includes(phrase));
  assert.ok(!JSON.stringify(calls).includes(phrase));
  const second = browser();
  await second.signIn();
  assert.deepEqual(await second.grantDrive(), { exists: true });
  calls.length = 0;
  await assert.rejects(second.history(first.generatePhrase()), error('unlock'));
  assert.deepEqual(await second.history(phrase), [response]);
  assert.ok(calls.every(c => c.method === 'GET'));
  const other = browser('B');
  await other.signIn();
  assert.deepEqual(await other.grantDrive(), { exists: false });
  assert.deepEqual(await other.history(phrase), []);
  assert.equal(accounts.get('B').sheet, undefined);
});

test('Drive: retry after a lost acknowledgement, reject conflicting IDs and allow a different response', async () => {
  const { connect, accounts, state } = testDrive();
  const first = await connect(), phrase = first.generatePhrase();
  state.loseReply = true;
  await assert.rejects(first.save(response, phrase));
  const second = await connect();
  assert.deepEqual(await second.save(response, phrase), { created: false });
  assert.equal(accounts.get('A').rows.length, 2);
  await assert.rejects(second.save({ ...another, id: response.id }, phrase), error('conflict'));
  assert.deepEqual(await second.save(another, phrase), { created: true });
  assert.deepEqual(await second.history(phrase), [response, another]);
});

test('Drive: malformed state, missing files and changed header never trigger replacement writes', async () => {
  const { connect, accounts, calls, state } = testDrive();
  const store = await connect(), phrase = store.generatePhrase();
  await store.save(response, phrase);
  const account = accounts.get('A');
  calls.length = 0;
  state.duplicate = true;
  await assert.rejects(store.history(phrase));
  state.duplicate = false;
  for (const name of [CONFIG_FILE, KEY_FILE]) {
    const original = account.appData[name];
    for (const broken of [null, {}, { ...original, [name === KEY_FILE ? 'wrappedKey' : 'spreadsheetId']: '' }]) {
      account.appData[name] = broken;
      await assert.rejects(store.save(another, phrase), name + ' malformed');
    }
    delete account.appData[name];
    await assert.rejects(store.save(another, phrase), name + ' missing');
    account.appData[name] = original;
  }
  account.rows[0][4] = 'unexpected_header';
  await assert.rejects(store.save(another, phrase));
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: reject a clear replacement in an encrypted row and a copied cell from another question', async () => {
  const { connect, accounts, calls } = testDrive();
  const store = await connect(), phrase = store.generatePhrase();
  await store.save(response, phrase);
  const [header, row] = accounts.get('A').rows;
  calls.length = 0;
  for (const id of ['mood', 'sleep_hours']) {
    const index = header.indexOf(id), original = row[index];
    row[index] = String(response.answers[id]);
    await assert.rejects(store.history(phrase), id + ' in the clear');
    row[index] = row[header.indexOf('energy')];
    await assert.rejects(store.history(phrase), id + ' from a different column');
    row[index] = original;
  }
  assert.deepEqual(await store.history(phrase), [response]);
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: reject invalid input and prevent overlapping saves', async () => {
  const { connect, calls } = testDrive();
  const store = await connect(), phrase = store.generatePhrase();
  await assert.rejects(store.save(response, 'abc'));
  await assert.rejects(store.save({ ...response, answers: {} }, phrase));
  assert.ok(calls.every(c => c.method === 'GET'));
  const first = store.save(response, phrase);
  await assert.rejects(store.save(response, phrase), error('busy'));
  await first;
});

test('Drive: a failed history or save attempt locks new shares until the next successful unlock', async () => {
  const { connect, calls, accounts } = testDrive();
  const store = await connect(), phrase = store.generatePhrase(), wrong = store.generatePhrase();
  const share = () => store.shareSnapshot({ recipient, text });
  await store.save(response, phrase);
  for (const attempt of [() => store.history(wrong), () => store.save(another, wrong)]) {
    await assert.rejects(attempt(), error('unlock'));
    const before = calls.length;
    await assert.rejects(share(), error('locked'));
    assert.equal(calls.length, before);
    assert.deepEqual(await store.history(phrase), [response]);
  }
  const receipt = await share();
  assert.equal(accounts.get('A').reports.length, 1);
  await assert.rejects(store.save({ ...another, answers: {} }, phrase), error('invalid_response'));
  await assert.rejects(share(), error('locked'));
  await store.revokeShare(receipt);
  assert.equal(calls.at(-1).method, 'DELETE');
});

test('Drive: explicit reader access only for a distinct report and revoke only its own grant', async () => {
  const { connect, calls, accounts } = testDrive();
  const store = await connect(), phrase = store.generatePhrase();
  await store.save(response, phrase);
  calls.length = 0;
  for (const address of ['bad', 'a@example.test, b@example.test', 'a@example.test\nb@example.test']) {
    await assert.rejects(store.shareSnapshot({ recipient: address, text }));
  }
  await assert.rejects(store.shareSnapshot({ recipient, text: 'Some answers' }));
  await assert.rejects(store.shareSnapshot({ recipient, text: text + '\n' + phrase }));
  await assert.rejects(store.shareSnapshot({ recipient, text: text + '\n' + phrase.replaceAll('-', '') }));
  assert.equal(calls.length, 0);
  const shared = await store.shareSnapshot({ recipient, text });
  assert.deepEqual(shared, { fileId: 'snapshot-1', permissionId: 'permission-1', webViewLink: 'https://drive.google.com/file/d/snapshot-1/view' });
  assert.equal(accounts.get('A').reports[0].content, text);
  assert.deepEqual(calls.map(c => c.method), ['POST', 'POST']);
  await assert.rejects(store.revokeShare({ ...shared, fileId: accounts.get('A').sheet }));
  await store.revokeShare(shared);
  assert.equal(calls.at(-1).method, 'DELETE');
  await assert.rejects(store.revokeShare(shared));
});

test('Drive: permission failure leaves no success receipt and points the user to Drive', async () => {
  const { connect, state } = testDrive();
  const store = await connect();
  await store.save(response, store.generatePhrase());
  state.shareDenied = true;
  await assert.rejects(store.shareSnapshot({ recipient, text }), e => e.code === 'share_failed' && !e.message.includes(recipient) && e.webViewLink.includes('drive.google.com'));
});

test('Drive: sign-out forgets the device unconditionally: every remembered key and the return marker', async () => {
  const deleted = [], removed = [];
  const saved = { indexedDB: globalThis.indexedDB, localStorage: globalThis.localStorage };
  globalThis.indexedDB = { deleteDatabase(name) { deleted.push(name); const r = {}; queueMicrotask(() => r.onsuccess?.()); return r; } };
  globalThis.localStorage = { removeItem: k => removed.push(k), setItem() {}, getItem: () => null };
  try {
    const { browser } = testDrive();
    // Signed in, never remembered on this visit (a key may remain from an earlier one).
    const store = browser();
    await store.signIn();
    await store.signOut();
    assert.deepEqual(deleted, ['health-device-v1']);
    assert.deepEqual(removed, ['health.return.v1']);
    // A session that has already ended still forgets the device.
    await store.signOut();
    assert.deepEqual(deleted, ['health-device-v1', 'health-device-v1']);
  } finally {
    globalThis.indexedDB = saved.indexedDB;
    globalThis.localStorage = saved.localStorage;
  }
});
