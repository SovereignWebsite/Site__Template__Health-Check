// The entry log (B14): every change saved as an append-only, encrypted entry, against the in-memory stand-in for Google
// (helpers.mjs fakeGoogle), the drive store's sheet(), DemoStore and the rehearsal's memory sheet. Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, readJSON } from './helpers.mjs';
import { DemoStore } from '../site/api/latest/store.mjs';
import { createDataKey, isEncrypted } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';
import {
  createEntryLog, validateEntry, latest, fromCheck, memorySheet, toItem, fromItem,
  ENTRY_SHEET, ENTRY_QUESTIONS, ENTRY_COLUMNS, EntryLogError,
} from '../site/api/latest/entry-log.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

// A clock and timers the test moves by hand.
function clock(start = Date.parse('2026-12-14T12:00:00.000Z')) {
  let t = start, next = 1;
  const due = new Map();
  const timers = {
    setTimeout(fn, ms) { const id = next++; due.set(id, { at: t + ms, fn }); return id; },
    clearTimeout(id) { due.delete(id); },
  };
  async function advance(ms) {
    t += ms;
    for (;;) {
      const ready = [...due].filter(([, d]) => d.at <= t).sort((a, b) => a[1].at - b[1].at);
      if (!ready.length) break;
      for (const [id, d] of ready) { due.delete(id); d.fn(); }
      for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
    }
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  }
  return { now: () => new Date(t), timers, advance, pending: () => due.size };
}
let n = 0;
const ids = () => 'entry-' + (++n);
const scale = questions.find(q => q.type === 'scale');
const number = questions.find(q => q.type === 'number');

// A sheet that records each append and can be made to fail or wait.
function spySheet() {
  const calls = [], rows = [];
  let failNext = null, gate = null;
  return {
    calls, rows,
    failWith(err) { failNext = err; },
    hold() { let open; gate = new Promise(r => { open = r; }); return () => { gate = null; open(); }; },
    async append(items) {
      calls.push(items.map(i => i.id));
      if (gate) await gate;
      if (failNext) { const e = failNext; failNext = null; throw e; }
      rows.push(...items);
      return { created: items.length };
    },
    async list() { return rows.slice(); },
  };
}

test('entries are checked against the questions and the body map', () => {
  const ctx = { questions, map };
  assert.deepEqual(validateEntry({ kind: 'answer', target: scale.id, value: scale.max, previous: null, source: 'edit' }, ctx),
    { kind: 'answer', target: scale.id, symptom: null, value: scale.max, previous: null, source: 'edit', checkId: null });
  assert.equal(validateEntry({ kind: 'pain', target: 'right_knee', symptom: 'stiff', value: 0, source: 'digital-me' }, ctx).value, 0);
  const bad = entry => assert.throws(() => validateEntry(entry, ctx), e => e instanceof EntryLogError && e.code === 'invalid_entry');
  bad({ kind: 'note', target: scale.id, value: 1, source: 'edit' });
  bad({ kind: 'answer', target: 'no_such_question', value: 1, source: 'edit' });
  bad({ kind: 'answer', target: scale.id, value: scale.max + 1, source: 'edit' });
  bad({ kind: 'answer', target: number.id, value: number.min, previous: number.max + 1, source: 'edit' });
  bad({ kind: 'answer', target: scale.id, value: 1, source: 'somewhere' });
  bad({ kind: 'answer', target: scale.id, value: 1, source: 'check' }); // a check entry names its check
  bad({ kind: 'pain', target: 'nowhere', symptom: 'pain', value: 1, source: 'digital-me' });
  bad({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 11, source: 'digital-me' });
  bad({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 2.5, source: 'digital-me' });
  // B18 (v0.9): only the numbers the area offers (rangeFor): an organ uses 7 to 10, pain only.
  const organ = map.areas.find(a => a.group === 'organ');
  assert.deepEqual(organ.range, [7, 10], 'an organ uses pain only');
  bad({ kind: 'pain', target: organ.id, value: 3, source: 'digital-me' });
  bad({ kind: 'pain', target: 'right_knee', symptom: 'itch', value: 3, source: 'digital-me' });
  assert.equal(validateEntry({ kind: 'pain', target: organ.id, value: 7, source: 'digital-me' }, ctx).symptom, 'pain');
  // The symptom is the band of the value, whatever is given: 0 to 2 weakness, 3 to 6 stiffness, 7 to 10 pain.
  for (const [value, band] of [[0, 'weak'], [2, 'weak'], [3, 'stiff'], [6, 'stiff'], [7, 'pain'], [10, 'pain']]) {
    assert.equal(validateEntry({ kind: 'pain', target: 'right_knee', symptom: 'pain', value, source: 'digital-me' }, ctx).symptom, band, String(value));
  }
  // A cleared rating takes the band of the value before; an undo may put back an older value outside the range, when
  // a real earlier entry of that area had it (review HC76-3; more in review-hc76.test.mjs).
  assert.equal(validateEntry({ kind: 'pain', target: 'right_knee', value: null, previous: 4, source: 'digital-me' }, ctx).symptom, 'stiff');
  const earlier = [{ kind: 'pain', target: organ.id, value: 8, previous: 3, source: 'digital-me' }];
  assert.equal(validateEntry({ kind: 'pain', target: organ.id, value: 3, previous: 8, source: 'undo' }, { ...ctx, earlier }).symptom, 'stiff');
  bad({ kind: 'pain', target: organ.id, value: 3, previous: 8, source: 'undo' });
  bad({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 3, source: 'digital-me', checkId: 'not an id' });
});

test('a burst of taps is one append of several rows after the pause; never two appends in flight', async () => {
  const c = clock(), sheet = spySheet();
  const log = createEntryLog({ sheet, questions, map, now: c.now, timers: c.timers, id: ids });
  log.attach(sheet);
  const seen = [];
  log.onStatus(s => seen.push(s.state));
  for (const v of [3, 5, 6]) {
    log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: v, previous: null, source: 'digital-me' });
    await c.advance(300);
  }
  assert.equal(sheet.calls.length, 0, 'nothing yet: each tap restarts the pause');
  assert.equal(log.status.state, 'saving');
  await c.advance(800);
  assert.equal(sheet.calls.length, 1);
  assert.equal(sheet.calls[0].length, 3, 'one append, three rows');
  assert.equal(log.status.state, 'saved');
  assert.equal(log.status.at, c.now().toISOString());
  assert.ok(seen.includes('saving') && seen.at(-1) === 'saved');

  // While an append waits for Google, more taps queue; the next append starts only after it.
  const open = sheet.hold();
  log.record({ kind: 'answer', target: scale.id, value: 2, previous: null, source: 'edit' });
  await c.advance(800);
  assert.equal(sheet.calls.length, 2);
  log.record({ kind: 'answer', target: scale.id, value: 3, previous: 2, source: 'edit' });
  await c.advance(800);
  assert.equal(sheet.calls.length, 2, 'the second append waits for the first');
  assert.equal(log.flushing, true);
  open();
  await c.advance(0);
  await c.advance(800);
  assert.equal(sheet.calls.length, 3);
  assert.deepEqual(sheet.calls.map(c => c.length), [3, 1, 1]);
  assert.equal(log.pending, 0);
  assert.equal(log.list().length, 5);
});

test('a failed append keeps its entries and is tried again only on retry or the next change', async () => {
  const c = clock(), sheet = spySheet();
  const log = createEntryLog({ questions, map, now: c.now, timers: c.timers, id: ids });
  log.attach(sheet);
  sheet.failWith(Object.assign(Error('Google could not confirm this operation.'), { code: 'request' }));
  log.record({ kind: 'pain', target: 'left_knee', symptom: 'pain', value: 4, previous: null, source: 'digital-me' });
  await c.advance(800);
  assert.equal(log.status.state, 'error');
  assert.equal(log.status.error.code, 'request');
  assert.equal(log.pending, 1);
  await c.advance(60_000);
  assert.equal(sheet.calls.length, 1, 'no retry on its own');
  // The next change sends both.
  log.record({ kind: 'pain', target: 'left_knee', symptom: 'pain', value: 5, previous: 4, source: 'digital-me' });
  await c.advance(800);
  assert.equal(sheet.calls.length, 2);
  assert.equal(sheet.calls[1].length, 2);
  assert.equal(log.status.state, 'saved');
  // Or the person's retry, at once.
  sheet.failWith(Object.assign(Error('x'), { code: 'request' }));
  log.record({ kind: 'pain', target: 'left_knee', symptom: 'pain', value: 6, previous: 5, source: 'digital-me' });
  await c.advance(800);
  assert.equal(log.status.state, 'error');
  await log.retry();
  assert.equal(log.status.state, 'saved');
  assert.equal(sheet.rows.length, 3);
  // Another Google operation running ("busy") is not a failure: it waits for the next pause.
  sheet.failWith(Object.assign(Error('busy'), { code: 'busy' }));
  log.record({ kind: 'pain', target: 'left_knee', symptom: 'pain', value: 7, previous: 6, source: 'digital-me' });
  await c.advance(800);
  assert.equal(log.status.state, 'saving');
  await c.advance(800);
  assert.equal(log.status.state, 'saved');
  assert.equal(sheet.rows.length, 4);
});

test('before a sheet is attached, taps stay in memory and are saved once one is', async () => {
  const c = clock(), sheet = spySheet();
  const log = createEntryLog({ questions, map: () => map, now: c.now, timers: c.timers, id: ids });
  log.record({ kind: 'pain', target: 'lower_back', symptom: 'pain', value: 6, previous: null, source: 'digital-me' });
  assert.equal(log.status.state, 'local');
  assert.equal(log.list().length, 1);
  await c.advance(5000);
  log.attach(sheet);
  await c.advance(0);
  assert.equal(sheet.rows.length, 1);
  assert.equal(log.status.state, 'saved');
  log.detach();
  assert.equal(log.status.state, 'idle');
  log.reset();
  assert.deepEqual(log.list(), []);
});

test('latest() folds entries, newest wins and a cleared rating goes; fromCheck() reads an older check as entries', () => {
  const at = m => `2026-12-14T12:0${m}:00.000Z`;
  const check = { id: 'check-1', savedAt: at(0), answers: { [scale.id]: 2, [number.id]: number.min } };
  const entries = [
    ...fromCheck(check, [{ area: 'right_knee', kind: 'pain', level: 5 }]),
    { savedAt: at(2), kind: 'answer', target: scale.id, value: 4, source: 'edit' },
    { savedAt: at(1), kind: 'answer', target: scale.id, value: 3, source: 'edit' },
    { savedAt: at(3), kind: 'pain', target: 'right_knee', symptom: 'pain', value: null, source: 'digital-me' },
    { savedAt: at(4), kind: 'pain', target: 'right_knee', symptom: 'stiff', value: 1, source: 'digital-me' },
  ];
  // One rating per area (B18): the newest, whatever its symptom; its kind is the band of its level (1: weakness).
  const now = latest(entries);
  assert.deepEqual(now.answers[scale.id], { value: 4, at: at(2), source: 'edit' });
  assert.equal(now.answers[number.id].value, number.min);
  assert.equal(now.answers[number.id].source, 'check');
  assert.deepEqual(now.pains, [{ area: 'right_knee', kind: 'weak', level: 1, at: at(4), source: 'digital-me' }]);
  const derived = fromCheck(check);
  assert.ok(derived.every(e => e.derived && e.checkId === 'check-1' && e.source === 'check'));
});

test('the entries sheet in Drive: columns, every cell encrypted, one append per burst, read back after a reload', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const c = clock();
  const log = createEntryLog({ questions, map, now: c.now, timers: c.timers, id: () => crypto.randomUUID() });
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 6, previous: null, source: 'digital-me' });
  log.record({ kind: 'pain', target: 'right_knee', symptom: 'pain', value: 4, previous: 6, source: 'digital-me' });
  log.record({ kind: 'answer', target: scale.id, value: scale.min, previous: null, source: 'edit' });
  await c.advance(800);
  await log.settle();
  assert.equal(log.status.state, 'saved', JSON.stringify(log.status.error));
  const title = [...fake.titles].find(([, t]) => t === 'Health check entries');
  assert.ok(title, 'a spreadsheet named for the entries');
  const [header, ...rows] = fake.sheets.get(title[0]);
  assert.deepEqual(header, ['_row', ...ENTRY_COLUMNS]);
  assert.deepEqual(ENTRY_COLUMNS, ['response_id', 'saved_at', 'label', 'kind', 'target', 'symptom', 'value', 'previous', 'source', 'check_id']);
  assert.equal(rows.length, 3);
  const appends = fake.log.fetches.filter(f => f.method === 'POST' && f.url.includes(title[0]) && f.url.includes(':append'));
  // The header when the sheet is made, then one append of three rows for the burst.
  assert.equal(appends.length, 2);
  assert.equal(JSON.parse(appends[1].body).values.length, 3, 'one append for the burst');
  for (const row of rows) {
    for (const cell of row.slice(4)) assert.match(cell, /^enc3:/, 'every value encrypted, an empty one too (review HC54-3)');
    for (const clear of ['right_knee', 'pain', 'digital-me', 6, '6']) assert.ok(!row.slice(4).includes(clear), 'nothing in clear');
    assert.equal(row[3], 'Synthetic test entry');
  }
  // No value (no symptom for an answer, no value before the first rating) looks like any other cell: every cell of
  // every row has the same length, padded to one bucket.
  const lengths = new Set(rows.flatMap(row => row.slice(4).map(cell => cell.length)));
  assert.equal(lengths.size, 1, 'one cell length: ' + [...lengths]);

  // A reload: a new session reads them back, oldest first, and folds the latest values.
  const again = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await again.signIn();
  await again.grantDrive();
  const log2 = createEntryLog({ questions, map });
  log2.attach(again.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  const back = await log2.load();
  assert.deepEqual(back.map(e => e.value), [6, 4, scale.min]);
  assert.deepEqual(back.map(e => e.previous), [null, 6, null]);
  assert.equal(latest(back).pains[0].level, 4);
  assert.equal(back[0].symptom, 'stiff', 'a rating of 6 is saved with its band');
  assert.equal(back[2].symptom, null);
});

test('the drive store append: a lost reply is not saved twice, and an entry id is never reused for other values', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  const entry = { id: 'entry-a', savedAt: '2026-12-14T12:00:00.000Z', label: 'Synthetic test entry', kind: 'pain', target: 'right_knee',
    symptom: 'pain', value: 3, previous: null, source: 'digital-me', checkId: null };
  await sheet.append([toItem({ ...entry, id: 'entry-0' })]); // makes the spreadsheet
  // The next append reaches Google, but its reply is lost.
  const fetch = fake.env.fetch;
  let lose = true;
  fake.env.fetch = async (url, init) => {
    const res = await fetch(url, init);
    if (lose && String(url).includes(':append')) { lose = false; throw new TypeError('network'); }
    return res;
  };
  await assert.rejects(sheet.append([toItem(entry)]));
  assert.deepEqual(await sheet.append([toItem(entry), toItem({ ...entry, id: 'entry-b', value: 4, previous: 3 })]), { created: 1 });
  assert.deepEqual((await sheet.list()).map(i => i.id), ['entry-0', 'entry-a', 'entry-b']);
  // Without a failure in between, no read before the append.
  const reads = () => fake.log.fetches.filter(f => f.method === 'GET' && f.url.includes('/values/data?')).length;
  const before = reads();
  await sheet.append([toItem({ ...entry, id: 'entry-c', value: 5, previous: 4 })]);
  assert.equal(reads(), before);
  // Rows are still checked: a required column may not be empty, a value must be given for every column.
  await assert.rejects(sheet.append([{ ...toItem(entry), id: 'entry-d', answers: { ...toItem(entry).answers, kind: null } }]), e => e.code === 'invalid_response');
  const { check_id, ...short } = toItem(entry).answers;
  await assert.rejects(sheet.append([{ ...toItem(entry), id: 'entry-e', answers: short }]), e => e.code === 'invalid_response');
  assert.equal(check_id, null);
  // v0.4: a row read back has observedAt, its saved_at for every entry but a measurement.
  assert.deepEqual(fromItem(toItem(entry)), { ...entry, observedAt: entry.savedAt });
});

test('the DemoStore twin appends several encrypted rows at once', async () => {
  const demo = new DemoStore({ questions });
  await demo.signIn();
  await demo.grantDrive();
  demo.useKey((await createDataKey()).key);
  const sheet = demo.openSheet(ENTRY_SHEET, ENTRY_QUESTIONS);
  const item = (id, value) => toItem({ id, savedAt: '2026-12-14T12:00:00.000Z', label: 'Synthetic test entry', kind: 'pain',
    target: 'right_knee', symptom: 'pain', value, previous: null, source: 'digital-me', checkId: null });
  const result = await sheet.append([item('e1', 1), item('e2', 2)]);
  assert.equal(result.updatedRange, 'entries: 2 rows appended');
  const t = demo.extraSheets.get(ENTRY_SHEET);
  assert.equal(t.values.length, 3);
  assert.deepEqual((await sheet.list()).map(r => r.answers.value), [1, 2]);
  await assert.rejects(sheet.append([item('e3', 3), item('e3', 3)]), e => e.code === 'invalid_response');
});

test('the rehearsal keeps its entries in a memory sheet, marked as memory, and gone with the page', async () => {
  const c = clock();
  const sheet = memorySheet({ timers: c.timers, delayMs: 150 });
  const log = createEntryLog({ questions, map, now: c.now, timers: c.timers, id: ids });
  log.attach(sheet);
  log.record({ kind: 'pain', target: 'right_knee', symptom: 'weak', value: 2, previous: null, source: 'digital-me' });
  await c.advance(800);
  assert.equal(log.status.state, 'saving');
  await c.advance(150);
  assert.equal(log.status.state, 'saved');
  assert.equal(log.status.memory, true);
  assert.equal((await sheet.list()).length, 1);
});
