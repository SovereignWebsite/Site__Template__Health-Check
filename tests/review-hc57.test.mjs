// Review HC57. The entry log following a spreadsheet set up again elsewhere (review HC56-2), where the new spreadsheet
// already holds an entry that would be carried (HC57-1); and a former spreadsheet with rows not sealed as enc3 counted
// as unreadable rather than ignored (HC57-3). Against the in-memory stand-in for Google; fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, readJSON } from './helpers.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';
import { createEntryLog, ENTRY_SHEET, ENTRY_QUESTIONS } from '../site/api/latest/entry-log.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const POINTER = 'health-check.sheet.entries.json';
const pointer = fake => [...fake.files].find(([, f]) => f.name === POINTER)[1];
const pointsAt = (fake, id) => { const p = pointer(fake); p.content = JSON.stringify({ ...JSON.parse(p.content), spreadsheetId: id }); };
const rating = value => ({ kind: 'pain', target: 'right_knee', symptom: 'pain', value, previous: null, source: 'digital-me' });
const body = (fake, id) => fake.sheets.get(id).slice(1);

let n = 0;
async function logFor(fake) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const log = createEntryLog({ questions, map, debounceMs: 60000, id: () => 'hc57-entry-' + (++n) });
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  return { drive, log };
}
async function save(log) { await log.flush(); await log.settle(); return log.status; }
// Another device sets the entries spreadsheet up again: a new spreadsheet with the same header and title, the pointer
// moved to it, and one entry saved there by that device.
async function setUpAgain(fake, oldId) {
  const newId = 'synthetic-sheet-hc57-' + (++n);
  fake.sheets.set(newId, [fake.sheets.get(oldId)[0]]);
  fake.titles.set(newId, 'Health check entries');
  pointsAt(fake, newId);
  const other = await logFor(fake);
  other.log.record(rating(7));
  assert.equal((await save(other.log)).state, 'saved');
  return newId;
}

test('HC57-1: an entry the new spreadsheet already holds is not carried again, from memory or from the former one', async () => {
  const fake = fakeGoogle();
  const one = await logFor(fake);
  one.log.record(rating(3));
  assert.equal((await save(one.log)).state, 'saved');
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  const [carried] = one.log.list();
  // A second tab read the same entry from the earlier spreadsheet.
  const two = await logFor(fake);
  await two.log.load();
  assert.deepEqual(two.log.list().map(e => e.id), [carried.id]);
  const newId = await setUpAgain(fake, oldId);
  // The second tab follows first: it carries the entry over.
  two.log.record(rating(4));
  const first = await save(two.log);
  assert.equal(first.state, 'saved');
  assert.equal(first.moved, 1);
  assert.ok(body(fake, newId).some(r => r[1] === carried.id), 'the new spreadsheet holds the entry now');
  const before = body(fake, newId).length;
  // The first tab follows next: the entry is in its memory and in the former spreadsheet, and already in the new one.
  one.log.record(rating(5));
  const s = await save(one.log);
  assert.equal(s.state, 'saved');
  assert.equal(s.moved, 0, 'nothing to carry: the new spreadsheet already holds it');
  assert.equal(body(fake, newId).length, before + 1, 'only the new entry is added');
  const ids = body(fake, newId).map(r => r[1]);
  assert.equal(new Set(ids).size, ids.length, 'no entry twice');
  assert.equal(ids.filter(id => id === carried.id).length, 1);
});

test('HC57-3: a former spreadsheet with a row not sealed as enc3 counts as unreadable; its sealed rows still go across', async () => {
  const fake = fakeGoogle();
  const one = await logFor(fake);
  one.log.record(rating(3));
  await save(one.log);
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  // Another tab saves two entries to the earlier spreadsheet; this log never reads them, so only former() has them.
  const third = await logFor(fake);
  third.log.record(rating(2));
  third.log.record(rating(1));
  await save(third.log);
  const [, , sealedRow, plainRow] = fake.sheets.get(oldId);
  // One of them is then edited in Drive: a cell in clear, no longer enc3.
  plainRow[plainRow.length - 1] = 'edited in Drive';
  const newId = await setUpAgain(fake, oldId);
  one.log.record(rating(5));
  const s = await save(one.log);
  assert.equal(s.state, 'saved');
  assert.equal(s.unreadable, 1, 'the earlier spreadsheet had a row that could not be read');
  const ids = body(fake, newId).map(r => r[1]);
  assert.ok(ids.includes(sealedRow[1]), 'the sealed row of the earlier spreadsheet was carried over');
  assert.ok(!ids.includes(plainRow[1]), 'the row in clear was not');
  assert.equal(s.moved, 2, 'the entry from memory and the sealed one from the earlier spreadsheet');
});
