import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createUserKey, isEncrypted } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { reportText } from '../site/js/visit-model.mjs';
import { formatValue } from '../site/api/latest/results.mjs';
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

test('Rehearsal: a wrapped key from the deployed check: its rows are removed with the key, the newer rows kept', async t => {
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
  const [locked] = await visit.history();
  assert.deepEqual([locked.id, locked.older, locked.locked.length], [first.id, true, 4]);
  assert.equal(writes.length, before);
  // A save goes straight through, with a new data key beside the wrapped key.
  assert.equal((await visit.save(second)).created, true);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].slice(4).filter(isEncrypted).length, 18);
  assert.deepEqual((await visit.history()).map(r => [r.id, Boolean(r.older)]), [[first.id, true], [second.id, false]]);
  const mark = writes.length;
  const { removed, rows: left } = await visit.removeOlder();
  assert.equal(removed, 1);
  assert.deepEqual(left, [second]);
  assert.deepEqual(writes.slice(mark), ['/v4/spreadsheets/' + sheetId + ':batchUpdate']);
  await visit.signOut();

  // The older row and the wrapped key are gone; the newer row opens with the data key, without a passphrase.
  const reopened = await openCheck();
  assert.equal(reopened.sheetId, sheetId);
  assert.equal(await reopened.loadKey(), null);
  reopened.useKey(await reopened.loadDataKey());
  const history = await reopened.listResponses();
  assert.deepEqual(history.map(r => r.answers), [second.answers]);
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

// Round 1, R1-02 (screen only): ratings read "3 out of 5" in the visit, while the text written to the shared report
// in Drive stays byte for byte as it was, until Dinis decides what that file says.
test('Report: ratings read "out of 5" on screen; the Drive report text is unchanged', async () => {
  const { formatValue } = await import('../site/api/latest/results.mjs');
  const q = id => questions.find(x => x.id === id);
  assert.equal(formatValue(q('sleep_quality'), 3), '3 out of 5');
  assert.equal(formatValue(q('sleep_hours'), 8), '8 hours');
  assert.equal(formatValue(q('smoking'), false), 'No');
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const answers = { ...response.answers, sleep_hours: 8, sleep_quality: 3, wake_rested: true, meal_pattern: 'mixed',
    stress: 2, mood: 4, energy: 5 };
  const ids = ['sleep_hours', 'sleep_quality', 'wake_rested', 'meal_pattern', 'stress', 'mood', 'energy'];
  assert.equal(reportText(questions, { ...response, answers }, new Set(ids)), [
    'Health check | Synthetic test report',
    'Fictional answers for testing only.',
    '',
    'On a usual night, how many hours do you sleep?  8 hours',
    'How would you rate your sleep quality?  3 1 to 5',
    'Do you usually wake feeling rested?  Yes',
    'How regular are your mealtimes?  Sometimes regular',
    'Over the last two weeks, how stressed have you felt?  2 1 to 5',
    'Over the last two weeks, how would you rate your mood?  4 1 to 5',
    'How would you rate your energy on a usual day?  5 1 to 5',
  ].join('\n'));
});

// Review note: reportValue's answered() guard must not change one byte of the report for any complete response.
test('the shared report text is byte-identical for every complete response, with the answered() guard', () => {
  const before = (response, items) => ['Health check | Synthetic test report', 'Fictional answers for testing only.', '',
    ...items.map(q => q.text + '  ' + (q.type === 'scale' ? `${response.answers[q.id]} ${q.unit}` : formatValue(q, response.answers[q.id])))].join('\n');
  const all = new Set(questions.map(q => q.id));
  const scales = questions.filter(q => q.type === 'scale');
  let compared = 0;
  for (const { response } of syntheticUsers(questions, 60, 7)) {
    for (let value = 1; value <= 5; value++) {
      const r = { ...response, answers: { ...response.answers, ...Object.fromEntries(scales.map(q => [q.id, value])) } };
      assert.equal(reportText(questions, r, all), before(r, questions));
      const one = questions.filter((q, i) => i % 3 === value % 3);
      assert.equal(reportText(questions, r, new Set(one.map(q => q.id))), before(r, one));
      compared += 2;
    }
  }
  assert.equal(compared, 600);
  // A rating left out is not a complete response, so the guard's "no answer" never reaches a report.
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  for (const missing of [undefined, null, '']) {
    assert.throws(() => reportText(questions, { ...response, answers: { ...response.answers, stress: missing } }, new Set(['stress'])), /No complete response/);
  }
});

test('Delete chosen checks: they and their entries for where it hurts go; the others read back unchanged', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const drive = driveStore(demo);
  await drive.signIn(); await drive.grantDrive();
  const users = syntheticUsers(questions, 3, 2026).map(u => u.response);
  for (const r of users) await drive.save(r);
  await drive.savePains({ checkId: users[0].id, savedAt: users[0].savedAt, pains: [{ area: 'right_knee', level: 6, kind: 'pain' }], areaIds: ['right_knee', 'head'] });
  await drive.savePains({ checkId: users[2].id, savedAt: users[2].savedAt, pains: [{ area: 'head', level: 3, kind: 'pain' }], areaIds: ['right_knee', 'head'] });
  assert.equal(Object.keys(await drive.pains()).length, 2);
  const { removed, rows } = await drive.removeChecks([users[0].id, users[1].id]);
  assert.equal(removed, 2);
  assert.deepEqual(rows, [users[2]]);
  assert.deepEqual(Object.keys(await drive.pains()), [users[2].id]);
  await assert.rejects(drive.removeChecks([users[0].id]), e => e.code === 'unknown_check');
  await assert.rejects(drive.removeChecks([]), e => e.code === 'unknown_check');
  // A delete that stops part way says to try again (review note on c3c88d9).
  const real = demo.driveEnv.fetch;
  const stop = t.mock.method(demo.driveEnv, 'fetch', async (url, init) => String(url).includes(':batchUpdate') ? new Response('{}', { status: 500 }) : real(url, init));
  await drive.save(users[0]);
  await assert.rejects(drive.removeChecks([users[0].id]), e => e.code === 'delete_stopped' && /try Delete again/.test(e.message));
  stop.mock.restore();
  assert.equal((await drive.removeChecks([users[0].id])).removed, 1);
  assert.deepEqual(await drive.history(), [users[2]]);
});

test('Where it hurts: on save, only the numbers an area offers (B18, v0.9; was the kinds, review nit on 3bb2bb7)', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('A rehearsal must stay offline'); });
  const demo = createRehearsal();
  const drive = driveStore(demo);
  await drive.signIn(); await drive.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await drive.save(response);
  const ranges = { heart: { min: 7, max: 10 }, right_knee: { min: 0, max: 10 } };
  await assert.rejects(drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [{ area: 'heart', level: 4 }], areaIds: ['heart', 'right_knee'], ranges }), e => e.code === 'invalid_pain');
  // A kind given is not used: the kind written is the band of the level (6: stiffness).
  const ok = await drive.savePains({ checkId: response.id, savedAt: response.savedAt, pains: [{ area: 'heart', level: 8 }, { area: 'right_knee', level: 6, kind: 'weak' }], areaIds: ['heart', 'right_knee'], ranges });
  assert.equal(ok.created, 2);
  assert.deepEqual(ok.pains, [{ area: 'heart', level: 8, kind: 'pain' }, { area: 'right_knee', level: 6, kind: 'stiff' }]);
});
