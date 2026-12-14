import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { isEncrypted } from '../site/api/latest/crypto.mjs';
import { CONFIG_FILE, DATA_KEY_FILE, KEY_FILE } from '../site/api/latest/store.mjs';
import { createUserKey } from '../site/api/latest/crypto.mjs';
import { SCOPES, SIGN_IN_SCOPES, generateRecoveryPhrase } from '../site/vendor/g17/v0.11.0/index.mjs';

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
  const ids = { [CONFIG_FILE]: 'config', [KEY_FILE]: 'key', [DATA_KEY_FILE]: 'datakey' };
  function browser(subject = 'A', grantAs = subject) {
    let account;
    const gis = {
      initTokenClient({ scope, include_granted_scopes, callback, error_callback, login_hint }) {
        assert.equal(include_granted_scopes, false);
        // One consent: sign-in (no hint) and a later grant (hinted with the signed-in subject) both ask for all five.
        const later = login_hint !== undefined;
        if (later) assert.equal(login_hint, subject);
        assert.deepEqual(scope.split(' '), Object.values(SCOPES));
        grants.push(scope);
        return { requestAccessToken() {
          if (!state.consent) return error_callback({ type: 'popup_closed' });
          if (state.denied) return callback({ error: 'access_denied' });
          account = later ? grantAs : subject;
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
        const appDataFile = Object.keys(ids).find(name => path === files + '/' + ids[name]);
        if (method === 'DELETE' && appDataFile) {
          assert.ok(appDataFile in data.appData);
          delete data.appData[appDataFile];
          return new Response(null, { status: 204 });
        }
        if (method === 'GET' && path.startsWith(files + '/')) {
          assert.equal(query.get('alt'), 'media');
          const name = Object.keys(ids).find(name => path === files + '/' + ids[name]);
          assert.ok(name && name in data.appData);
          if (state.otherKey && name === DATA_KEY_FILE) return Response.json({ ...data.appData[name], raw: btoa('x'.repeat(32)) });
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
        // Remove older checks: the tab's id, then one batchUpdate of deleteDimension requests, applied in order.
        if (method === 'GET' && path === base + '/' + data.sheet) {
          assert.equal(query.get('fields'), 'sheets(properties(sheetId,title))');
          // Between the first read and the fresh read just before the delete: another tab or device changes the sheet.
          state.betweenReads?.(data);
          return Response.json({ sheets: [{ properties: { sheetId: 7, title: 'data' } }] });
        }
        if (method === 'POST' && path === base + '/' + data.sheet + ':batchUpdate') {
          for (const { deleteDimension: { range }, ...rest } of JSON.parse(body).requests) {
            assert.deepEqual(rest, {});
            assert.equal(range.sheetId, 7);
            assert.equal(range.dimension, 'ROWS');
            assert.equal(range.endIndex, range.startIndex + 1);
            assert.ok(range.startIndex > 0 && range.startIndex < data.rows.length);
            data.rows.splice(range.startIndex, 1);
          }
          return Response.json({});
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

test('Drive: one consent at sign-in, empty history never writes, sign-out clears access', async () => {
  const { browser, calls, grants, state } = testDrive();
  const store = browser();
  assert.deepEqual(grants, []);
  await assert.rejects(store.grantDrive(), error('sign_in'));
  assert.deepEqual(await store.signIn(), { sub: 'A', email: 'A@example.test', name: 'Test A', picture: '' });
  assert.deepEqual(grants, [Object.values(SCOPES).join(' ')]);
  // Drive is ready: setting it up asks Google nothing, even if a pop-up could not open now.
  state.consent = false;
  assert.deepEqual(await store.grantDrive(), { exists: false, legacy: false });
  assert.equal(grants.length, 1);
  state.consent = true;
  assert.deepEqual(await store.history(), []);
  await store.signOut();
  await assert.rejects(store.history(''), error('sign_in'));
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: after sign-in, Save makes no further consent or token request', async () => {
  const { browser, grants, state } = testDrive();
  const store = browser();
  await store.signIn();
  assert.equal(grants.length, 1);
  state.consent = false; // any new token request would now fail
  await store.grantDrive();
  assert.deepEqual(await store.save(response), { created: true });
  assert.equal(grants.length, 1);
});

test('Drive: Cancel at Google (access_denied) at the one consent is a failed sign-in and touches nothing', async () => {
  const { browser, calls, grants, state } = testDrive();
  const store = browser();
  state.denied = true;
  await assert.rejects(store.signIn(), e => e.code === 'cancelled' && e.message === 'Sign-in was cancelled.');
  await assert.rejects(store.grantDrive(), error('sign_in'));
  state.denied = false;
  await store.signIn();
  await store.grantDrive();
  assert.equal(grants.length, 2);
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: refuse expired requests before any file access', async () => {
  const { calls, state, connect } = testDrive();
  const current = await connect();
  state.now += 3600001;
  const n = calls.length;
  await assert.rejects(current.save(response), error('expired'));
  assert.equal(calls.length, n);
});

test('Drive: no passphrase: the data key lives in app data, a fresh session reads history straight away, accounts stay apart', async () => {
  const { connect, accounts, calls, browser } = testDrive();
  const first = await connect();
  assert.deepEqual(await first.save(response), { created: true });
  await first.signOut();
  const { rows, appData } = accounts.get('A');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['_row', 'response_id', 'saved_at', 'label', ...questions.map(q => q.id)]);
  assert.equal(rows[1].length, 22);
  assert.deepEqual(rows[1].slice(1, 4), [response.id, response.savedAt, response.label]);
  assert.ok(rows[1].slice(4).every(isEncrypted));
  // No passphrase-wrapped key is ever made in the new flow: only the sheet pointer and the data key record.
  assert.deepEqual(Object.keys(appData).sort(), [CONFIG_FILE, DATA_KEY_FILE].sort());
  assert.deepEqual(Object.keys(appData[DATA_KEY_FILE]).sort(), ['created', 'key', 'kind', 'raw', 'version']);
  assert.ok(!calls.some(c => c.body?.includes?.('wrappedKey')));
  // The key is in app data only, never in the sheet.
  assert.ok(!JSON.stringify(rows).includes(appData[DATA_KEY_FILE].raw));
  const second = browser();
  await second.signIn();
  assert.deepEqual(await second.grantDrive(), { exists: true, legacy: false });
  calls.length = 0;
  assert.deepEqual(await second.history(), [response]);
  assert.ok(calls.every(c => c.method === 'GET'));
  const other = browser('B');
  await other.signIn();
  assert.deepEqual(await other.grantDrive(), { exists: false, legacy: false });
  assert.deepEqual(await other.history(), []);
  assert.equal(accounts.get('B').sheet, undefined);
});

test('Drive: Remove older checks in an account with only a wrapped key: a data key first, then the row and the key deleted', async () => {
  const { connect, accounts, browser, calls } = testDrive();
  // An account from before: a sheet, a wrapped key and one saved row, as the original check left them.
  const first = await connect();
  await first.save(response);
  const data = accounts.get('A');
  const older = await createUserKey(generateRecoveryPhrase(), 'A');
  const { toRow } = await import('../site/api/latest/store.mjs');
  data.rows[1] = [data.rows[1][0], ...await toRow(questions, response, older.key, data.sheet, { encryptAll: true })];
  delete data.appData[DATA_KEY_FILE];
  data.appData[KEY_FILE] = older.wrapped;
  const second = browser();
  await second.signIn();
  assert.deepEqual(await second.grantDrive(), { exists: true, legacy: true });
  // History reads without a passphrase and writes nothing: the older row is listed, locked (older format).
  let n = calls.length;
  const [locked] = await second.history();
  assert.deepEqual([locked.id, locked.savedAt, locked.older, locked.locked.length], [response.id, response.savedAt, true, 18]);
  assert.ok(calls.slice(n).every(c => c.method === 'GET'));
  n = calls.length;
  assert.deepEqual(await second.removeOlder(), { removed: 1, rows: [] });
  // Written: the new data key, one batchUpdate deleting row 1, then the wrapped key deleted, in that order.
  const order = calls.slice(n).filter(c => c.method !== 'GET').map(c => c.method + ' ' + c.path.split('/').pop());
  assert.deepEqual(order, ['POST files', 'POST ' + data.sheet + ':batchUpdate', 'DELETE key']);
  assert.deepEqual(JSON.parse(calls.slice(n).find(c => c.path.endsWith(':batchUpdate')).body),
    { requests: [{ deleteDimension: { range: { sheetId: 7, dimension: 'ROWS', startIndex: 1, endIndex: 2 } } }] });
  assert.equal(data.rows.length, 1);
  assert.deepEqual(Object.keys(data.appData).sort(), [CONFIG_FILE, DATA_KEY_FILE].sort());
  const third = browser();
  await third.signIn();
  assert.deepEqual(await third.grantDrive(), { exists: false, legacy: false });
  assert.deepEqual(await third.history(), []);
  assert.deepEqual(await third.save(another), { created: true });
  assert.deepEqual(await third.history(), [another]);
});

test('Drive: an older passphrase-wrapped account saves with no passphrase: a new data key, the row saved, nothing deleted', async () => {
  const { connect, accounts, browser, calls } = testDrive();
  const first = await connect();
  await first.save(response);
  const data = accounts.get('A');
  const phrase = generateRecoveryPhrase();
  const older = await createUserKey(phrase, 'A');
  const { toRow } = await import('../site/api/latest/store.mjs');
  const cells = await toRow(questions, response, older.key, data.sheet, { encryptAll: true });
  data.rows[1] = [data.rows[1][0], ...cells];
  delete data.appData[DATA_KEY_FILE];
  data.appData[KEY_FILE] = older.wrapped;
  const sheet = data.sheet;
  const second = browser();
  await second.signIn();
  assert.deepEqual(await second.grantDrive(), { exists: true, legacy: true });
  calls.length = 0;
  // Save goes straight through: no migrate error, no passphrase.
  assert.deepEqual(await second.save(another), { created: true });
  // Written: only the new data key and one appended row, in the same sheet. Nothing deleted, the wrapped key kept.
  assert.ok(!calls.some(c => c.method === 'DELETE'));
  assert.equal(data.sheet, sheet);
  assert.equal(data.rows.length, 3);
  assert.ok(data.rows[2].slice(4).every(isEncrypted));
  assert.deepEqual(Object.keys(data.appData).sort(), [CONFIG_FILE, DATA_KEY_FILE, KEY_FILE].sort());
  assert.deepEqual(data.appData[KEY_FILE], older.wrapped);
  // The older row is locked (older format); the new one reads back in full, in this session and the next.
  const check = rows => {
    assert.deepEqual(rows.map(r => [r.id, Boolean(r.older)]), [[response.id, true], [another.id, false]]);
    assert.deepEqual(rows[1], another);
  };
  check(await second.history());
  const third = browser();
  await third.signIn();
  assert.deepEqual(await third.grantDrive(), { exists: true, legacy: true });
  check(await third.history());
  assert.deepEqual(await third.save({ ...another, id: crypto.randomUUID() }).then(r => r.created), true);
  // Remove older checks: only the older row goes, the newer rows stay byte for byte, and the wrapped key is deleted.
  const newer = JSON.stringify(data.rows.slice(2));
  calls.length = 0;
  const { removed, rows: left } = await third.removeOlder();
  assert.equal(removed, 1);
  assert.equal(left.length, 2);
  assert.deepEqual(left[0], another);
  assert.ok(left.every(r => !r.older));
  assert.equal(JSON.stringify(data.rows.slice(1)), newer);
  assert.deepEqual(Object.keys(data.appData).sort(), [CONFIG_FILE, DATA_KEY_FILE].sort());
  assert.deepEqual(calls.filter(c => c.method !== 'GET').map(c => c.method + ' ' + c.path.split('/').pop()),
    ['POST ' + data.sheet + ':batchUpdate', 'DELETE key']);
  // Nothing older is left, so nothing is offered or removed again.
  const fourth = browser();
  await fourth.signIn();
  assert.deepEqual(await fourth.grantDrive(), { exists: true, legacy: false });
  assert.ok((await fourth.history()).every(r => !r.older));
  calls.length = 0;
  assert.equal((await fourth.removeOlder()).removed, 0);
  assert.ok(calls.every(c => c.method === 'GET'));
});

// An older account that started fresh: the older row (saved 17 May) only the wrapped key opens, then a new data key
// whose record says it was created on 1 Aug, then a row (saved 17 Oct) under that key.
async function freshStart() {
  const t = testDrive();
  const first = await t.connect();
  await first.save(response);
  const data = t.accounts.get('A');
  const phrase = generateRecoveryPhrase();
  const older = await createUserKey(phrase, 'A');
  const { toRow } = await import('../site/api/latest/store.mjs');
  data.rows[1] = [data.rows[1][0], ...await toRow(questions, response, older.key, data.sheet, { encryptAll: true })];
  delete data.appData[DATA_KEY_FILE];
  data.appData[KEY_FILE] = older.wrapped;
  const second = t.browser();
  await second.signIn();
  await second.grantDrive();
  await second.save(another);
  data.appData[DATA_KEY_FILE].created = '2026-08-01T00:00:00.000Z';
  const page = t.browser();
  await page.signIn();
  await page.grantDrive();
  // Swap two encrypted cells of a row: each is bound to its own column, so neither key opens them any more.
  const damage = row => { [row[5], row[6]] = [row[6], row[5]]; };
  return { ...t, data, phrase, page, damage };
}

test('Drive L1: in an older account only rows saved before the data key was created read as older format', async () => {
  const { page } = await freshStart();
  const rows = await page.history();
  assert.deepEqual(rows.map(r => [r.id, Boolean(r.older)]), [[response.id, true], [another.id, false]]);
});

test('Drive L1: a row saved after the data key was created that will not open fails closed', async () => {
  const { page, data, damage } = await freshStart();
  damage(data.rows[2]);
  await assert.rejects(page.history(), error('invalid_record'));
});

test('Drive L1: a swapped data key does not turn later rows into older format', async () => {
  const { page, state } = await freshStart();
  state.otherKey = true;
  await assert.rejects(page.history(), error('invalid_record'));
});

test('Drive L1: a data key record without its creation time keeps the strict check', async () => {
  const { page, data } = await freshStart();
  delete data.appData[DATA_KEY_FILE].created;
  await assert.rejects(page.history(), error('invalid_record'));
});

test('Drive L1: Remove older checks never deletes a row that opens, even one saved before the data key was created', async () => {
  const { page, data, calls } = await freshStart();
  // The data key now dates from after the newer row: that row is older by date but opens, so it stays.
  data.appData[DATA_KEY_FILE].created = '2026-12-31T00:00:00.000Z';
  const kept = JSON.stringify(data.rows[2]);
  calls.length = 0;
  const { removed, rows } = await page.removeOlder();
  assert.equal(removed, 1);
  assert.deepEqual(rows, [another]);
  assert.deepEqual(data.rows.length, 2);
  assert.equal(JSON.stringify(data.rows[1]), kept);
  assert.deepEqual(JSON.parse(calls.find(c => c.path.endsWith(':batchUpdate')).body).requests,
    [{ deleteDimension: { range: { sheetId: 7, dimension: 'ROWS', startIndex: 1, endIndex: 2 } } }]);
  assert.ok(!(KEY_FILE in data.appData));
});

test('Drive L1: Remove older checks deletes nothing when a later row will not open', async () => {
  const { page, data, damage, calls } = await freshStart();
  await page.history();
  damage(data.rows[2]);
  const before = JSON.stringify(data.rows);
  calls.length = 0;
  await assert.rejects(page.removeOlder(), error('invalid_record'));
  assert.ok(calls.every(c => c.method === 'GET'));
  assert.equal(JSON.stringify(data.rows), before);
  assert.ok(KEY_FILE in data.appData);
});

test('Drive L1: Remove older checks, several older rows, deleted bottom up and the newer rows kept byte for byte', async () => {
  const { page, data, calls } = await freshStart();
  const { toRow } = await import('../site/api/latest/store.mjs');
  const older = await createUserKey(generateRecoveryPhrase(), 'A');
  // Older rows at 1, 3 and 4; newer rows at 2 and 5.
  const extra = id => ({ ...response, id });
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  for (const id of ids) data.rows.push([data.rows[1][0] + id, ...await toRow(questions, extra(id), older.key, data.sheet, { encryptAll: true })]);
  await page.save({ ...another, id: crypto.randomUUID() });
  const newer = JSON.stringify([data.rows[2], data.rows[5]]);
  calls.length = 0;
  const { removed, rows } = await page.removeOlder();
  assert.equal(removed, 3);
  assert.ok(rows.every(r => !r.older) && rows.length === 2);
  assert.equal(JSON.stringify(data.rows.slice(1)), newer);
  assert.deepEqual(JSON.parse(calls.find(c => c.path.endsWith(':batchUpdate')).body).requests.map(r => r.deleteDimension.range.startIndex), [4, 3, 1]);
});

test('Drive HC25-1: rows appended or inserted between the first read and the delete leave the indexes right', async () => {
  const { page, data, state, calls } = await freshStart();
  const { toRow } = await import('../site/api/latest/store.mjs');
  const older = await createUserKey(generateRecoveryPhrase(), 'A');
  // Two checks saved from another tab or device, held back until the delete is about to run.
  const later = [{ ...another, id: crypto.randomUUID() }, { ...another, id: crypto.randomUUID() }];
  for (const item of later) await page.save(item);
  const [top, late] = data.rows.splice(3, 2);
  // Older rows at 1 and 3, the newer row at 2.
  data.rows.push(['row-older-2', ...await toRow(questions, { ...response, id: crypto.randomUUID() }, older.key, data.sheet, { encryptAll: true })]);
  assert.deepEqual((await page.history()).map(r => Boolean(r.older)), [true, false, true]);
  const newer = data.rows[2];
  // Meanwhile one row is appended and one lands above the older rows, shifting their indexes by one.
  state.betweenReads = rows => { rows.rows.push(late); rows.rows.splice(1, 0, top); state.betweenReads = null; };
  calls.length = 0;
  const { removed, rows } = await page.removeOlder();
  assert.equal(removed, 2);
  // Both older rows found by their _row id in the fresh read, at 2 and 4, and deleted bottom up.
  assert.deepEqual(JSON.parse(calls.find(c => c.path.endsWith(':batchUpdate')).body).requests.map(r => r.deleteDimension.range.startIndex), [4, 2]);
  assert.deepEqual(data.rows.slice(1), [top, newer, late]);
  assert.deepEqual(rows.map(r => r.id).sort(), [another.id, ...later.map(r => r.id)].sort());
  assert.ok(!(KEY_FILE in data.appData));
});

test('Drive HC25-1: a target row changed between the first read and the delete stops with nothing deleted', async () => {
  const { page, data, state, calls } = await freshStart();
  await page.history();
  state.betweenReads = rows => { rows.rows[1][3] = 'Changed elsewhere (synthetic)'; state.betweenReads = null; };
  calls.length = 0;
  await assert.rejects(page.removeOlder(), error('invalid_record'));
  const snapshot = JSON.stringify(data.rows);
  assert.ok(!calls.some(c => c.path.endsWith(':batchUpdate')));
  assert.ok(calls.every(c => c.method === 'GET'));
  assert.equal(data.rows.length, 3);
  assert.equal(data.rows[1][3], 'Changed elsewhere (synthetic)');
  assert.equal(JSON.stringify(data.rows), snapshot);
  assert.ok(KEY_FILE in data.appData);
});

test('Drive HC25-1: a target row gone between the first read and the delete stops with nothing deleted', async () => {
  const { page, data, state, calls } = await freshStart();
  await page.history();
  state.betweenReads = rows => { rows.rows.splice(1, 1); state.betweenReads = null; };
  calls.length = 0;
  await assert.rejects(page.removeOlder(), error('invalid_record'));
  assert.ok(calls.every(c => c.method === 'GET'));
  assert.equal(data.rows.length, 2);
  assert.ok(KEY_FILE in data.appData);
});

test('Drive: retry after a lost acknowledgement, reject conflicting IDs and allow a different response', async () => {
  const { connect, accounts, state } = testDrive();
  const first = await connect();
  state.loseReply = true;
  await assert.rejects(first.save(response));
  const second = await connect();
  assert.deepEqual(await second.save(response), { created: false });
  assert.equal(accounts.get('A').rows.length, 2);
  await assert.rejects(second.save({ ...another, id: response.id }), error('conflict'));
  assert.deepEqual(await second.save(another), { created: true });
  assert.deepEqual(await second.history(), [response, another]);
});

test('Drive: malformed state, missing files and changed header never trigger replacement writes', async () => {
  const { connect, accounts, calls, state } = testDrive();
  const store = await connect();
  await store.save(response);
  const account = accounts.get('A');
  calls.length = 0;
  state.duplicate = true;
  await assert.rejects(store.history());
  state.duplicate = false;
  for (const name of [CONFIG_FILE, DATA_KEY_FILE]) {
    const original = account.appData[name];
    for (const broken of [null, {}, { ...original, [name === DATA_KEY_FILE ? 'raw' : 'spreadsheetId']: '' }]) {
      account.appData[name] = broken;
      await assert.rejects(store.save(another), name + ' malformed');
    }
    delete account.appData[name];
    await assert.rejects(store.save(another), name + ' missing');
    account.appData[name] = original;
  }
  account.rows[0][4] = 'unexpected_header';
  await assert.rejects(store.save(another));
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: reject a clear replacement in an encrypted row and a copied cell from another question', async () => {
  const { connect, accounts, calls } = testDrive();
  const store = await connect();
  await store.save(response);
  const [header, row] = accounts.get('A').rows;
  calls.length = 0;
  for (const id of ['mood', 'sleep_hours']) {
    const index = header.indexOf(id), original = row[index];
    row[index] = String(response.answers[id]);
    await assert.rejects(store.history(), id + ' in the clear');
    row[index] = row[header.indexOf('energy')];
    await assert.rejects(store.history(), id + ' from a different column');
    row[index] = original;
  }
  assert.deepEqual(await store.history(), [response]);
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Drive: reject invalid input and prevent overlapping saves', async () => {
  const { connect, calls } = testDrive();
  const store = await connect();
  await assert.rejects(store.save({ ...response, answers: {} }));
  assert.ok(calls.every(c => c.method === 'GET'));
  const first = store.save(response);
  await assert.rejects(store.save(response), error('busy'));
  await first;
});

test('Drive: a failed history or save attempt locks new shares until the next successful read', async () => {
  const { connect, calls, accounts, state } = testDrive();
  const store = await connect();
  const share = () => store.shareSnapshot({ recipient, text });
  await store.save(response);
  for (const attempt of [() => store.history(), () => store.save(another)]) {
    state.duplicate = true;
    await assert.rejects(attempt());
    state.duplicate = false;
    const before = calls.length;
    await assert.rejects(share(), error('locked'));
    assert.equal(calls.length, before);
    assert.deepEqual(await store.history(), [response]);
  }
  const receipt = await share();
  assert.equal(accounts.get('A').reports.length, 1);
  await assert.rejects(store.save({ ...another, answers: {} }), error('invalid_response'));
  await assert.rejects(share(), error('locked'));
  await store.revokeShare(receipt);
  assert.equal(calls.at(-1).method, 'DELETE');
});

test('Drive: explicit reader access only for a distinct report and revoke only its own grant', async () => {
  const { connect, calls, accounts } = testDrive();
  const store = await connect(), phrase = generateRecoveryPhrase();
  await store.save(response);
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
  await store.save(response);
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
    await store.signIn(); // Sign-in also removes a key an earlier version stored.
    assert.deepEqual(deleted, ['health-device-v1']);
    assert.deepEqual(removed, ['health.return.v1']);
    await store.signOut();
    // End of session also removes G17's key pair for a sign-in kept in a tab (config.staySignedIn).
    assert.deepEqual(deleted, ['health-device-v1', 'health-device-v1', 'g17-tabseal']);
    assert.deepEqual(removed, ['health.return.v1', 'health.signed-in.v1', 'health.return.v1']);
    // A session that has already ended still forgets the device.
    await store.signOut();
    assert.deepEqual(deleted, ['health-device-v1', 'health-device-v1', 'g17-tabseal', 'health-device-v1', 'g17-tabseal']);
  } finally {
    globalThis.indexedDB = saved.indexedDB;
    globalThis.localStorage = saved.localStorage;
  }
});
