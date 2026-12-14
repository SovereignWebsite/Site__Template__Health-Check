// Review HC56. The entry log when its spreadsheet is set up again in another tab or on another device (HC56-2): the
// log follows the pointer by itself, carries over what the new spreadsheet lacks (the queue, what it read or saved,
// and the rows of the spreadsheet it used before), and a second failure is shown with a Retry that follows it again.
// And "Every change" says how many rows were left out (HC56-3). Against the in-memory stand-in for Google; fictional
// data only.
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

async function connected(fake) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
let n = 0;
async function logFor(fake) {
  const drive = await connected(fake);
  const log = createEntryLog({ questions, map, debounceMs: 60000, id: () => 'entry-' + (++n) });
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  return { drive, log };
}
async function save(log) { await log.flush(); await log.settle(); return log.status; }
// Another device sets the entries spreadsheet up again: a new spreadsheet with the same header and title, the
// pointer moved to it, and one entry saved there by that device.
async function setUpAgain(fake, oldId) {
  const newId = 'synthetic-sheet-again-' + (++n);
  fake.sheets.set(newId, [fake.sheets.get(oldId)[0]]);
  fake.titles.set(newId, 'Health check entries');
  pointsAt(fake, newId);
  const other = await logFor(fake);
  other.log.record(rating(7));
  assert.equal((await save(other.log)).state, 'saved');
  return { newId, other };
}

test('a sheet set up again elsewhere: the next save follows it and carries every earlier entry over, once', async () => {
  const fake = fakeGoogle();
  const { log } = await logFor(fake);
  log.record(rating(3));
  log.record(rating(4));
  assert.equal((await save(log)).state, 'saved');
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  // A third tab saves to the earlier spreadsheet too: this log has not read that entry, so only former() has it.
  const third = await logFor(fake);
  third.log.record(rating(2));
  await save(third.log);
  assert.equal(body(fake, oldId).length, 3);
  const { newId, other } = await setUpAgain(fake, oldId);

  log.record(rating(5));
  const s = await save(log);
  assert.equal(s.state, 'saved', 'saved without a reload');
  assert.equal(s.moved, 3, 'the three earlier entries were carried over, the third tab\'s too');
  assert.equal(s.unreadable, 0);
  assert.equal(log.pending, 0);
  assert.equal(body(fake, newId).length, 5, 'the other device\'s entry, the three carried over and the new one');
  assert.equal(body(fake, oldId).length, 3, 'the earlier spreadsheet is left as it was');
  const ids = body(fake, newId).map(r => r[1]);
  assert.equal(new Set(ids).size, ids.length, 'no entry twice');
  assert.equal(log.list().length, 5);
  // Every device now reads the same five.
  await other.log.load();
  assert.deepEqual(other.log.list().map(e => e.id).sort(), log.list().map(e => e.id).sort());
  // Later saves go on as usual.
  log.record(rating(6));
  assert.equal((await save(log)).state, 'saved');
  assert.equal(body(fake, newId).length, 6);
});

test('the earlier spreadsheet unreadable: what the log holds in memory is still carried over, and status says so', async () => {
  const fake = fakeGoogle();
  const { log } = await logFor(fake);
  log.record(rating(3));
  await save(log);
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  const { newId } = await setUpAgain(fake, oldId);
  // The earlier spreadsheet is then changed so that it no longer reads as the entries.
  fake.sheets.set(oldId, [['_row', 'not', 'the', 'entries']]);
  log.record(rating(5));
  const s = await save(log);
  assert.equal(s.state, 'saved');
  assert.equal(s.unreadable, 1, 'one earlier spreadsheet could not be read');
  assert.equal(s.moved, 1, 'the entry read before was carried over from memory');
  assert.equal(body(fake, newId).length, 3);
  const { statusText } = await import('../site/js/entry-view.mjs');
  assert.match(statusText(s, { live: true }), /Some earlier changes are in a spreadsheet that could not be read/);
});

test('following fails too: the error is shown, nothing is lost, and Retry follows the pointer again', async () => {
  const fake = fakeGoogle();
  const { log } = await logFor(fake);
  log.record(rating(3));
  await save(log);
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  const { newId } = await setUpAgain(fake, oldId);
  fake.titles.set(newId, 'Somebody else\'s sheet'); // the new spreadsheet does not pass the title check yet
  log.record(rating(5));
  const failed = await save(log);
  assert.equal(failed.state, 'error');
  assert.equal(log.pending, 1, 'the entry is still queued');
  assert.equal(body(fake, newId).length, 1, 'nothing written');
  fake.titles.set(newId, 'Health check entries');
  await log.retry();
  const s = await log.settle();
  assert.equal(s.state, 'saved');
  assert.equal(log.pending, 0);
  assert.equal(body(fake, newId).length, 3, 'the other device\'s entry, the one carried over and the queued one');
});

test('a load after the sheet was set up again follows it too, and queues what the new spreadsheet lacks', async () => {
  const fake = fakeGoogle();
  const { log } = await logFor(fake);
  log.record(rating(3));
  await save(log);
  const oldId = JSON.parse(pointer(fake).content).spreadsheetId;
  const { newId } = await setUpAgain(fake, oldId);
  const listed = await log.load();
  assert.equal(listed.length, 2, 'the other device\'s entry and this log\'s');
  assert.equal(log.pending, 1, 'this log\'s entry waits to be saved in the new spreadsheet');
  assert.equal(log.status.moved, 1);
  assert.equal((await save(log)).state, 'saved');
  assert.equal(body(fake, newId).length, 2);
});

// A small stand-in for the page's h(): enough for changeLog to build its section, and to read its words.
function h(tag, attrs = {}, ...kids) {
  return { tag, attrs, kids: kids.flat(Infinity), textContent: '', hidden: false, value: '',
    replaceChildren(...k) { this.kids = k.flat(Infinity); }, setAttribute() {} };
}
const words = node => node === false || node === null || node === undefined ? '' : typeof node === 'string' ? node :
  (node.textContent || '') + node.kids.map(words).join(' ');

test('Every change says how many rows of the change log were left out, and nothing when none were (HC56-3)', async () => {
  const { changeLog } = await import('../site/js/entry-view.mjs');
  const base = { entries: [], checks: [], pains: {}, questions, areas: [], live: true };
  assert.match(words(changeLog(null, h, { ...base, skipped: 2 })), /2 older or edited rows in your change log could not be checked and are not shown\./);
  assert.match(words(changeLog(null, h, { ...base, skipped: 1 })), /1 older or edited row in your change log could not be checked and is not shown\./);
  assert.doesNotMatch(words(changeLog(null, h, base)), /could not be checked/);
});
