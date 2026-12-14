// Your own questions (plan item B10): the override document, its checks, the effective questions and map, answers to
// added questions in the change log, and the document's round trip through the fake Google, the DemoStore and the
// rehearsal's in-memory Google. Fictional test data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON, fakeGoogle } from './helpers.mjs';
import { validateOverrides, applyOverrides, createQuestionOverrides, memoryOverrides, addedId, overridesWords, emptyOverrides,
  QuestionOverrideError, MAX_ADDED, MAX_TEXT, ADDED_SECTION } from '../site/api/latest/question-overrides.mjs';
import { createEntryLog, memorySheet, validateEntry, checkStoredEntry, latest } from '../site/api/latest/entry-log.mjs';
import { GoogleStore, DemoStore, storeFiles, DATA_KEY_FILE } from '../site/api/latest/store.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { createDataKey } from '../site/api/latest/crypto.mjs';
import { config } from '../site/api/latest/config.js';

const map = readJSON('site/api/latest/data/body-map.json');
const STAIRS = { id: 'my-stairs', text: 'How many flights of stairs did you climb today? (fictional test)', type: 'number', min: 0, max: 50, step: 1, unit: 'flights',
  areas: [{ area: 'right_knee', weight: 0.7, better: 'high' }, { area: 'left_knee', weight: 0.7, better: 'high' }] };
const MOOD = { id: 'my-morning', text: 'How was your morning?', type: 'choice', options: [{ value: 'good', label: 'Good' }, { value: 'mixed', label: 'Mixed' }, { value: 'hard', label: 'Hard' }] };
const doc = () => ({ version: 1, hidden: ['caffeine_drinks'], changed: { sleep_hours: { text: 'Hours of sleep on a usual night?', min: 4, max: 12, step: 1 } }, added: [STAIRS, MOOD] });
const refused = (fn, pattern) => assert.throws(fn, e => e instanceof QuestionOverrideError && e.code === 'invalid_overrides' && (!pattern || pattern.test(e.message)), String(pattern));
const check = d => validateOverrides(d, { questions, map });

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

test('B10 validation: a good document is accepted and tidied; an empty one is the template', () => {
  const clean = check({ ...doc(), changed: { ...doc().changed, energy: { text: questions.find(q => q.id === 'energy').text } } });
  assert.deepEqual(Object.keys(clean.changed), ['sleep_hours'], 'a change that changes nothing is left out');
  assert.deepEqual(clean.hidden, ['caffeine_drinks']);
  assert.deepEqual(check(emptyOverrides()), emptyOverrides());
  assert.deepEqual(check({ version: 1 }), emptyOverrides());
  assert.equal(overridesWords(clean), '1 hidden, 1 changed, 2 of your own.');
  assert.equal(overridesWords(null), 'The template\'s questions, as they are.');
});

test('B10 validation: ids of added questions are prefixed, distinct, and never a template id', () => {
  refused(() => check({ version: 1, added: [{ ...STAIRS, id: 'sleep_hours' }] }), /starts with "my-"/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, id: 'stairs' }] }), /starts with "my-"/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, id: 'my-Stairs' }] }));
  refused(() => check({ version: 1, added: [{ ...STAIRS, id: 'my--stairs' }] }));
  refused(() => check({ version: 1, added: [{ ...STAIRS, id: 'my-' + 'a'.repeat(46) }] }));
  refused(() => check({ version: 1, added: [STAIRS, { ...MOOD, id: STAIRS.id }] }), /share the id/);
  refused(() => check({ version: 1, changed: { [STAIRS.id]: { text: 'x' } }, added: [STAIRS] }), /change it in added/);
  refused(() => check({ version: 1, hidden: ['no_such'] }), /no question has the id/);
  refused(() => check({ version: 1, hidden: ['mood', 'mood'] }), /twice/);
  // A template id passed as taken, even one with the prefix (another site's template could have one).
  assert.throws(() => validateOverrides({ version: 1, added: [STAIRS] }, { questions: [...questions, { ...questions[0], id: 'my-stairs' }], map }), /belongs to a template question/);
  assert.equal(addedId('How many flights of stairs?', ['my-how-many-flights-of-stairs']), 'my-how-many-flights-of-stairs-2');
  assert.equal(addedId('***'), 'my-question');
});

test('B10 validation: caps on added questions, texts, options, areas and size; unknown fields refused', () => {
  const many = Array.from({ length: MAX_ADDED + 1 }, (_, i) => ({ ...MOOD, id: 'my-q' + i }));
  refused(() => check({ version: 1, added: many }), /At most 40/);
  assert.equal(check({ version: 1, added: many.slice(0, MAX_ADDED) }).added.length, MAX_ADDED);
  refused(() => check({ version: 1, added: [{ ...STAIRS, text: 'x'.repeat(MAX_TEXT + 1) }] }), /at most 200/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, text: '   ' }] }), /cannot be empty/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, text: 'line\nbreak' }] }), /control characters/);
  refused(() => check({ version: 1, changed: { mood: { text: 'y'.repeat(201) } } }), /at most 200/);
  refused(() => check({ version: 1, added: [{ ...MOOD, options: [MOOD.options[0]] }] }), /from 2 to 8 options/);
  refused(() => check({ version: 1, added: [{ ...MOOD, options: [MOOD.options[0], MOOD.options[0]] }] }), /share the value/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, areas: [{ area: 'nowhere', weight: 1, better: 'high' }] }] }), /no body area/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, areas: [{ area: 'heart', weight: 2, better: 'high' }] }] }), /weight/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, areas: [{ area: 'heart', weight: 1, better: 'up' }] }] }), /better/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, areas: map.areas.slice(0, 13).map(a => ({ area: a.id, weight: 1, better: 'high' })) }] }), /at most 12/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, colour: 'red' }] }), /unknown field/);
  refused(() => check({ version: 1, extra: true }), /unknown field/);
  refused(() => check({ version: 2 }), /version/);
  refused(() => check([]), /not a JSON object/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, type: 'boolean' }] }), /type/);
  refused(() => check({ version: 1, changed: { smoking: { min: 0 } } }), /cannot be changed/);
});

test('B10 validation: ranges must be sane; a template question\'s range only narrows, on its own grid', () => {
  refused(() => check({ version: 1, changed: { sleep_hours: { min: -1 } } }), /narrowed/);
  refused(() => check({ version: 1, changed: { sleep_hours: { max: 17 } } }), /narrowed/);
  refused(() => check({ version: 1, changed: { sleep_hours: { min: 9, max: 8 } } }), /below the highest/);
  refused(() => check({ version: 1, changed: { sleep_hours: { step: 0.25 } } }), /whole multiple of 0.5/);
  refused(() => check({ version: 1, changed: { sleep_hours: { min: 4.25 } } }), /one this question accepts/);
  refused(() => check({ version: 1, changed: { steps_estimate: { step: 1000, min: 0, max: 39500 } } }), /reached in steps/);
  refused(() => check({ version: 1, changed: { stress: { step: 2 } } }), /whole multiple|in ones/);
  refused(() => check({ version: 1, changed: { stress: { min: 'two' } } }), /must be a number/);
  assert.deepEqual(check({ version: 1, changed: { stress: { min: 2, max: 4 } } }).changed.stress, { min: 2, max: 4 });
  refused(() => check({ version: 1, added: [{ ...STAIRS, min: 5, max: 5 }] }), /below the highest/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, step: 0 }] }), /step/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, step: 3 }] }), /reached in steps/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, max: 2e6 }] }), /values go from/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, min: 0, max: 1000, step: 0.001 }] }), /at most 100000 steps/);
  refused(() => check({ version: 1, added: [{ ...STAIRS, min: NaN }] }), /numbers/);
  refused(() => check({ version: 1, added: [{ id: 'my-r', text: 'A rating', type: 'scale', min: 2, max: 5 }] }), /starts at 0 or 1/);
  refused(() => check({ version: 1, added: [{ id: 'my-r', text: 'A rating', type: 'scale', min: 0, max: 11 }] }), /starts at 0 or 1/);
  refused(() => check({ version: 1, added: [{ id: 'my-r', text: 'A rating', type: 'scale', min: 0, max: 5, labels: { min: 'Low' } }] }), /both labels/);
  assert.deepEqual(check({ version: 1, added: [{ id: 'my-r', text: 'A rating', type: 'scale', min: 0, max: 5 }] }).added[0],
    { id: 'my-r', text: 'A rating', type: 'scale', min: 0, max: 5, step: 1 });
});

test('B10 applyOverrides: hide, change, add and areas give the person\'s questions and map; the template is untouched', () => {
  const before = JSON.stringify([questions, map]);
  const eff = applyOverrides(questions, map, doc());
  assert.equal(JSON.stringify([questions, map]), before);
  assert.equal(eff.questions.length, 18 - 1 + 2);
  assert.ok(!eff.questions.some(q => q.id === 'caffeine_drinks'), 'a hidden question is not asked');
  assert.equal(eff.all.length, 20);
  assert.equal(eff.all.find(q => q.id === 'caffeine_drinks').hidden, true, 'and is still known');
  const sleep = eff.questions.find(q => q.id === 'sleep_hours');
  assert.deepEqual([sleep.text, sleep.min, sleep.max, sleep.step, sleep.unit, sleep.changed], ['Hours of sleep on a usual night?', 4, 12, 1, 'hours', true]);
  assert.deepEqual(sleep.typical, { min: 7, max: 9 });
  assert.deepEqual(eff.questions.slice(-2).map(q => [q.id, q.section, q.added]), [['my-stairs', ADDED_SECTION, true], ['my-morning', ADDED_SECTION, true]]);
  assert.deepEqual(eff.map.questions['my-stairs'], STAIRS.areas);
  assert.equal(eff.map.questions['my-morning'], undefined);
  assert.deepEqual(eff.map.questions.sleep_hours, map.questions.sleep_hours, 'areas unchanged unless changed');
  const linked = applyOverrides(questions, map, { version: 1, changed: { sleep_hours: { areas: [{ area: 'heart', weight: 1, better: 'high' }] } } });
  assert.deepEqual(linked.map.questions.sleep_hours, [{ area: 'heart', weight: 1, better: 'high' }]);
  // No overrides: the template exactly.
  const none = applyOverrides(questions, map, null);
  assert.deepEqual(none.questions.map(q => q.id), questions.map(q => q.id));
  assert.deepEqual(none.map.questions, map.questions);
  // history: the template's own questions (wider than any narrowing) and the added ones as recorded.
  assert.equal(eff.history.find(q => q.id === 'sleep_hours').min, 0);
  assert.equal(eff.history.find(q => q.id === 'my-stairs').recorded, true);
  // An invalid document is refused, not half applied.
  refused(() => applyOverrides(questions, map, { version: 1, hidden: ['nope'] }));
});

test('B10 entries: answers to added questions are entries checked against the effective questions; hidden ones keep their history', async () => {
  const eff = applyOverrides(questions, map, doc());
  const ok = validateEntry({ kind: 'answer', target: 'my-stairs', value: 12, source: 'edit' }, { questions: eff.all, map });
  assert.equal(ok.target, 'my-stairs');
  assert.throws(() => validateEntry({ kind: 'answer', target: 'my-stairs', value: 51, source: 'edit' }, { questions: eff.all, map }), /not one this question accepts/);
  assert.throws(() => validateEntry({ kind: 'answer', target: 'my-morning', value: 'great', source: 'edit' }, { questions: eff.all, map }), /not one this question accepts/);
  assert.throws(() => validateEntry({ kind: 'answer', target: 'sleep_hours', value: 3, source: 'edit' }, { questions: eff.all, map }), /not one this question accepts/, 'the narrowed range for a new answer');
  assert.throws(() => validateEntry({ kind: 'answer', target: 'my-stairs', value: 3, source: 'edit' }, { questions, map }), /No question has the id/, 'unknown without the overrides');
  // Read back: the template's range and any value of an added question's kind still read after a change.
  const stored = { id: 'e1', savedAt: '2026-12-01T10:00:00.000Z', observedAt: '2026-12-01T10:00:00.000Z', kind: 'answer', symptom: null, previous: null, source: 'edit', checkId: null };
  checkStoredEntry({ ...stored, target: 'sleep_hours', value: 3 }, { questions: eff.history, map });
  checkStoredEntry({ ...stored, target: 'my-stairs', value: 75 }, { questions: eff.history, map });
  checkStoredEntry({ ...stored, target: 'caffeine_drinks', value: 2 }, { questions: eff.history, map });
  assert.throws(() => checkStoredEntry({ ...stored, target: 'my-stairs', value: 'lots' }, { questions: eff.history, map }), /not one this question accepts/);

  // The log: questions and history as functions, so a question added later is accepted and read back.
  let current = applyOverrides(questions, map, null);
  const sheet = memorySheet({ delayMs: 0 });
  const log = createEntryLog({ questions: () => current.all, history: () => current.history, map, debounceMs: 0 });
  log.attach(sheet);
  assert.throws(() => log.record({ kind: 'answer', target: 'my-stairs', value: 4, source: 'edit' }), /No question has the id/);
  current = applyOverrides(questions, map, doc());
  log.record({ kind: 'answer', target: 'my-stairs', value: 4, source: 'edit' });
  log.record({ kind: 'answer', target: 'my-morning', value: 'mixed', source: 'edit' });
  await log.flush(); await log.settle();
  const again = createEntryLog({ questions: () => current.all, history: () => current.history, map });
  again.attach(sheet);
  await again.load();
  assert.deepEqual(again.skipped, []);
  assert.deepEqual(latest(again.list()).answers['my-stairs'].value, 4);
  assert.deepEqual(latest(again.list()).answers['my-morning'].value, 'mixed');
  // The question's range changed afterwards: the answer given before still reads.
  current = applyOverrides(questions, map, { ...doc(), added: [{ ...STAIRS, min: 10, max: 20 }, MOOD] });
  const later = createEntryLog({ questions: () => current.all, history: () => current.history, map });
  later.attach(sheet);
  await later.load();
  assert.deepEqual(later.skipped, []);
  assert.equal(later.list().length, 2);
});

test('B10 controller: changes apply at once, save after a pause in memory, and load back; an unreadable file is never overwritten', async () => {
  const backend = memoryOverrides({ delayMs: 0 });
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  const seen = [], states = [];
  own.onChange(e => seen.push(e.questions.length));
  own.onStatus(s => states.push(s.state));
  own.hide('caffeine_drinks');
  assert.equal(own.status.state, 'local', 'nothing to save to yet');
  own.attach(backend);
  const id = own.add({ text: 'How many flights of stairs?', type: 'number', min: 0, max: 50, step: 1, unit: 'flights', areas: STAIRS.areas });
  assert.equal(id, 'my-how-many-flights-of-stairs');
  own.change('sleep_hours', { min: 4, max: 12, step: 1 });
  assert.throws(() => own.change('sleep_hours', { min: -2 }), /narrowed/);
  assert.throws(() => own.update(id, { text: 'x', type: 'choice', options: MOOD.options }), /keeps its type/);
  own.update(id, { text: 'Flights of stairs today?', min: 0, max: 60, step: 1, unit: 'flights' });
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.equal(own.status.memory, true);
  assert.ok(states.includes('saving'));
  assert.deepEqual(seen, [17, 18, 18, 18]);
  const fresh = createQuestionOverrides({ questions, map });
  fresh.attach(backend);
  const eff = await fresh.load();
  assert.deepEqual(eff.questions.map(q => q.id).filter(x => x.startsWith('my-')), [id]);
  assert.equal(eff.all.find(q => q.id === id).text, 'Flights of stairs today?');
  assert.equal(eff.all.find(q => q.id === 'sleep_hours').max, 12);
  fresh.show('caffeine_drinks');
  fresh.restore('sleep_hours');
  await fresh.settle();
  assert.deepEqual((await backend.read()).hidden, []);
  assert.deepEqual((await backend.read()).changed, {});

  // A saved file this version cannot read: the template is used and nothing is written until the person starts over.
  const broken = { read: async () => ({ version: 1, hidden: ['gone_question'] }), writes: 0, async write() { this.writes++; } };
  const careful = createQuestionOverrides({ questions, map, debounceMs: 0 });
  careful.attach(broken);
  const used = await careful.load();
  assert.equal(used.questions.length, 18);
  assert.equal(careful.unreadable, true);
  assert.equal(careful.status.error.code, 'unreadable');
  assert.throws(() => careful.hide('mood'), e => e.code === 'unreadable');
  careful.startOver();
  await careful.settle();
  assert.equal(broken.writes, 1);
});

test('B10 controller: a failed save shows an error and Retry saves the latest document', async () => {
  let fail = true; const written = [];
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  // Each save reads the file first (review HC62-1): this backend gives back what was last written.
  own.attach({ read: async () => written.at(-1) ?? null, write: async d => { if (fail) throw Object.assign(new Error('Google could not confirm this operation.'), { code: 'request' }); written.push(d); } });
  own.hide('mood');
  await own.settle();
  assert.equal(own.status.state, 'error');
  fail = false;
  own.hide('energy');
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.deepEqual(written.at(-1).hidden, ['mood', 'energy']);
  fail = true;
  own.show('energy');
  await own.settle();
  assert.equal(own.status.state, 'error');
  fail = false;
  await own.retry();
  assert.equal(own.status.state, 'saved');
  assert.deepEqual(written.at(-1).hidden, ['mood']);
});

test('B10 storage: the document round-trips through the fake Google as <prefix>.questions.json, replaced in place', async () => {
  const fake = fakeGoogle();
  const g = new GoogleStore({ clientId: config.clientId }, { questions, env: fake.env });
  await g.signIn();
  await g.grantDrive();
  assert.equal(storeFiles().questions, 'health-check.questions.json');
  assert.equal(await g.readQuestionOverrides(), null);
  const first = check(doc());
  await g.writeQuestionOverrides(first);
  assert.deepEqual(await g.readQuestionOverrides(), first);
  const second = { ...first, hidden: [] };
  await g.writeQuestionOverrides(second);
  assert.deepEqual(await g.readQuestionOverrides(), second);
  const named = [...fake.files.values()].filter(f => f.name === 'health-check.questions.json');
  assert.equal(named.length, 1, 'one file, its content replaced');
  assert.deepEqual(named[0].parents, ['appDataFolder']);
  assert.ok(fake.log.fetches.some(f => f.method === 'PATCH' && f.url.includes('/upload/drive/v3/files/')));
  // Plain JSON, never an answer: the document holds only wording, ranges and links.
  assert.deepEqual(JSON.parse(named[0].content), second);
  await assert.rejects(g.writeQuestionOverrides({ version: 2 }), e => e.code === 'invalid_questions');
  await assert.rejects(g.writeQuestionOverrides({ version: 1, pad: 'x'.repeat(70000) }), e => e.code === 'invalid_questions');
  // Every other app data file is still never replaced: a second data key record is refused.
  const { record } = await createDataKey();
  await g.saveDataKey(record);
  await assert.rejects(g.saveDataKey(record), e => e.code === 'invalid_record');
  assert.equal([...fake.files.values()].filter(f => f.name === DATA_KEY_FILE).length, 1);
  // Another site's prefix keeps its own file.
  const other = new GoogleStore({ clientId: config.clientId, storePrefix: 'knee-score' }, { questions, env: fake.env });
  await other.signIn(); await other.grantDrive();
  assert.equal(await other.readQuestionOverrides(), null);
});

test('B10 storage: the drive store and the DemoStore twin keep the same document', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await assert.rejects(drive.questionOverrides(), e => e.code === 'sign_in');
  await drive.signIn();
  await drive.grantDrive();
  assert.equal(await drive.questionOverrides(), null);
  const own = createQuestionOverrides({ questions, map, debounceMs: 0 });
  own.attach({ read: () => drive.questionOverrides(), write: d => drive.saveQuestionOverrides(d) });
  await own.load();
  own.add({ text: 'Flights of stairs today?', type: 'number', min: 0, max: 50, step: 1 });
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.equal((await drive.questionOverrides()).added[0].id, 'my-flights-of-stairs-today');

  const demo = new DemoStore({ questions });
  await demo.signIn();
  await assert.rejects(demo.readQuestionOverrides(), e => e.code === 'drive_not_granted');
  await demo.grantDrive();
  assert.equal(await demo.readQuestionOverrides(), null);
  await demo.writeQuestionOverrides(check(doc()));
  assert.deepEqual(await demo.readQuestionOverrides(), check(doc()));
  assert.ok(demo.snapshot().appData['health-check.questions.json']);
});

test('B10 storage: the rehearsal\'s in-memory Google keeps and replaces the document too', async () => {
  const sim = createRehearsal();
  const drive = createDriveStore({ clientId: sim.driveClientId, env: sim.driveEnv, questions });
  await drive.signIn();
  await drive.grantDrive();
  assert.equal(await drive.questionOverrides(), null);
  await drive.saveQuestionOverrides(check(doc()));
  await drive.saveQuestionOverrides({ ...check(doc()), hidden: ['mood'] });
  assert.deepEqual((await drive.questionOverrides()).hidden, ['mood']);
});
