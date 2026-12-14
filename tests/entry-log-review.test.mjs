// The entry log after review HC54: a lost reply across a sign-out and a new sign-in, a row saved twice, every cell
// sealed and padded (enc3) with saved_at bound in, older enc2 rows still read, and rows that open but are not valid
// entries left out rather than failing the log. Against the in-memory stand-in for Google; fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, readJSON } from './helpers.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createDataKey, importDataKey, encryptField, sealField, decryptField, CELL_BUCKET } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';
import { createEntryLog, toItem, checkStoredEntry, ENTRY_SHEET, ENTRY_QUESTIONS, EntryLogError } from '../site/api/latest/entry-log.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const entry = (id, value, previous = null) => ({ id, savedAt: '2026-12-14T12:00:00.000Z', label: 'Synthetic test entry', kind: 'pain',
  target: 'right_knee', symptom: 'pain', value, previous, source: 'digital-me', checkId: null });
const entriesSheet = fake => [...fake.titles].find(([, t]) => t === 'Health check entries')?.[0];
// Lose the reply of the next append that reaches Google.
function loseNextAppend(fake) {
  const fetch = fake.env.fetch;
  let lose = true;
  fake.env.fetch = async (url, init) => {
    const res = await fetch(url, init);
    if (lose && String(url).includes(':append') && init?.method === 'POST' && !String(init.body).includes('"_row"')) {
      lose = false; throw new TypeError('network');
    }
    return res;
  };
}
async function connected(fake = fakeGoogle()) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  return { fake, drive };
}

test('a lost reply, then detach, sign-out and a new sign-in: the queued entry is not saved twice, and the log still loads', async () => {
  const { fake, drive } = await connected();
  let n = 0;
  const log = createEntryLog({ questions, map, debounceMs: 0, id: () => `entry-${++n}` });
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 6, previous: null, source: 'digital-me' });
  await log.flush();
  assert.equal(log.status.state, 'saved', JSON.stringify(log.status.error));
  loseNextAppend(fake);
  log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 4, previous: 6, source: 'digital-me' });
  await log.flush();
  assert.equal(log.status.state, 'error');
  assert.equal(fake.sheets.get(entriesSheet(fake)).length, 3, 'the second entry reached Google all the same');

  log.detach();
  await drive.signOut();
  await drive.signIn();
  await drive.grantDrive();
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  await log.settle();
  await log.flush();
  assert.equal(log.status.state, 'saved', JSON.stringify(log.status.error));
  assert.equal(fake.sheets.get(entriesSheet(fake)).length, 3, 'two rows for two entries');
  assert.deepEqual((await log.load()).map(e => e.value), [6, 4]);
});

test('the drive store remembers a lost reply by sheet, not by handle', async () => {
  const { fake, drive } = await connected();
  await drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS).append([toItem(entry('entry-0', 1))]);
  loseNextAppend(fake);
  await assert.rejects(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS).append([toItem(entry('entry-a', 2))]));
  await drive.signOut();
  await drive.signIn();
  await drive.grantDrive();
  const later = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  assert.deepEqual(await later.append([toItem(entry('entry-a', 2)), toItem(entry('entry-b', 3))]), { created: 1 });
  assert.deepEqual((await later.list()).map(i => i.id), ['entry-0', 'entry-a', 'entry-b']);
});

test('a row saved twice reads as one; the same id with other content is still refused', async () => {
  const { fake, drive } = await connected();
  const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  await sheet.append([toItem(entry('entry-a', 2))]);
  // The same row again, as an older version's repeated append left it: a copy of its row in the spreadsheet.
  const rows = fake.sheets.get(entriesSheet(fake));
  rows.push([...rows[1]]);
  assert.deepEqual((await sheet.list()).map(i => i.id), ['entry-a']);
  const log = createEntryLog({ questions, map });
  log.attach(sheet);
  assert.deepEqual((await log.load()).map(e => e.id), ['entry-a']);
  // The same id, other cells (a row sealed for another value): a changed record.
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  await g.signIn(); await g.grantDrive();
  g.useKey(await dataKey(fake));
  await g.openSheet(ENTRY_SHEET, ENTRY_QUESTIONS).append([toItem(entry('entry-a', 9))]);
  await assert.rejects(sheet.list(), e => e.code === 'invalid_record');
});
// The account's data key, as the drive store keeps it in app data.
async function dataKey(fake) {
  const record = [...fake.files.values()].find(f => f.name === 'health-check-data-key.json');
  return importDataKey(JSON.parse(record.content));
}

test('entry cells: every one sealed (enc3), empty ones too, one length whatever the value; saved_at bound in', async () => {
  const { fake, drive } = await connected();
  const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  await sheet.append([toItem(entry('e1', 3)), toItem({ ...entry('e2', null), kind: 'answer', target: questions.find(q => q.type === 'scale').id, symptom: null, source: 'edit' })]);
  const [, ...rows] = fake.sheets.get(entriesSheet(fake));
  const cells = rows.flatMap(r => r.slice(4));
  assert.ok(cells.every(c => /^enc3:/.test(c)), 'no clear empty cell');
  assert.equal(new Set(cells.map(c => c.length)).size, 1, 'an empty cell looks like a value');
  // Padding: 1 and 31 bytes of JSON fill one bucket; 33 fill two.
  const { key } = await createDataKey();
  const ctx = { sheet: 's', responseId: 'r', fieldId: 'f', savedAt: '2026-12-14T12:00:00.000Z' };
  const len = async v => (await sealField(key, ctx, v)).length;
  assert.equal(await len(1), await len('x'.repeat(CELL_BUCKET - 3)));
  assert.ok(await len('x'.repeat(CELL_BUCKET + 1)) > await len(1));
  assert.equal(await decryptField(key, ctx, await sealField(key, ctx, 'x'.repeat(40))), 'x'.repeat(40));
  assert.equal(await decryptField(key, ctx, await sealField(key, ctx, undefined)), null);
  await assert.rejects(decryptField(key, { ...ctx, savedAt: '2026-12-14T12:00:01.000Z' }, await sealField(key, ctx, 1)), e => e.code === 'cell_open_failed');
  // saved_at changed in the sheet: the row no longer opens.
  rows[0][2] = '2026-12-15T12:00:00.000Z';
  await assert.rejects(sheet.list(), e => e.code === 'invalid_record');
});

test('older or edited entry rows (enc2, empty cells clear, saved_at not bound) are left out and reported, never trusted (review HC58-1)', async () => {
  const { fake, drive } = await connected();
  const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  await sheet.append([toItem(entry('new-1', 5, 3))]);
  const id = entriesSheet(fake);
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  await g.signIn(); await g.grantDrive();
  const key = await dataKey(fake);
  const old = toItem({ ...entry('old-1', 3), savedAt: '2026-12-13T12:00:00.000Z' });
  const cells = [];
  for (const q of ENTRY_QUESTIONS) {
    const v = old.answers[q.id];
    cells.push(v === null ? '' : await encryptField(key, { sheet: id, responseId: 'old-1', fieldId: q.id }, v));
  }
  fake.sheets.get(id).splice(1, 0, ['row-old', 'old-1', old.savedAt, old.label, ...cells]);
  const log = createEntryLog({ questions, map });
  log.attach(sheet);
  assert.deepEqual((await log.load()).map(e => [e.id, e.value, e.previous]), [['new-1', 5, 3]]);
  assert.deepEqual(log.skipped.map(s => s.id), ['old-1']);
  // A sealed row with one cell blanked in Drive is left out the same way.
  const rows = fake.sheets.get(id);
  const fresh = rows.findIndex(r => r[1] === 'new-1');
  rows[fresh] = [...rows[fresh]]; rows[fresh][5] = '';
  assert.deepEqual(await log.load(), []);
  assert.deepEqual(log.skipped.map(s => s.id).sort(), ['new-1', 'old-1']);
});

test('a row that opens but is not a valid entry is skipped and reported; one that will not open still fails the load', async () => {
  const { fake, drive } = await connected();
  const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  await sheet.append([
    toItem(entry('good-1', 2)),
    toItem({ ...entry('bad-1', 2), target: 'no_such_area' }),
    toItem({ ...entry('bad-2', 11) }),
    toItem({ ...entry('bad-3', 2), kind: 'answer', target: 'no_such_question', symptom: null }),
    toItem(entry('good-2', 4, 2)),
  ]);
  const log = createEntryLog({ questions, map });
  const seen = [];
  log.onStatus(s => seen.push(s.skipped));
  log.attach(sheet);
  assert.deepEqual((await log.load()).map(e => e.id), ['good-1', 'good-2']);
  assert.deepEqual(log.skipped.map(s => s.id), ['bad-1', 'bad-2', 'bad-3']);
  assert.ok(log.skipped.every(s => typeof s.message === 'string' && s.message));
  assert.equal(log.status.skipped, 3);
  assert.ok(seen.includes(3));
  // Without the body map yet, an area is not checked, but the rating still is.
  const early = createEntryLog({ questions, map: () => null });
  early.attach(sheet);
  assert.deepEqual((await early.load()).map(e => e.id), ['good-1', 'bad-1', 'good-2']);
  assert.throws(() => checkStoredEntry({ id: 'x', savedAt: 'never', kind: 'pain' }), EntryLogError);
  // Tampering (a cell moved to another row) still stops the load.
  const rows = fake.sheets.get(entriesSheet(fake));
  rows[1][5] = rows[5][5];
  await assert.rejects(log.load(), e => e.code === 'invalid_record');
});
