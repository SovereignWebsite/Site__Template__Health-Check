// Review HC62 (B10, your own questions): every save reads the questions file again and merges this page's changes on
// top, with Drive's modifiedTime checked before the write (HC62-1); answers to your own questions never drop out of the
// change log, after a failed load or a start again from the template (HC62-2); the privacy page says plainly that the
// file can hold health information (HC62-3); exact grid arithmetic, no invisible or direction-changing characters, and
// the size cap in UTF-8 bytes (HC62-4). Two devices are two drive stores on one fake Google. Fictional data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, readJSON, fakeGoogle, root } from './helpers.mjs';
import { validateOverrides, createQuestionOverrides, memoryOverrides, MAX_ADDED, MAX_BYTES, jsonBytes } from '../site/api/latest/question-overrides.mjs';
import { createEntryLog, memorySheet, checkStoredEntry } from '../site/api/latest/entry-log.mjs';
import { DemoStore } from '../site/api/latest/store.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';

const map = readJSON('site/api/latest/data/body-map.json');
const STAIRS = { text: 'Flights of stairs today? (fictional test)', type: 'number', min: 0, max: 50, step: 1, unit: 'flights' };
const FILE = 'health-check.questions.json';
const check = d => validateOverrides(d, { questions, map });

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

// One device: a drive store signed in to the shared fake Google, and a questions controller attached as the visit does.
async function device(fake) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach({ read: () => drive.questionOverrides(), readVersioned: () => drive.questionOverrides({ withVersion: true }),
    write: (doc, options) => drive.saveQuestionOverrides(doc, options) });
  await own.load();
  return { drive, own };
}
const saved = fake => JSON.parse([...fake.files.values()].find(f => f.name === FILE).content);

test('HC62-1: a device loaded earlier hides a question; the question another device added is kept, and so are its entries', async () => {
  const fake = fakeGoogle();
  const a = await device(fake), b = await device(fake); // both read the file before either changed it
  const id = a.own.add(STAIRS);
  await a.own.settle();
  assert.equal(a.own.status.state, 'saved');
  b.own.hide('energy');
  await b.own.settle();
  assert.equal(b.own.status.state, 'saved');
  const file = saved(fake);
  assert.deepEqual(file.added.map(q => q.id), [id], 'A\'s question is still in the file');
  assert.deepEqual(file.hidden, ['energy']);
  assert.equal([...fake.files.values()].filter(f => f.name === FILE).length, 1, 'one file, replaced in place');
  // B now shows A's question too (what was saved becomes B's document), and A, on its next change, B's hidden one.
  assert.ok(b.own.effective().all.some(q => q.id === id));
  a.own.change('sleep_hours', { min: 4, max: 12 });
  await a.own.settle();
  assert.deepEqual(saved(fake).hidden, ['energy']);
  assert.deepEqual(saved(fake).changed, { sleep_hours: { min: 4, max: 12 } });
  assert.deepEqual(a.own.document.hidden, ['energy']);

  // An answer to A's question, saved in the change log, reads back on B through B's history.
  const sheet = memorySheet({ delayMs: 0 });
  const logA = createEntryLog({ questions: () => a.own.effective().all, history: () => a.own.effective().history, map, debounceMs: 0 });
  logA.attach(sheet);
  logA.record({ kind: 'answer', target: id, value: 7, source: 'edit' });
  await logA.flush();
  const logB = createEntryLog({ questions: () => b.own.effective().all, history: () => b.own.effective().history, map });
  logB.attach(sheet);
  await logB.load();
  assert.deepEqual(logB.skipped, []);
  assert.equal(logB.list()[0].target, id);
});

test('HC62-1: a change is a delta: a template change made elsewhere keeps its other fields; hide and show merge per id', async () => {
  const fake = fakeGoogle();
  const a = await device(fake), b = await device(fake);
  a.own.change('sleep_hours', { text: 'Hours of sleep on a usual night? (fictional)' });
  a.own.hide('mood');
  await a.own.settle();
  b.own.change('sleep_hours', { max: 12 });
  b.own.hide('stress');
  await b.own.settle();
  const file = saved(fake);
  assert.deepEqual(file.changed.sleep_hours, { text: 'Hours of sleep on a usual night? (fictional)', max: 12 });
  assert.deepEqual(new Set(file.hidden), new Set(['mood', 'stress']));
  a.own.show('mood');
  await a.own.settle();
  assert.deepEqual(saved(fake).hidden, ['stress'], 'A shows mood; B\'s hidden stress stays');
});

test('HC62-1: the same question of your own changed on two devices: the second is refused with a plain message, nothing written over', async () => {
  const fake = fakeGoogle();
  const a = await device(fake);
  const id = a.own.add(STAIRS);
  await a.own.settle();
  const b = await device(fake);
  a.own.update(id, { ...STAIRS, text: 'Flights of stairs climbed today? (fictional)' });
  await a.own.settle();
  b.own.update(id, { ...STAIRS, text: 'Stairs today, in flights? (fictional)' });
  await b.own.settle();
  assert.equal(b.own.status.state, 'error');
  assert.equal(b.own.status.error.code, 'changed_elsewhere');
  assert.match(b.own.status.error.message, /changed in another tab or on another device.*Reload the page/);
  assert.equal(saved(fake).added[0].text, 'Flights of stairs climbed today? (fictional)');
  // A device that changes it again from what it read: fine.
  a.own.update(id, { ...STAIRS, text: 'Stairs climbed today? (fictional)' });
  await a.own.settle();
  assert.equal(a.own.status.state, 'saved');
  assert.equal(saved(fake).added[0].text, 'Stairs climbed today? (fictional)');
});

test('HC62-1: a question of your own is never dropped, even when an older version writes the whole file over it', async () => {
  const fake = fakeGoogle();
  const a = await device(fake);
  const id = a.own.add(STAIRS);
  await a.own.settle();
  // An older tab (no merge) replaces the whole file.
  const old = await device(fake);
  await old.drive.saveQuestionOverrides({ version: 1, hidden: ['energy'], changed: {}, added: [] });
  a.own.hide('mood');
  await a.own.settle();
  const file = saved(fake);
  assert.deepEqual(file.added.map(q => q.id), [id], 'put back');
  assert.deepEqual(new Set(file.hidden), new Set(['energy', 'mood']));
});

test('HC62-1: Drive\'s modifiedTime: a write is refused when the file changed after the read, and the save reads, merges and writes again', async () => {
  const fake = fakeGoogle();
  const a = await device(fake), b = await device(fake);
  const first = await a.drive.questionOverrides({ withVersion: true });
  assert.deepEqual(first, { doc: null, version: null });
  await a.drive.saveQuestionOverrides(check({ version: 1, hidden: ['mood'] }), { expect: null });
  const read = await a.drive.questionOverrides({ withVersion: true });
  assert.match(read.version, /^2026-12-14T10:00:00\.\d{3}Z$/);
  // Written elsewhere: the version read is not the file's any more.
  await b.drive.saveQuestionOverrides(check({ version: 1, hidden: ['energy'] }));
  await assert.rejects(a.drive.saveQuestionOverrides(check({ version: 1, hidden: ['stress'] }), { expect: read.version }), e => e.code === 'changed');
  await assert.rejects(a.drive.saveQuestionOverrides(check({ version: 1 }), { expect: null }), e => e.code === 'changed', 'a file where there was none');
  assert.deepEqual(saved(fake).hidden, ['energy']);

  // The controller: another device writes between this save's read and its write, once. The write is refused, and the
  // read, merge and write are made again, so both changes are kept.
  let raced = false;
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach({ read: () => a.drive.questionOverrides(),
    readVersioned: async () => {
      const r = await a.drive.questionOverrides({ withVersion: true });
      if (!raced) { raced = true; await b.drive.saveQuestionOverrides(check({ ...r.doc, hidden: ['energy', 'stress'] })); }
      return r;
    },
    write: (doc, options) => a.drive.saveQuestionOverrides(doc, options) });
  await own.load();
  own.hide('mood');
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.deepEqual(new Set(saved(fake).hidden), new Set(['energy', 'stress', 'mood']));

  // The rehearsal's memory file and the DemoStore check versions the same way.
  const mem = memoryOverrides({ delayMs: 0 });
  const r0 = await mem.readVersioned();
  await mem.write(check({ version: 1 }), { expect: r0.version });
  await assert.rejects(mem.write(check({ version: 1 }), { expect: r0.version }), e => e.code === 'changed');
  const demo = new DemoStore({ questions });
  await demo.signIn(); await demo.grantDrive();
  const d0 = await demo.readQuestionOverrides({ withVersion: true });
  await demo.writeQuestionOverrides(check({ version: 1 }), { expect: d0.version });
  await assert.rejects(demo.writeQuestionOverrides(check({ version: 1 }), { expect: d0.version }), e => e.code === 'changed');
});

test('HC62-2: start again from the template keeps every question of your own, hidden, so its answers still read', async () => {
  const good = check({ version: 1, added: [{ ...STAIRS, id: 'my-stairs' }] }).added[0];
  let file = { version: 1, hidden: ['gone_question'], added: [good, { id: 'not-mine', text: 'x', type: 'number' }] };
  const writes = [];
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach({ read: async () => file, write: async d => { writes.push(d); file = d; } });
  await own.load();
  assert.equal(own.unreadable, true);
  assert.ok(own.effective().history.some(q => q.id === 'my-stairs' && q.recorded), 'salvaged into the history');
  own.startOver();
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.deepEqual(writes.at(-1).added.map(q => q.id), ['my-stairs']);
  assert.deepEqual(writes.at(-1).hidden, ['my-stairs']);
  assert.deepEqual(writes.at(-1).changed, {});
  assert.ok(own.effective().history.some(q => q.id === 'my-stairs'));
  assert.ok(!own.effective().questions.some(q => q.id === 'my-stairs'), 'not asked');

  // A readable file: start again keeps the questions of your own too, hidden, and drops the template changes.
  const mem = memoryOverrides({ delayMs: 0 });
  const other = createQuestionOverrides({ questions, map, debounceMs: 0 });
  other.attach(mem);
  const id = other.add(STAIRS);
  other.change('sleep_hours', { max: 12 });
  await other.settle();
  other.startOver();
  await other.settle();
  const after = await mem.read();
  assert.deepEqual(after.added.map(q => q.id), [id]);
  assert.deepEqual(after.hidden, [id]);
  assert.deepEqual(after.changed, {});
});

test('HC62-2: when the questions file cannot be read, answers to your own questions are read leniently, named, and read again on load', async () => {
  // A stored entry for an own question the history does not hold: kept, by kind only.
  const stored = { id: 'e-1', savedAt: '2026-12-14T09:00:00.000Z', kind: 'answer', target: 'my-knee-stairs', symptom: null, value: 7, previous: null, source: 'edit', checkId: null };
  checkStoredEntry(stored, { questions, map });
  checkStoredEntry({ ...stored, value: 'mixed' }, { questions, map });
  assert.throws(() => checkStoredEntry({ ...stored, value: { x: 1 } }, { questions, map }), /not one this question accepts/);
  assert.throws(() => checkStoredEntry({ ...stored, target: 'knee_stairs' }, { questions, map }), /No question has the id/, 'only own ids are lenient');

  // The visit's flow: the log written while the question was known, then read on a device whose file failed to load.
  const mem = memoryOverrides({ delayMs: 0 });
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach(mem);
  const id = own.add(STAIRS);
  await own.settle();
  const sheet = memorySheet({ delayMs: 0 });
  const log = createEntryLog({ questions: () => own.effective().all, history: () => own.effective().history, map, debounceMs: 0 });
  log.attach(sheet);
  log.record({ kind: 'answer', target: id, value: 12, source: 'edit' });
  await log.flush();
  const failing = createQuestionOverrides({ questions, map, debounceMs: 0 });
  failing.attach({ read: async () => { throw Object.assign(new Error('Google could not confirm this operation.'), { code: 'request' }); }, write: async () => {} });
  await assert.rejects(failing.load());
  const reader = createEntryLog({ questions: () => failing.effective().all, history: () => failing.effective().history, map });
  reader.attach(sheet);
  await reader.load();
  assert.deepEqual(reader.skipped, []);
  assert.equal(reader.list()[0].value, 12);
  const { changeLog } = await import('../site/js/entry-view.mjs');
  const text = words(changeLog(null, h, { entries: reader.list(), checks: [], pains: {}, questions: failing.effective().all, areas: [], live: true }));
  assert.match(text, new RegExp('Your own question \\(' + id + '\\)'));
  assert.match(text, /set to\s+12/);

  // reparse(): a row left out because its question was not known is read again once it is.
  let known = questions.filter(q => q.id !== 'mood');
  const plain = memorySheet({ delayMs: 0 });
  const writer = createEntryLog({ questions, map, debounceMs: 0 });
  writer.attach(plain);
  writer.record({ kind: 'answer', target: 'mood', value: 4, source: 'edit' });
  await writer.flush();
  const later = createEntryLog({ questions: () => known, map });
  later.attach(plain);
  await later.load();
  assert.equal(later.skipped.length, 1);
  assert.equal(later.list().length, 0);
  known = questions;
  later.reparse();
  assert.equal(later.skipped.length, 0);
  assert.equal(later.list()[0].target, 'mood');
  assert.equal(later.status.skipped, 0);
});

test('HC62-2: a question of your own stays in the history after a load of a file that lost it', async () => {
  let file = null;
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach({ read: async () => file, write: async d => { file = d; } });
  await own.load();
  const id = own.add(STAIRS);
  await own.settle();
  file = { version: 1, hidden: [], changed: {}, added: [] }; // written over elsewhere
  await own.load();
  assert.ok(!own.effective().all.some(q => q.id === id));
  assert.ok(own.effective().history.some(q => q.id === id && q.recorded));
  own.reset();
  assert.ok(!own.effective().history.some(q => q.id === id), 'End session forgets it');
});

test('HC62-3: the privacy page no longer says the questions file never holds health information', () => {
  const page = readFileSync(new URL('site/privacy/index.html', root), 'utf8');
  const para = page.split('\n').find(l => l.includes('health-check.questions.json'));
  assert.doesNotMatch(para, /never an answer\)/);
  assert.match(para, /can itself say something about your health/);
  assert.match(para, /unencrypted/);
});

test('HC62-4: exact grid arithmetic, no tolerance', () => {
  const add = q => check({ version: 1, added: [{ id: 'my-x', text: 'A fictional measure', type: 'number', unit: '', ...q }] });
  add({ min: 0, max: 0.3, step: 0.1 });
  add({ min: 0.1, max: 0.7, step: 0.2 });
  add({ min: -1.5, max: 1.5, step: 0.001 });
  assert.throws(() => add({ min: 0, max: 0.30000000000000004, step: 0.1 }), /decimal places/);
  assert.throws(() => add({ min: 0, max: 1, step: 0.3 }), /reached in steps/);
  assert.throws(() => add({ min: 0, max: 1.0000001, step: 0.1 }), /decimal places/);
  const change = c => check({ version: 1, changed: { sleep_hours: c } });
  change({ min: 4.5, max: 12, step: 0.5 });
  change({ min: 4, max: 12, step: 1 });
  assert.throws(() => change({ min: 4.5, max: 12.5, step: 1.5 }), /reached in steps/);
  assert.throws(() => change({ step: 0.75 }), /whole multiple/);
  assert.throws(() => change({ min: 4.25 }), /one this question accepts/);
  assert.throws(() => change({ min: 4.500000000001 }), /decimal places/);
});

test('HC62-4: invisible and direction-changing characters are refused in every text', () => {
  const bad = ['​', '‍', '‎', '‏', '‪', '‮', '⁦', '⁩', '﻿'];
  for (const c of bad) {
    assert.throws(() => check({ version: 1, added: [{ ...STAIRS, id: 'my-x', text: 'Stairs' + c + 'today' }] }), /invisible or direction-changing/, JSON.stringify(c));
    assert.throws(() => check({ version: 1, changed: { sleep_hours: { text: 'Sleep' + c } } }), /invisible or direction-changing/);
    assert.throws(() => check({ version: 1, added: [{ ...STAIRS, id: 'my-x', unit: 'fl' + c }] }), /invisible or direction-changing/);
    assert.throws(() => check({ version: 1, added: [{ id: 'my-y', text: 'Morning?', type: 'choice', options: [{ value: 'a', label: 'A' + c }, { value: 'b', label: 'B' }] }] }), /invisible or direction-changing/);
  }
  check({ version: 1, added: [{ ...STAIRS, id: 'my-x', text: 'Café stairs, naïve count (fictional)' }] });
});

test('HC62-4: the 64 KB cap is measured in UTF-8 bytes', async () => {
  const long = '€'.repeat(195);
  const added = Array.from({ length: MAX_ADDED }, (_, i) => ({ id: 'my-q-' + i, text: long, type: 'choice',
    options: Array.from({ length: 8 }, (_, j) => ({ value: 'o' + j, label: '€'.repeat(60) })) }));
  const doc = { version: 1, added };
  assert.ok(JSON.stringify(doc).length < MAX_BYTES, 'under the cap in characters');
  assert.ok(jsonBytes(doc) > MAX_BYTES, 'over it in bytes');
  assert.throws(() => check(doc), /at most 64 KB/);
  const demo = new DemoStore({ questions });
  await demo.signIn(); await demo.grantDrive();
  await assert.rejects(demo.writeQuestionOverrides({ version: 1, pad: '€'.repeat(30000) }), e => e.code === 'invalid_questions');
});

// A small stand-in for the page's h(), as review-hc56 uses: enough for changeLog to build, and to read its words.
function h(tag, attrs = {}, ...kids) {
  return { tag, attrs, kids: kids.flat(Infinity), textContent: '', hidden: false, value: '',
    replaceChildren(...k) { this.kids = k.flat(Infinity); }, setAttribute() {} };
}
function words(node) {
  return node === false || node === null || node === undefined ? '' : typeof node === 'string' ? node :
    (node.textContent || '') + ' ' + (node.kids || []).map(words).join(' ');
}

test('HC63-1: a save overwritten between the check and the write is noticed on read-back and written again', async () => {
  const backend = memoryOverrides({ delayMs: 0 });
  let raced = false;
  // Another device's whole-file write lands just after this page's write, before its read-back.
  const racing = {
    ...backend,
    read: (...a) => backend.read(...a),
    readVersioned: (...a) => backend.readVersioned(...a),
    async write(doc, opts) {
      const r = await backend.write(doc, opts);
      if (!raced) { raced = true; await backend.write({ version: 1, hidden: ['energy'], changed: {}, added: [] }); }
      return r;
    },
  };
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach(racing);
  const id = own.add({ text: 'How many flights of stairs?', type: 'number', min: 0, max: 50, step: 1 });
  await own.settle();
  assert.equal(own.status.state, 'saved');
  const file = await backend.read();
  assert.ok(file.added.some(a => a.id === id), 'this page\'s question is back in the file');
  assert.ok(file.hidden.includes('energy'), 'the other device\'s change is kept too');
});

test('HC63-2: every Unicode format character is refused in a wording', () => {
  for (const ch of ['­', '؜', '⁠', '⁤', '᠎', '​', '﻿']) {
    assert.throws(() => check({ version: 1, hidden: [], changed: {}, added: [{ id: 'my-x', text: 'Steps' + ch + 'today', type: 'number', min: 0, max: 10, step: 1 }] }), undefined, 'U+' + ch.codePointAt(0).toString(16));
  }
});
