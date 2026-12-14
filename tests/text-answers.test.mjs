// v0.8: a free-text answer type ('text'), such as an optional profile note (B13's further sheets) or a note in the
// main questionnaire. Validation, encryption (never in a clear column), the person's own questions, the entry log, the
// doctor link, and what v0.7 (frozen) does when it meets one. Fictional words only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, fakeGoogle, readJSON } from './helpers.mjs';
import { validateAnswers, tidyAnswers, normaliseText, textCount, textAnswerError, TEXT_MAX, renderForm, collectAnswers } from '../site/api/latest/questionnaire.mjs';
import { createDataKey, sealField, encryptField, decryptField, isEncrypted, LONG_CELL } from '../site/api/latest/crypto.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { toRow, fromRow, headerRow, sheetQuestions } from '../site/api/latest/store.mjs';
import { validateOverrides, applyOverrides, createQuestionOverrides, memoryOverrides } from '../site/api/latest/question-overrides.mjs';
import { createEntryLog, memorySheet, validateEntry, checkStoredEntry } from '../site/api/latest/entry-log.mjs';
import { fitPayload, encodePayload, decodePayload, validatePayload, AREA_MAP, MAX_CHARS } from '../site/api/latest/doctor-link.mjs';
import { formatValue } from '../site/api/latest/results.mjs';
import { planImport } from '../site/api/latest/import-csv.mjs';
import { MEASURES } from '../site/api/latest/measures.mjs';
import { config } from '../site/api/latest/config.js';
import * as v07questionnaire from '../site/api/v0/v0.7/questionnaire.mjs';
import * as v07overrides from '../site/api/v0/v0.7/question-overrides.mjs';
import * as v07log from '../site/api/v0/v0.7/entry-log.mjs';
import { createDriveStore as createDriveStoreV07 } from '../site/api/v0/v0.7/drive-store.mjs';
import { decryptField as decryptFieldV07 } from '../site/api/v0/v0.7/crypto.mjs';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const note = Object.freeze({ id: 'note', type: 'text' });
const ok = (q, v) => validateAnswers([q], { [q.id]: v }).ok;
const why = (q, v) => validateAnswers([q], { [q.id]: v }).errors[0]?.message;

test('text: up to maxLength characters (500 by default), counted in code points; emoji count as one', () => {
  assert.equal(TEXT_MAX, 500);
  assert.ok(ok(note, 'a'.repeat(500)));
  assert.equal(why(note, 'a'.repeat(501)), 'Please keep it to 500 characters or fewer.');
  assert.ok(ok(note, '😀'.repeat(500)), '500 astral characters are 1000 UTF-16 units, and fit');
  assert.ok(!ok(note, '😀'.repeat(501)));
  assert.ok(ok(note, '👍🏽'.repeat(250)), 'a skin-tone emoji is two code points');
  assert.ok(!ok(note, '👍🏽'.repeat(250) + 'a'));
  const short = { ...note, maxLength: 10 };
  assert.ok(ok(short, 'abcdefghij'));
  assert.equal(why(short, 'abcdefghijk'), 'Please keep it to 10 characters or fewer.');
  // Counted once tidied: surrounding spaces are not counted.
  assert.ok(ok(note, '   ' + 'a'.repeat(500) + '\n\n'));
  assert.equal(textCount(note, ' 😀ab \r\n'), '3 of 500');
});

test('text: empty is no answer; anything but a string, control characters and half characters are refused', () => {
  for (const empty of [undefined, null, '', '   ', '\r\n\t ']) assert.ok(ok(note, empty), JSON.stringify(empty) + ' is no answer, and fine');
  for (const bad of [5, true, ['a'], { a: 1 }]) assert.equal(why(note, bad), 'Please write your answer as text.');
  for (const c of ['\u0000', '\u0007', '\u001b', '\u007f', '\u0085', '\u009f', '\r', '\v', '\f']) {
    assert.match(why(note, 'a' + c + 'b'), /only letters, numbers, punctuation, new lines and tabs/, JSON.stringify(c));
  }
  assert.ok(ok(note, 'line one\nline two\tafter a tab'), 'newline and tab are kept');
  assert.match(why(note, 'a\ud83d'), /part of a character is missing/);
  // Every other question still needs its answer.
  assert.equal(why({ id: 'n', type: 'number', min: 0, max: 5, step: 1 }, ''), 'Please answer this question.');
  assert.equal(textAnswerError(note, 'fine'), null);
});

test('text: CRLF becomes LF and the ends are trimmed; tidyAnswers leaves other answers alone', () => {
  assert.equal(normaliseText('  a\r\nb\r\n\r\nc  '), 'a\nb\n\nc');
  assert.deepEqual(tidyAnswers([note, { id: 'age', type: 'number' }], { note: ' x\r\ny ', age: 40 }), { note: 'x\ny', age: 40 });
  assert.deepEqual(tidyAnswers([note], { note: '  ' }), { note: null });
  assert.deepEqual(tidyAnswers([note], { note: 7 }), { note: 7 }, 'left for validation to refuse');
});

test('text: the plain form renders a labelled textarea with a count and reads the note back tidied', () => {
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
  const form = new El('form');
  const q = { ...note, section: 'Profile', text: 'Anything else? (fictional)', placeholder: 'For example' };
  renderForm(form, [q]);
  const area = made.find(e => e.tagName === 'TEXTAREA');
  const label = made.find(e => e.tagName === 'LABEL');
  const count = made.find(e => e.attrs.id === 'q-note-count');
  assert.equal(label.attrs.for, area.attrs.id);
  assert.equal(label.text, q.text, 'the wording as text');
  assert.equal(area.attrs.placeholder, 'For example');
  assert.equal(count.text, '0 of 500');
  area.value = ' hi 😀\r\nthere ';
  area.oninput();
  assert.equal(count.text, '10 of 500');
  form.querySelector = sel => (sel === '#q-note' ? area : null);
  assert.deepEqual(collectAnswers(form, [q]), { note: 'hi 😀\nthere' });
  area.value = '  ';
  assert.deepEqual(collectAnswers(form, [q]), { note: undefined });
});

test('text cells are padded: a cell does not show how long a note is, and older versions read a padded cell as before', async () => {
  const { key } = await createDataKey();
  const ctx = { sheet: 's', responseId: 'r1', fieldId: 'note', savedAt: '2026-12-14T10:00:00.000Z' };
  const long = await sealField(key, ctx, 'x'.repeat(70), { least: LONG_CELL });
  const longest = await sealField(key, ctx, '😀'.repeat(500), { least: LONG_CELL });
  const none = await sealField(key, ctx, null, { least: LONG_CELL });
  assert.equal(long.length, longest.length, 'a 70-character note and a 500-emoji note look alike');
  assert.equal(none.length, longest.length, 'and no note at all');
  assert.ok(long.length > LONG_CELL, 'padded to LONG_CELL bytes');
  assert.equal((await sealField(key, ctx, 'left')).length, (await sealField(key, ctx, null)).length, 'short values keep their 32-byte buckets');
  assert.equal(await decryptField(key, ctx, longest), '😀'.repeat(500));
  assert.equal(await decryptFieldV07(key, ctx, longest), '😀'.repeat(500), 'v0.7 opens a padded enc3 cell');
  const c2 = { sheet: 's', responseId: 'r1', fieldId: 'note' };
  const a = await encryptField(key, c2, 'short', { pad: true }), b = await encryptField(key, c2, 'y'.repeat(400), { pad: true });
  assert.equal(a.length, b.length, 'a short note and a long one look alike (review HC74-1)');
  assert.equal(b.length, (await encryptField(key, c2, null, { pad: true })).length);
  assert.equal(await decryptFieldV07(key, c2, b), 'y'.repeat(400), 'v0.7 opens a padded enc2 cell');
});

// A further sheet (B13): a fictional profile with an optional note.
const profileQs = [
  { id: 'knee', type: 'choice', options: [{ value: 'left' }, { value: 'right' }] },
  { id: 'profile_note', type: 'text', maxLength: 500 },
];
const NOTE = 'Fictional: “better” on stairs 😀\nslept <b>well</b>, A&E not needed';
const row = (n, answers) => ({ id: `profile-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Test Person 01 (synthetic)', answers });
const clearCells = cells => cells.filter(c => !isEncrypted(c));

test('a further sheet keeps a note exactly, encrypted, and no clear column ever holds it', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const profile = drive.sheet('profile', profileQs);
  await profile.save(row(1, { knee: 'left', profile_note: '  ' + NOTE.replace('\n', '\r\n') + '  ' }));
  await profile.save(row(2, { knee: 'right', profile_note: null }));
  await profile.save(row(3, { knee: 'right', profile_note: '😀'.repeat(500) }));
  await assert.rejects(profile.save(row(4, { knee: 'right', profile_note: 'a'.repeat(501) })), e => e.code === 'invalid_response');
  await assert.rejects(profile.save(row(4, { knee: 'right', profile_note: 'a\u0000b' })), e => e.code === 'invalid_response');
  await assert.rejects(profile.save(row(4, { knee: 'right', profile_note: 12 })), e => e.code === 'invalid_response');
  // The same row given again, untidied, is the same row.
  assert.deepEqual(await profile.save(row(1, { knee: 'left', profile_note: NOTE + '\r\n' })), { created: false });
  const read = await profile.list();
  assert.deepEqual(read.map(r => r.answers.profile_note), [NOTE, null, '😀'.repeat(500)], 'exactly the tidied string, and null for none');

  const id = [...fake.titles].find(([, title]) => title === 'Health check profile')[0];
  const [header, ...rows] = fake.sheets.get(id);
  assert.deepEqual(header, ['_row', 'response_id', 'saved_at', 'label', 'knee', 'profile_note']);
  for (const cells of rows) {
    assert.deepEqual(clearCells(cells).length, 4, 'only _row, response_id, saved_at and label are clear');
    assert.ok(isEncrypted(cells[5]), 'the note, an empty one too');
    for (const c of cells) for (const bit of ['better', 'stairs', 'slept', '😀', '<b>']) assert.ok(!String(c).includes(bit), 'never in clear: ' + bit);
  }
  assert.equal(rows[0][5].length, rows[2][5].length, 'a note\'s cell does not show its length');
});

test('a further sheet: sheetQuestions refuses a text question whose maxLength is out of range', () => {
  for (const maxLength of [0, 501, 2.5, '10']) assert.throws(() => sheetQuestions([{ id: 'n', type: 'text', maxLength }]), e => e.code === 'configuration');
  assert.equal(sheetQuestions([{ id: 'n', type: 'text', maxLength: 1 }]).length, 1);
});

// The main questionnaire with a note: the template's 18 and one text question (not counted in questionCount).
const noteQ = Object.freeze({ id: 'note', section: 'Wellbeing', text: 'Anything else to note? (fictional)', type: 'text', unit: '', confidential: false });
const withNote = [...questions, noteQ];
const answersFor = qs => Object.fromEntries(qs.map(q => [q.id, q.type === 'boolean' ? false : q.type === 'choice' ? q.options[0].value : q.type === 'text' ? undefined : q.min]));

test('the main sheet: a note is always encrypted (padded), whatever confidential says; a clear one is a changed record', async () => {
  const { key } = await createDataKey();
  const resp = { id: 'r-1', savedAt: '2026-12-14T10:00:00.000Z', label: 'Test entry (typed by hand)', answers: { ...answersFor(withNote), note: ' ' + NOTE + ' ' } };
  // Not encryptAll: the check page's way, where only confidential answers are encrypted. The note still is.
  const cells = await toRow(withNote, resp, key, 'sheet-1');
  const at = headerRow(withNote).indexOf('note');
  assert.ok(cells[at].startsWith('enc2:'));
  assert.ok(!cells.some(c => typeof c === 'string' && c.includes('stairs')));
  const empty = await toRow(withNote, { ...resp, answers: { ...resp.answers, note: undefined } }, key, 'sheet-1');
  assert.ok(empty[at].startsWith('enc2:'), 'an empty note is encrypted too, so a cell does not say whether there is one');
  await assert.rejects(toRow(withNote, resp, null, 'sheet-1'), e => e.code === 'key_needed');
  const back = await fromRow(withNote, headerRow(withNote), cells, key, 'sheet-1');
  assert.equal(back.answers.note, NOTE);
  assert.equal((await fromRow(withNote, headerRow(withNote), empty, key, 'sheet-1')).answers.note, null);
  const clear = [...cells]; clear[at] = 'typed in Drive';
  await assert.rejects(fromRow(withNote, headerRow(withNote), clear, key, 'sheet-1'), e => e.code === 'invalid_record');
});

test('the main sheet through the drive store: a check with a note saves, reads back exactly and inspects as encrypted', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions: withNote, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const base = { savedAt: '2026-12-14T10:00:00.000Z', label: 'Synthetic test visit' };
  const answers = answersFor(questions); // no note key at all: an optional answer not given
  await drive.save({ id: '7a3f0c4e-1b2d-4c5e-8f9a-0b1c2d3e4f50', ...base, answers });
  await drive.save({ id: '7a3f0c4e-1b2d-4c5e-8f9a-0b1c2d3e4f51', ...base, answers: { ...answers, note: NOTE + '\r\n' } });
  const history = await drive.history();
  assert.deepEqual(history.map(r => r.answers.note), [null, NOTE]);
  const [header, ...rows] = fake.sheets.get([...fake.titles].find(([, t]) => t === 'Health check answers')?.[0] ?? [...fake.sheets.keys()][0]);
  const at = header.indexOf('note');
  for (const cells of rows) {
    assert.ok(isEncrypted(cells[at]));
    assert.ok(!cells.some(c => String(c).includes('stairs')));
  }
  const seen = await drive.inspectStorage();
  assert.ok(seen.rows.every(r => isEncrypted(r[seen.headers.indexOf('note')])));
  // A check still has the template's 18: a note is not counted, and a wrong count is still refused.
  assert.throws(() => createDriveStore({ clientId: config.clientId, questions: withNote.slice(1), env: fake.env }), e => e.code === 'invalid_record');
});

test('your own questions: a text question is added, checked like the rest, and its answers are entries', async () => {
  const add = a => validateOverrides({ version: 1, hidden: [], changed: {}, added: [{ id: 'my-note', text: 'A note (fictional)', type: 'text', ...a }] }, { questions });
  assert.deepEqual(add({ maxLength: 200, placeholder: ' e.g. ', hint: 'Optional' }).added[0],
    { id: 'my-note', text: 'A note (fictional)', type: 'text', maxLength: 200, placeholder: 'e.g.', hint: 'Optional' });
  assert.deepEqual(add({}).added[0], { id: 'my-note', text: 'A note (fictional)', type: 'text' }, 'maxLength defaults to 500');
  for (const bad of [{ maxLength: 0 }, { maxLength: 501 }, { maxLength: 1.5 }, { min: 0 }, { options: [] },
    { areas: [{ area: 'left_knee', weight: 1, better: 'low' }] }, { placeholder: 'a\u0007' }, { hint: 'x'.repeat(121) }, { hint: 'a‮b' }]) {
    assert.throws(() => add(bad), e => e.code === 'invalid_overrides', JSON.stringify(bad));
  }
  // A template text question can have its wording changed, not body areas.
  assert.throws(() => validateOverrides({ version: 1, hidden: [], changed: { note: { areas: [] } }, added: [] }, { questions: withNote }), e => e.code === 'invalid_overrides');
  assert.deepEqual(validateOverrides({ version: 1, hidden: [], changed: { note: { text: 'Your note' } }, added: [] }, { questions: withNote }).changed, { note: { text: 'Your note' } });

  const own = createQuestionOverrides({ questions, debounceMs: 0 });
  own.attach(memoryOverrides({ delayMs: 0 }));
  const id = own.add({ text: 'Anything else? (fictional)', type: 'text', maxLength: 300 });
  await own.settle();
  const eff = applyOverrides(questions, null, own.document);
  const q = eff.questions.find(x => x.id === id);
  assert.deepEqual([q.type, q.maxLength, q.section, q.confidential], ['text', 300, 'Your own questions', true]);
  assert.throws(() => own.add({ text: 'Bad (fictional)', type: 'text', maxLength: 501 }), e => e.code === 'invalid_overrides');

  const log = createEntryLog({ questions: eff.all, history: eff.history, debounceMs: 0 });
  log.attach(memorySheet({ delayMs: 0 }));
  const e = log.record({ kind: 'answer', target: id, value: ' first\r\nnote ', source: 'edit' });
  assert.equal(e.value, 'first\nnote', 'tidied as it is recorded');
  assert.throws(() => log.record({ kind: 'answer', target: id, value: 'a'.repeat(301), source: 'edit' }), e => e.code === 'invalid_entry');
  assert.throws(() => log.record({ kind: 'answer', target: id, value: 42, source: 'edit' }), e => e.code === 'invalid_entry');
  assert.equal(log.record({ kind: 'answer', target: id, value: '   ', previous: 'first\nnote', source: 'edit' }).value, null, 'blank clears');
  await log.flush(); await log.settle();
  assert.deepEqual((await log.load()).map(x => x.value), ['first\nnote', null]);
  assert.deepEqual(log.skipped, []);
  // Read back without the question's definition (its file could not be read): still read, by its kind.
  assert.doesNotThrow(() => checkStoredEntry({ ...e }, { questions }));
  assert.equal(validateEntry({ kind: 'answer', target: id, value: 'x', source: 'edit' }, { questions: [{ id, type: 'text', recorded: true }] }).value, 'x');
  assert.throws(() => checkStoredEntry({ ...e, value: 'a\u0000b' }, { questions }), e => e.code === 'invalid_entry', 'a stored note is checked too');
});

test('CSV import takes measures only, never a text answer', () => {
  assert.ok(MEASURES.every(m => typeof m.min === 'number' && typeof m.step === 'number'), 'the catalogue is numbers');
  const plan = planImport('date,weight_kg,profile_note\n2026-12-01,80,"Fictional note"\n', { mapping: { date: 'date', weight_kg: 'weight_kg' } });
  assert.ok(plan.entries.every(e => e.kind === 'measure' && typeof e.value === 'number'));
});

test('the doctor link: a ticked note goes in full and counts towards the link\'s size; a bad one is refused', () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: 'c' + i, savedAt: new Date(Date.UTC(2026, 0, 1 + i * 7)).toISOString(),
    answers: { ...answersFor(questions), note: '😀'.repeat(400) + ' ' + i } }));
  const current = rows.at(-1);
  const plain = fitPayload(withNote, rows, current, new Set(questions.map(q => q.id)));
  const ticked = fitPayload(withNote, rows, current, new Set(withNote.map(q => q.id)));
  assert.equal(plain.limited, false);
  assert.equal(ticked.limited, true, 'the notes take room: fewer earlier checks fit');
  assert.ok(ticked.included < plain.included);
  assert.ok(encodePayload(ticked.data).length <= MAX_CHARS);
  assert.equal(decodePayload(encodePayload(ticked.data), withNote, AREA_MAP).c.at(-1).a.note, '😀'.repeat(400) + ' 39');
  assert.ok(!('note' in plain.data.c.at(-1).a), 'not sent unless ticked');
  const one = n => ({ v: 1, c: [{ t: '2026-12-14', a: { note: n } }] });
  for (const bad of ['', ' padded ', 'a'.repeat(501), 'a\u0000', 5, 'x\r\ny']) assert.throws(() => validatePayload(one(bad), withNote, AREA_MAP), /Not a valid doctor link/, JSON.stringify(bad));
  assert.equal(formatValue(noteQ, '<b>x</b>'), '<b>x</b>', 'as given, for textContent');
  // The doctor view renders every answer with textContent; no page sets HTML.
  const page = readFileSync(new URL('../site/js/doctor-page.mjs', import.meta.url), 'utf8');
  assert.match(page, /e\.textContent = text/);
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML|outerHTML/);
});

test('storage.json says answers may include free text, encrypted', () => {
  const storage = readJSON('site/api/latest/data/storage.json');
  assert.match(JSON.stringify(storage), /free text/);
});

// What v0.7 (frozen) does with a text question, so a person who opens an older page loses nothing badly.
test('v0.7 and a text answer: its own questions file is unreadable but never written over; text entries are left out, not fatal', async () => {
  // validateAnswers: an unknown type has no check of its own, so a non-empty note passes and an empty one is "unanswered".
  assert.ok(v07questionnaire.validateAnswers([note], { note: 'a note' }).ok);
  assert.ok(!v07questionnaire.validateAnswers([note], { note: null }).ok);
  // The person's own questions: v0.8 writes a text question; v0.7 cannot read the file, shows the template's questions,
  // and refuses to write over it.
  const saved = validateOverrides({ version: 1, hidden: ['caffeine_drinks'], changed: {}, added: [{ id: 'my-note', text: 'A note (fictional)', type: 'text' }] }, { questions });
  assert.throws(() => v07overrides.validateOverrides(saved, { questions }), e => e.code === 'invalid_overrides');
  const backend = memoryOverrides({ delayMs: 0 });
  await backend.write(saved);
  const older = v07overrides.createQuestionOverrides({ questions, debounceMs: 0 });
  older.attach(backend);
  const eff = await older.load();
  assert.equal(older.unreadable, true);
  assert.equal(eff.questions.length, questions.length, 'the template\'s questions');
  assert.throws(() => older.hide('sleep_hours'), e => e.code === 'unreadable', 'nothing written over the file');
  assert.deepEqual(await backend.read(), saved);
  // The entry log: an entry answering the note is read back as "your own question" of unknown kind, which in v0.7 is a
  // number or a choice: free words are left out and listed in skipped; every other entry still reads.
  const sheet = memorySheet({ delayMs: 0 });
  const newer = createEntryLog({ questions: applyOverrides(questions, null, saved).all, debounceMs: 0 });
  newer.attach(sheet);
  newer.record({ kind: 'answer', target: 'my-note', value: 'Fictional words', source: 'edit' });
  newer.record({ kind: 'answer', target: 'sleep_hours', value: 7, source: 'edit' });
  await newer.flush(); await newer.settle();
  const log07 = v07log.createEntryLog({ questions, debounceMs: 0 });
  log07.attach(sheet);
  const read = await log07.load();
  assert.deepEqual(read.map(e => e.target), ['sleep_hours']);
  assert.equal(log07.skipped.length, 1);
  // v0.8 reads both.
  const log08 = createEntryLog({ questions, debounceMs: 0 });
  log08.attach(sheet);
  assert.deepEqual((await log08.load()).map(e => e.target), ['my-note', 'sleep_hours'], 'v0.8 reads it even without the questions file');
});

test('v0.7 and a further sheet with a note: it reads every note, and an empty one only if the site marks the question optional', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env });
  await drive.signIn();
  await drive.grantDrive();
  const profile = drive.sheet('profile', profileQs);
  await profile.save(row(1, { knee: 'left', profile_note: NOTE }));
  const older = createDriveStoreV07({ clientId: config.clientId, questions, env: fake.env });
  await older.signIn();
  await older.grantDrive();
  assert.deepEqual((await older.sheet('profile', profileQs).list()).map(r => r.answers.profile_note), [NOTE], 'the padded cell reads exactly');
  await profile.save(row(2, { knee: 'right', profile_note: null }));
  await assert.rejects(older.sheet('profile', profileQs).list(), e => e.code === 'invalid_response', 'v0.7 calls an empty note unanswered, and refuses the whole read');
  const optional = profileQs.map(q => (q.type === 'text' ? { ...q, optional: true } : q));
  assert.deepEqual((await older.sheet('profile', optional).list()).map(r => r.answers.profile_note), [NOTE, null]);
});
