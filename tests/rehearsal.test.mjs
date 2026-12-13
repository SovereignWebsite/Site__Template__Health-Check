import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/js/rehearsal.mjs';
import { createDriveStore } from '../site/js/drive-store.mjs';
import { GoogleStore } from '../site/js/store.mjs';
import { createUserKey, isEncrypted } from '../site/js/crypto.mjs';
import { syntheticUsers } from '../site/js/synthetic.mjs';
import { reportText } from '../site/js/visit-model.mjs';
import { questions } from './helpers.mjs';

const driveStore = demo => createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });

test('Rehearsal: save, reopen, share only the preview and withdraw reader access', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const writer = driveStore(demo);
  await writer.signIn();
  assert.equal((await writer.grantDrive()).exists, false);
  assert.equal((await writer.save(response)).created, true);
  await writer.signOut();

  const drive = driveStore(demo);
  await drive.signIn();
  assert.equal((await drive.grantDrive()).exists, true);
  assert.deepEqual(await drive.history(), [response]);
  assert.equal((await drive.save(response)).created, false);

  const recipient = demo.recipient, text = reportText(questions, response, new Set(['sleep_hours']));
  const snapshot = await drive.shareSnapshot({ recipient, text });
  assert.equal(demo.readerCopy(snapshot.fileId), text);
  assert.ok(text.includes(questions.find(q => q.id === 'sleep_hours').text));
  assert.ok(!text.includes(questions.find(q => q.id === 'sleep_quality').text));
  assert.ok(!text.includes(response.label));
  await drive.revokeShare(snapshot);
  assert.equal(demo.readerCopy(snapshot.fileId), null);
  assert.deepEqual(await drive.history(), [response]);
  await drive.signOut();
  assert.equal(external.mock.callCount(), 0);
});

test('Rehearsal: no existing data in a fresh page and no service access for other recipients', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected live request'); });
  const demo = createRehearsal(), drive = driveStore(demo);
  await drive.signIn();
  assert.equal((await drive.grantDrive()).exists, false);
  assert.deepEqual(await drive.history(), []);
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response);
  const other = 'other@example.org';
  await assert.rejects(drive.shareSnapshot({ recipient: other, text: 'Synthetic trial' }), {
    code: 'share_failed', status: 403,
  });
  assert.equal(external.mock.callCount(), 0);
});

test('Rehearsal: a wrapped key from the deployed check migrates once to the visit\'s data key, keeping mixed encryption history', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected live request'); });
  const demo = createRehearsal(), writes = [], rows = [];
  const localFetch = demo.driveEnv.fetch;
  demo.driveEnv.fetch = async (url, init) => {
    const result = await localFetch(url, init);
    if (result.ok && init.method === 'POST') {
      const path = new URL(url).pathname;
      writes.push(path);
      if (path.endsWith(':append')) rows.push(...JSON.parse(init.body).values);
    }
    return result;
  };
  const openCheck = async () => {
    const check = new GoogleStore({ clientId: demo.driveClientId }, { questions, env: demo.driveEnv });
    await check.signIn();
    await check.grantDrive();
    return check;
  };
  const [{ person, response: first }, { response: second }] = syntheticUsers(questions, 2, 2026);
  const check = await openCheck();
  const sheetId = check.sheetId;
  const { key, wrapped } = await createUserKey(person.passphrase, check.keyOwner);
  await check.saveKey(wrapped);
  check.useKey(key);
  await check.saveResponse(first);
  await check.signOut();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].slice(4).filter(isEncrypted).length, 4);
  const before = writes.length;

  const visit = driveStore(demo);
  await visit.signIn();
  assert.deepEqual(await visit.grantDrive(), { exists: true, legacy: true });
  await assert.rejects(visit.history(), { code: 'migrate' });
  await assert.rejects(visit.migrate('wrong test passphrase'), { code: 'unlock' });
  assert.deepEqual(await visit.migrate(person.passphrase), [first]);
  assert.deepEqual(writes.slice(before), ['/upload/drive/v3/files']);
  assert.equal((await visit.save(second)).created, true);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].slice(4).filter(isEncrypted).length, 18);
  assert.deepEqual(await visit.history(), [first, second]);
  await visit.signOut();

  // The wrapped key is gone after migration; the same key, now in app data, opens both layouts without a passphrase.
  const reopened = await openCheck();
  assert.equal(reopened.sheetId, sheetId);
  assert.equal(await reopened.loadKey(), null);
  reopened.useKey(await reopened.loadDataKey());
  const history = await reopened.listResponses();
  assert.deepEqual(history.map(r => r.answers), [first.answers, second.answers]);
  assert.ok(history.every(r => !r.locked.length));
  // The original check cannot put a new wrapped key beside the data key.
  await assert.rejects(reopened.saveKey(wrapped), { code: 'invalid_record' });
  assert.equal(network.mock.callCount(), 0);
});

// Round 1, R1-01: after Generate series, Advanced and View spreadsheet refused the rehearsal sheet, because the series
// label was not one the stored sheet accepts.
test('Rehearsal: a generated series can be inspected under Advanced, alongside a saved check', async t => {
  const external = t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const { generateSeries } = await import('../site/js/sample-profiles.mjs');
  const demo = createRehearsal(), drive = driveStore(demo);
  await drive.signIn();
  await drive.grantDrive();
  const series = generateSeries(questions, { from: 2, to: 6, count: 6, every: 1, unit: 'months', now: new Date().toISOString(), seed: 2026 });
  for (const item of series) await drive.save({ ...item, id: crypto.randomUUID() });
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response);
  const snapshot = await drive.inspectStorage();
  assert.equal(snapshot.rows.length, 7);
  assert.equal((await drive.history()).length, 7);
  assert.equal(external.mock.callCount(), 0);
});

// Round 1, R1-02: ratings read "3 1 to 5" on screen and in the reader's copy, with no meaning for either end.
test('Report: a rating reads "out of 5" and names both ends, other answers keep their units', async () => {
  const { formatValue } = await import('../site/js/results.mjs');
  const q = id => questions.find(x => x.id === id);
  assert.equal(formatValue(q('sleep_quality'), 3), '3 out of 5');
  assert.equal(formatValue(q('sleep_hours'), 8), '8 hours');
  assert.equal(formatValue(q('smoking'), false), 'No');
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const answers = { ...response.answers, stress: 2, sleep_hours: 8 };
  const text = reportText(questions, { ...response, answers }, new Set(['stress', 'sleep_hours']));
  assert.ok(text.includes(q('stress').text + '  2 out of 5 (1 = Not at all, 5 = Very)'), text);
  assert.ok(text.includes(q('sleep_hours').text + '  8 hours'), text);
  assert.doesNotMatch(text, /\d 1 to 5/);
});
