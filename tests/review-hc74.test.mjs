// Review HC74 (cl-1.google.dev) and HC93 (Semgrep) on v0.8's free-text answer type. A note's cell has one size on every
// path, whatever it holds (HC74-1, HC93-1); every other value keeps v0.7's size (HC74-6); a bad note an older page wrote
// makes only its own row unreadable (HC74-2); v0.7 and a main sheet with a text column (HC74-3); what a note may hold
// (HC74-5, HC74-7); the inspection guard for a note's cell (mutation). Fictional words only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, fakeGoogle } from './helpers.mjs';
import { validateAnswers, normaliseText, textCount, textAnswerError, tidyAnswers, renderForm } from '../site/api/latest/questionnaire.mjs';
import { createDataKey, sealField, encryptField, LONG_CELL, TYPED_CELL } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { DemoStore, toRow } from '../site/api/latest/store.mjs';
import { createEntryLog, ENTRY_SHEET, ENTRY_QUESTIONS, toItem, textEntry } from '../site/api/latest/entry-log.mjs';
import { createPersonKeys, personKeysRecord } from '../site/api/latest/person-keys.mjs';
import { config } from '../site/api/latest/config.js';
import { createDriveStore as createDriveStoreV07 } from '../site/api/v0/v0.7/drive-store.mjs';
import { sealField as sealFieldV07, encryptField as encryptFieldV07 } from '../site/api/v0/v0.7/crypto.mjs';
import { toRow as toRowV07 } from '../site/api/v0/v0.7/store.mjs';
import { personKeysRecord as personKeysRecordV07 } from '../site/api/v0/v0.7/person-keys.mjs';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

// The notes every path is tried with: none, empty, a word, 35 bytes, and the longest allowed in the most bytes.
const NOTE_35 = 'Fictional: knee fine on the stairs.';
const NOTES = [null, '', 'Pain', NOTE_35, '😀'.repeat(500)];
// Each sealed text cell: 'enc2:' or 'enc3:', a 16-character IV, ':', and LONG_CELL bytes and a 16-byte tag in base64.
const TEXT_CELL_CHARS = 5 + 16 + 1 + Math.ceil((LONG_CELL + 16) / 3) * 4;
const TYPED_CELL_CHARS = 5 + 16 + 1 + Math.ceil((TYPED_CELL + 16) / 3) * 4;
const LABEL = 'Test Person 01 (synthetic)';
const noteQ = Object.freeze({ id: 'note', section: 'Wellbeing', text: 'Anything else to note? (fictional)', type: 'text', unit: '', confidential: false });
const withNote = [...questions, noteQ];
const answersFor = qs => Object.fromEntries(qs.map(q => [q.id, q.type === 'boolean' ? false : q.type === 'choice' ? q.options[0].value : q.type === 'text' ? undefined : q.min]));
const uuid = n => `7a3f0c4e-1b2d-4c5e-8f9a-0b1c2d3e4f${String(n).padStart(2, '0')}`;
const sheetOf = (fake, title) => fake.sheets.get([...fake.titles].find(([, t]) => t === title)[0]);
const column = (fake, title, id) => { const [header, ...rows] = sheetOf(fake, title); return rows.map(r => r[header.indexOf(id)]); };

async function signedIn(env, qs = questions) {
  const drive = createDriveStore({ clientId: config.clientId, questions: qs, env });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}

test('HC74-1: the five notes fit LONG_CELL, the longest with room to spare', () => {
  assert.equal(TEXT_CELL_CHARS, 2774);
  assert.equal(new TextEncoder().encode(NOTE_35).length, 35);
  // The worst case: 500 code points of 4 bytes each, and its quotes. Newline and tab escape to 2 bytes, less than 4.
  assert.equal(new TextEncoder().encode(JSON.stringify('😀'.repeat(500))).length, 2002);
  assert.ok(2002 <= LONG_CELL);
  assert.ok(validateAnswers([noteQ], { note: '😀'.repeat(500) }).ok);
  assert.ok(new TextEncoder().encode(JSON.stringify('\n'.repeat(250) + '😀'.repeat(250))).length <= LONG_CELL);
});

test('HC74-1: crypto, every text value pads to exactly LONG_CELL bytes, enc2 and enc3, null included', async () => {
  const { key } = await createDataKey();
  const ctx = { sheet: 's', responseId: 'r1', fieldId: 'note', savedAt: '2026-12-14T10:00:00.000Z' };
  const sealed = await Promise.all(NOTES.map(n => sealField(key, ctx, n, { least: LONG_CELL })));
  const enc2 = await Promise.all(NOTES.map(n => encryptField(key, { sheet: 's', responseId: 'r1', fieldId: 'note' }, n, { pad: true })));
  assert.deepEqual(sealed.map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS));
  assert.deepEqual(enc2.map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS));
});

test('HC74-1: the main sheet (enc2), a note cell is the same length for null, "", "Pain", 35 bytes and 500 emoji', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env, withNote);
  for (const [i, note] of NOTES.entries()) {
    await drive.save({ id: uuid(50 + i), savedAt: `2026-12-14T10:0${i}:00.000Z`, label: 'Synthetic test visit', answers: { ...answersFor(questions), note } });
  }
  const id = [...fake.sheets.keys()].find(k => fake.sheets.get(k)[0].includes('note'));
  const [header, ...rows] = fake.sheets.get(id);
  const cells = rows.map(r => r[header.indexOf('note')]);
  assert.equal(cells.length, 5);
  assert.ok(cells.every(c => c.startsWith('enc2:')));
  assert.deepEqual(cells.map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS));
  assert.deepEqual((await drive.history()).map(r => r.answers.note), [null, null, 'Pain', NOTE_35, '😀'.repeat(500)]);
  // The check page's way (only confidential answers encrypted) pads a note the same.
  const { key } = await createDataKey();
  for (const note of NOTES) {
    const row = await toRow(withNote, { id: 'r', savedAt: '2026-12-14T10:00:00.000Z', label: 'Test entry (typed by hand)', answers: { ...answersFor(questions), note } }, key, 'sheet-1');
    assert.equal(row[withNote.length + 2].length, TEXT_CELL_CHARS);
  }
});

test('HC74-1: a further sheet (enc3), a note cell is the same length for every note', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const profile = drive.sheet('profile', [{ id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] }, { id: 'profile_note', type: 'text' }]);
  for (const [i, note] of NOTES.entries()) await profile.save({ id: `p-${i}`, savedAt: `2026-12-14T10:0${i}:00.000Z`, label: LABEL, answers: { knee: 'left', profile_note: note } });
  const cells = column(fake, 'Health check profile', 'profile_note');
  assert.ok(cells.every(c => c.startsWith('enc3:')));
  assert.deepEqual(cells.map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS));
  // The choice beside it keeps its short cell.
  assert.ok(column(fake, 'Health check profile', 'knee').every(c => c.length < 100));
});

test('HC74-1: the entry log (enc3), an answer to a text question pads value and previous alike; other entries keep their size', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const log = createEntryLog({ questions: withNote, debounceMs: 0 });
  log.attach(drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));
  let before = null;
  for (const note of NOTES) {
    const e = log.record({ kind: 'answer', target: 'note', value: note, previous: before, source: 'edit' });
    before = e.value;
  }
  log.record({ kind: 'answer', target: 'sleep_hours', value: 7, source: 'edit' });
  await log.flush(); await log.settle();
  const title = [...fake.titles].map(([, t]) => t).find(t => /entries/i.test(t));
  const values = column(fake, title, 'value'), previous = column(fake, title, 'previous');
  assert.equal(values.length, 6);
  assert.deepEqual(values.slice(0, 5).map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS), 'value: null, "", "Pain", 35 bytes, 500 emoji');
  assert.deepEqual(previous.slice(0, 5).map(c => c.length), NOTES.map(() => TEXT_CELL_CHARS), 'previous, null included');
  // A rating's entry: its value and previous cells are v0.7's size.
  const { key } = await createDataKey();
  const ctx = { sheet: 's', responseId: 'r', fieldId: 'value', savedAt: '2026-12-14T10:00:00.000Z' };
  assert.equal(values[5].length, (await sealFieldV07(key, ctx, 7)).length);
  assert.equal(previous[5].length, (await sealFieldV07(key, ctx, null)).length);
  assert.deepEqual((await log.load()).map(e => e.value), [null, null, 'Pain', NOTE_35, '😀'.repeat(500), 7]);
  // Which entries count as text: by the question; an unknown question of the person's own, by a string value.
  assert.equal(textEntry({ kind: 'answer', target: 'note', value: null }, withNote), true);
  assert.equal(textEntry({ kind: 'answer', target: 'sleep_hours', value: 7 }, withNote), false);
  assert.equal(textEntry({ kind: 'pain', target: 'note', value: 3 }, withNote), false);
  assert.equal(textEntry({ kind: 'answer', target: 'my-thing', value: 'words' }, withNote), true);
  assert.deepEqual(toItem({ id: 'e', kind: 'answer', target: 'note', value: 'x', source: 'edit' }, { text: true }).longCells, ['value', 'previous']);
  assert.ok(!('longCells' in toItem({ id: 'e', kind: 'answer', target: 'sleep_hours', value: 7, source: 'edit' })));
});

test('HC74-1 and typed results: the carrier pads to TYPED_CELL in every row; each text question to LONG_CELL; a text carrier is refused (HC75-1)', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const decl = { label: 'Short Knee Score', min: 0, max: 100, step: 1, earliest: '1990-01-01' };
  assert.throws(() => drive.sheet('scores', [{ id: 'first_note', type: 'text' }, { id: 'stairs', type: 'scale', min: 0, max: 4, step: 1 }], { typedScore: decl }),
    e => e.code === 'configuration', 'a text first question cannot carry a typed score (review HC75-1)');
  const qs = [{ id: 'stairs', type: 'scale', min: 0, max: 4, step: 1 }, { id: 'first_note', type: 'text' }, { id: 'more', type: 'text' }];
  const sheet = drive.sheet('scores', qs, { typedScore: decl });
  for (const [i, note] of NOTES.entries()) await sheet.save({ id: `s-${i}`, savedAt: `2026-12-14T10:0${i}:00.000Z`, label: LABEL, answers: { stairs: 2, first_note: note, more: note } });
  await sheet.saveTyped({ id: 'paper-1', label: LABEL, date: '2019-05-03', score: 72, note: '😀'.repeat(500) });
  await sheet.saveTyped({ id: 'paper-2', label: LABEL, date: '2019-05-04', score: 70 });
  const carrier = column(fake, 'Health check scores', 'stairs');
  const first = column(fake, 'Health check scores', 'first_note'), more = column(fake, 'Health check scores', 'more');
  assert.equal(TYPED_CELL_CHARS, 3458);
  assert.deepEqual(carrier.map(c => c.length), carrier.map(() => TYPED_CELL_CHARS), 'answered or typed, any note: one size');
  assert.deepEqual(first.map(c => c.length), first.map(() => TEXT_CELL_CHARS));
  assert.deepEqual(more.map(c => c.length), more.map(() => TEXT_CELL_CHARS));
  const rows = await sheet.list();
  assert.deepEqual(rows.filter(r => !r.typed).map(r => r.answers.first_note), [null, null, 'Pain', NOTE_35, '😀'.repeat(500)]);
  assert.deepEqual(rows.filter(r => r.typed).map(r => r.note), ['😀'.repeat(500), null]);
});

test('HC74-6: only text values and the typed record pad long; person keys and ordinary answers keep v0.7\'s sizes exactly', async () => {
  const { key } = await createDataKey();
  const ctx = { sheet: 's', responseId: 'r1', fieldId: 'q', savedAt: '2026-12-14T10:00:00.000Z' };
  const values = [null, 7, 3.5, true, 'left', 'a_choice_with_a_long_value_of_forty_chars', { value: 81.5, observedAt: '2026-12-01T00:00:00.000Z' },
    { many: 'x'.repeat(100) }, 'x'.repeat(300)];
  for (const v of values) {
    assert.equal((await sealField(key, ctx, v)).length, (await sealFieldV07(key, ctx, v)).length, 'enc3 ' + JSON.stringify(v).slice(0, 30));
    assert.equal((await encryptField(key, { sheet: 's', responseId: 'r1', fieldId: 'q' }, v)).length,
      (await encryptFieldV07(key, { sheet: 's', responseId: 'r1', fieldId: 'q' }, v)).length);
  }
  // Person keys: the sealed private halves are as long as v0.7 made them (598 characters), not 2774.
  const keys = await createPersonKeys();
  const created = '2026-12-14T10:00:00.000Z';
  const [now, then] = [await personKeysRecord(keys, key, created), await personKeysRecordV07(keys, key, created)];
  assert.equal(now.sealed.length, then.sealed.length);
  assert.equal(now.sealed.length, 598);
  // A sheet with no text question: every cell as v0.7 seals it.
  const qs = [{ id: 'knee', type: 'choice', options: [{ value: 'left' }] }, { id: 'age', type: 'number', min: 0, max: 120, step: 1 }];
  const resp = { id: 'p-1', savedAt: created, label: LABEL, answers: { knee: 'left', age: 40 } };
  const a = await toRow(qs, resp, key, 'sheet-x', { sealed: true }), b = await toRowV07(qs, resp, key, 'sheet-x', { sealed: true });
  assert.deepEqual(a.map(c => String(c).length), b.map(c => String(c).length));
  // The main sheet: an ordinary answer's cell as v0.7's.
  const main = { id: 'r', savedAt: created, label: 'Test entry (typed by hand)', answers: answersFor(questions) };
  const c = await toRow(questions, main, key, 'sheet-1', { encryptAll: true }), d = await toRowV07(questions, main, key, 'sheet-1', { encryptAll: true });
  assert.deepEqual(c.map(x => String(x).length), d.map(x => String(x).length));
});

// A further sheet with a note, where v0.7 (frozen; it checks no text) wrote notes v0.8 does not accept.
const profileQs = [{ id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] }, { id: 'profile_note', type: 'text', optional: true }];
const prow = (n, note) => ({ id: `profile-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: LABEL, answers: { knee: 'left', profile_note: note } });

test('HC74-2: a bad note written by a v0.7 page makes only its own row unreadable; list() reads the rest and names it', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const profile = drive.sheet('profile', profileQs);
  await profile.save(prow(1, 'Fictional: a good note.'));
  const older = createDriveStoreV07({ clientId: config.clientId, questions, env: fake.env });
  await older.signIn();
  await older.grantDrive();
  const old = older.sheet('profile', profileQs);
  const control = '\u0001'.repeat(3798);
  await old.save(prow(2, control));
  await old.save(prow(3, 42));
  await old.save(prow(4, 'Fictional: written by v0.7, fine.'));
  assert.equal(control.length, 3798);
  const read = await drive.sheet('profile', profileQs).list();
  assert.deepEqual(read.map(r => r.id), ['profile-1', 'profile-4'], 'the good rows');
  assert.deepEqual(read.skipped, ['profile-2', 'profile-3'], 'the bad ones named in skipped');
  assert.deepEqual(read.unreadable, ['profile-2', 'profile-3'], 'and in unreadable');
  assert.ok(!Object.keys(read).includes('skipped'), 'not enumerable: the list reads as before');
  // Their ids are not taken by a new row.
  await assert.rejects(profile.save(prow(3, 'Fictional: again')), e => e.code === 'conflict');
  // The change log, the visit's only list of a further sheet's rows, says how many rows it left out.
  const view = readFileSync(new URL('../site/js/entry-view.mjs', import.meta.url), 'utf8');
  assert.match(view, /could not be checked and/);
});

test('HC74-3: v0.7 cannot use a main sheet that has a text column, and would write a note unpadded: every page must run v0.8', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env, withNote);
  const base = { label: 'Synthetic test visit', answers: answersFor(questions) };
  await drive.save({ ...base, id: uuid(50), savedAt: '2026-12-14T10:00:00.000Z', answers: { ...base.answers, note: 'Fictional words' } });
  // With the template's questions, v0.7 refuses the spreadsheet: its columns are not the ones it knows.
  const plain = createDriveStoreV07({ clientId: config.clientId, questions, env: fake.env });
  await plain.signIn();
  await assert.rejects(plain.grantDrive(), e => e.code === 'invalid_record');
  // Told about the text question, v0.7 reads the note but writes one as a short, unpadded cell (its length shows).
  const told = createDriveStoreV07({ clientId: config.clientId, questions: withNote, env: fake.env, questionCount: null });
  await told.signIn();
  await told.grantDrive();
  assert.deepEqual((await told.history()).map(r => r.answers.note), ['Fictional words']);
  await told.save({ ...base, id: uuid(51), savedAt: '2026-12-14T11:00:00.000Z', answers: { ...base.answers, note: 'Pain' } });
  const id = [...fake.sheets.keys()].find(k => fake.sheets.get(k)[0].includes('note'));
  const [header, ...rows] = fake.sheets.get(id);
  const cells = rows.map(r => r[header.indexOf('note')]);
  assert.equal(cells[0].length, TEXT_CELL_CHARS);
  assert.ok(cells[1].length < 100, 'v0.7 wrote the note unpadded: ' + cells[1].length + ' characters');
  // A check without a note (v0.8 allows it) and v0.7 refuses the whole history, and to save one.
  await drive.save({ ...base, id: uuid(52), savedAt: '2026-12-14T12:00:00.000Z' });
  await assert.rejects(told.history(), e => e.code === 'invalid_response');
  await assert.rejects(told.save({ ...base, id: uuid(53), savedAt: '2026-12-14T13:00:00.000Z' }), e => e.code === 'invalid_response');
  // The docs say so plainly.
  const guide = readFileSync(new URL('../docs/api-guide.md', import.meta.url), 'utf8');
  const notes = readFileSync(new URL('../site/api/v0/v0.8/notes/release.md', import.meta.url), 'utf8');
  for (const text of [guide, notes]) {
    assert.match(text, /must run v0\.8 \(or later\) on every page/);
    assert.match(text, /v0\.7 must never write a sheet that has text questions/);
  }
});

test('HC74-5: NFC before counting; invisible and direction controls refused; a joiner only between two emoji', () => {
  const q = { id: 'n', type: 'text', maxLength: 3 };
  const err = v => textAnswerError(q, v);
  // NFC: e and a combining acute are one character, saved as one.
  assert.equal(normaliseText('Cafe\u0301'), 'Café');
  assert.equal(normaliseText('e\u0301'), 'é');
  assert.equal(err('e\u0301e\u0301e\u0301'), null, 'three characters once composed, not six');
  assert.equal(textCount(q, 'e\u0301'), '1 of 3');
  assert.deepEqual(tidyAnswers([q], { n: 'e\u0301' }), { n: 'é' });
  const invisible = ['\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069', '\u200e', '\u200f', '\u061c',
    '\u2028', '\u2029', '\u200b', '\u200c', '\u2060', '\ufeff'];
  for (const c of invisible) assert.match(err('a' + c + 'b') ?? '', /invisible formatting characters/, 'U+' + c.codePointAt(0).toString(16));
  // The zero width joiner: only between two Extended_Pictographic, with FE0F or a skin tone allowed before it.
  const big = { id: 'n', type: 'text' };
  for (const ok of ['👨\u200d👩\u200d👧', '❤\ufe0f\u200d🔥', '👩🏽\u200d💻', '🏳\ufe0f\u200d🌈']) assert.equal(textAnswerError(big, ok), null, ok);
  for (const bad of ['a\u200db', '\u200d👩', '👩\u200d', '👩\u200da', 'a\u200d👩', '👩\u200d\u200d👩', '\u200d']) {
    assert.match(textAnswerError(big, bad) ?? '', /invisible formatting characters/, JSON.stringify(bad));
  }
  // A byte order mark at either end is trimmed as white space (String trim), so none is ever saved; within, refused.
  assert.equal(normaliseText('\ufeffhello\ufeff'), 'hello');
  assert.match(textAnswerError(big, 'hel\ufefflo') ?? '', /invisible/);
});

test('HC74-7: the form\'s text area has no maxlength (a browser counts UTF-16 units); the count is in code points after NFC', () => {
  const made = [];
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.value = ''; this.ownerDocument = doc; made.push(this); }
    setAttribute(k, v) { this.attrs[k] = v; }
    append(...c) { this.children.push(...c); }
    replaceChildren(...c) { this.children = c; }
    addEventListener(type, fn) { this['on' + type] = fn; }
    set textContent(v) { this.text = v; }
    get textContent() { return this.text; }
  }
  const doc = { createElement: tag => new El(tag) };
  renderForm(new El('form'), [{ id: 'note', type: 'text', section: 'Profile', text: 'A note (fictional)' }]);
  const area = made.find(e => e.tagName === 'TEXTAREA');
  assert.ok(!('maxlength' in area.attrs));
  area.value = '😀'.repeat(300) + 'e\u0301';
  area.oninput();
  assert.equal(made.find(e => e.attrs.id === 'q-note-count').text, '301 of 500');
  const visit = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  const control = visit.slice(visit.indexOf('function answerControl('), visit.indexOf('const num = e =>'));
  assert.doesNotMatch(control, /maxlength/i);
});

test('HC74-8: the grant screens say the data key opens every answer, notes and typed results included', () => {
  const sentence = 'A grant gives the agent your data key, which opens every answer you have saved here, your notes and typed results included.';
  const visit = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.ok(visit.includes(`const AGENT_KEY_COVERS = '${sentence}'`));
  assert.equal(visit.match(/p\(AGENT_KEY_COVERS/g).length, 2, 'My data, Give an agent access, and the grant itself');
  assert.ok(readFileSync(new URL('../site/agent-access/index.html', import.meta.url), 'utf8').includes(sentence));
});

test('mutation: inspection does not take a note\'s enc2 cell to mean the whole row is encrypted', async () => {
  // The check page's way: only confidential answers and the note are encrypted; the rest are clear.
  const store = new DemoStore({ questions: withNote });
  await store.signIn();
  await store.grantDrive();
  const { key } = await createDataKey();
  store.useKey(key);
  await store.saveResponse({ id: uuid(60), savedAt: '2026-12-14T10:00:00.000Z', label: 'Synthetic test visit', answers: { ...answersFor(questions), note: 'Fictional words' } });
  await store.saveResponse({ id: uuid(61), savedAt: '2026-12-14T11:00:00.000Z', label: 'Synthetic test visit', answers: answersFor(questions) });
  const [header, ...rows] = store.sheet.values;
  assert.ok(rows.every(r => r[header.indexOf('note')].startsWith('enc2:')));
  assert.ok(rows.every(r => typeof r[header.indexOf('sleep_hours')] !== 'string' || !r[header.indexOf('sleep_hours')].startsWith('enc')), 'clear answers beside it');
  const seen = await store.inspectStorage();
  assert.equal(seen.rows.length, 2, 'the row with clear answers and an encrypted note inspects as written');
  // A row where an ordinary, not confidential answer is encrypted still means the whole row is, and a clear one beside it is refused.
  const plainQ = questions.find(q => !q.confidential && q.type === 'number');
  const at = header.indexOf(plainQ.id), other = questions.find(q => !q.confidential && q.id !== plainQ.id);
  const bad = [...rows[0]];
  bad[at] = await encryptField(key, { sheet: 'demo', responseId: uuid(60), fieldId: plainQ.id }, plainQ.min);
  store.sheet.values = [header, bad];
  assert.ok(!String(bad[header.indexOf(other.id)]).startsWith('enc'));
  await assert.rejects(store.inspectStorage(), e => e.code === 'invalid_record');
});
