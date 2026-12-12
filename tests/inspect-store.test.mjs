import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { GoogleStore, DemoStore, KEY_FILE, CONFIG_FILE, headerRow } from '../site/js/store.mjs';
import { createUserKey, isEncrypted } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';

const [{ person, response }, { response: second }] = syntheticUsers(questions, 2, 2026);

function setup(t) {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const sim = createRehearsal();
  const calls = [], values = [];
  const remote = sim.driveEnv.fetch;
  const env = { ...sim.driveEnv, async fetch(url, init) {
    const u = new URL(url);
    calls.push({ method: init.method || 'GET', path: u.pathname });
    const result = await remote(url, init);
    if (u.pathname.endsWith(':append')) values.push(...JSON.parse(init.body).values);
    if (u.pathname.endsWith('/values/data') && env.transform) return env.transform(structuredClone(values));
    return result;
  } };
  const google = () => new GoogleStore({ clientId: sim.driveClientId }, { questions, env });
  const visit = () => createDriveStore({ clientId: sim.driveClientId, questions, env });
  return { google, visit, calls, values, env };
}

test('Inspector: empty Drive requests only pre-authorised metadata and makes no files', async t => {
  const { google, visit, calls } = setup(t);
  const check = google(), account = visit();
  await assert.rejects(check.inspectStorage(), { code: 'not_signed_in' });
  await check.signIn();
  await assert.rejects(check.inspectStorage(), { code: 'drive_not_granted' });
  await check.grantDrive({ create: false });
  const empty = { sheetId: null, tab: 'data', headers: [], rows: [], configFile: CONFIG_FILE, keyFile: KEY_FILE, hasKey: false };
  assert.deepEqual(await check.inspectStorage(), empty);
  await account.signIn();
  await assert.rejects(account.inspectStorage(), { code: 'consent' });
  await account.grantDrive();
  assert.deepEqual(await account.inspectStorage(), empty);
  assert.ok(calls.every(c => c.method === 'GET' && !c.path.includes('spreadsheets')));
  await account.signOut();
  await assert.rejects(account.inspectStorage(), { code: 'sign_in' });
});

test('Inspector: returns original G17 row IDs and ciphertext for mixed rows without needing the key', async t => {
  const { google, visit, calls, values } = setup(t);
  const check = google();
  await check.signIn();
  await check.grantDrive();
  const made = await createUserKey(person.passphrase, check.keyOwner);
  await check.saveKey(made.wrapped);
  check.useKey(made.key);
  await check.saveResponse(response);
  await check.saveResponse(second, { encryptAll: true });
  const locked = visit();
  await locked.signIn();
  await locked.grantDrive();
  calls.length = 0;
  const marker = t.mock.method(crypto.subtle, 'decrypt', () => { throw Error('Inspector cannot decrypt'); });
  const raw = await locked.inspectStorage();
  assert.deepEqual(raw, await check.inspectStorage());
  assert.equal(marker.mock.callCount(), 0);
  assert.equal(raw.sheetId, check.sheetId);
  assert.equal(raw.tab, 'data');
  assert.equal(raw.hasKey, true);
  assert.deepEqual(raw.headers, ['_row', ...headerRow(questions)]);
  assert.deepEqual([raw.headers, ...raw.rows], values);
  assert.deepEqual(raw.rows.map(row => row.filter(isEncrypted).length), [4, 18]);
  for (const secret of [made.wrapped.wrappedKey, made.wrapped.kdf.salt, person.passphrase, check.keyOwner, 'simulation-']) {
    assert.ok(!JSON.stringify(raw).includes(secret));
  }
  assert.ok(calls.every(c => c.method === 'GET'));
  assert.ok(!calls.some(c => c.path.endsWith('/appdata-2')), 'inspection should find the key file without downloading it');
  await assert.rejects(locked.shareSnapshot({}), { code: 'locked' });
  raw.rows[0][0] = 'tampered';
  assert.deepEqual((await locked.inspectStorage()).rows, values.slice(1));
});

test('Inspector: reject unexpected labels, identifiers, timestamps, headers, shapes and clear or encrypted answers', async t => {
  const { google, env, calls } = setup(t);
  const check = google();
  await check.signIn();
  await check.grantDrive();
  const made = await createUserKey(person.passphrase, check.keyOwner);
  await check.saveKey(made.wrapped);
  check.useKey(made.key);
  await check.saveResponse(response);
  calls.length = 0;
  const bad = [
    ([head]) => { head[0] = 'unknown'; },
    ([, row]) => row.pop(),
    ([, row]) => row.push('extra'),
    ([, row]) => { row[0] = made.wrapped.wrappedKey; },
    ([, row]) => { row[1] = person.passphrase; },
    ([, row]) => { row[2] = '2026-02-31T12:00:00.000Z'; },
    ([, row]) => { row[3] = 'Test ' + person.passphrase; },
    ([head, row]) => { row[head.indexOf('sleep_hours')] = '3.2'; },
    ([head, row]) => { row[head.indexOf('meal_pattern')] = 'unexpected'; },
    ([head, row]) => { row[head.indexOf('wake_rested')] = 'unknown'; },
    ([head, row]) => { row[head.indexOf('stress')] = '3'; },
    ([head, row]) => { row[head.indexOf('stress')] = 'enc2:broken'; },
    values => values.push([...values[1]]),
  ];
  for (const mutate of bad) {
    env.transform = values => {
      mutate(values);
      return Response.json({ values });
    };
    await assert.rejects(check.inspectStorage(), { code: 'invalid_record' });
  }
  env.transform = () => Response.json({ error: { message: person.passphrase } }, { status: 403 });
  await assert.rejects(check.inspectStorage(), e => e.status === 403 && !e.message.includes(person.passphrase));
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('Inspector: the demo exposes detached original cells, without fictitious G17 columns or app data', async () => {
  const demo = new DemoStore({ questions });
  await demo.signIn();
  await demo.grantDrive();
  const made = await createUserKey(person.passphrase, demo.keyOwner);
  await demo.saveKey(made.wrapped);
  demo.useKey(made.key);
  await demo.saveResponse(response);
  const raw = await demo.inspectStorage();
  assert.equal(raw.sheetId, 'demo');
  assert.equal(raw.tab, 'responses');
  assert.deepEqual(raw.headers, headerRow(questions));
  assert.deepEqual(raw.rows, demo.snapshot().rows);
  assert.equal(raw.rows[0].filter(isEncrypted).length, 4);
  assert.equal(raw.hasKey, true);
  assert.ok(!JSON.stringify(raw).includes(made.wrapped.wrappedKey));
  raw.headers[0] = 'changed';
  raw.rows[0][0] = 'changed';
  assert.equal(demo.sheet.values[0][0], 'response_id');
  assert.equal(demo.sheet.values[1][0], response.id);
});
