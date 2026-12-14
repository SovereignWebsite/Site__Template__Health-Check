// v0.8: typed results. A score typed in from an old paper test instead of answering a further sheet's questions
// (B13: sheet(name, questions, { typedScore })). The declaration, the score's bounds and step, the date's bounds and
// time zone, never answers and a typed score together, the round trip, what is encrypted and what stays clear, delete,
// how list() marks a typed row, and what v0.7 (frozen) does when it reads a sheet holding one. Fictional data only;
// no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { questions, fakeGoogle, readJSON } from './helpers.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { DemoStore, sheetRowOk, FIXED_COLUMNS } from '../site/api/latest/store.mjs';
import { createDataKey, importDataKey, isEncrypted, decryptField, TYPED_CELL } from '../site/api/latest/crypto.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { checkTypedScore, typedScoreError, canonicalScore, typedDateError, isRealDate, localToday, noonOf, typedAnswersOk,
  typedRecordOk, TYPED_SOURCE } from '../site/api/latest/typed-score.mjs';
import { config } from '../site/api/latest/config.js';
import { createDriveStore as createDriveStoreV07 } from '../site/api/v0/v0.7/drive-store.mjs';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

// A fictional knee score sheet: two questions and an optional note, and the paper score the site declares.
const scoreQs = [
  { id: 'stairs', type: 'scale', min: 0, max: 4, step: 1 },
  { id: 'walk', type: 'choice', options: [{ value: 'easy' }, { value: 'hard' }] },
  { id: 'score_note', type: 'text', optional: true },
];
const DECL = Object.freeze({ label: 'Short Knee Score', min: 0, max: 100, step: 1, earliest: '1990-01-01' });
const LABEL = 'Test Person 01 (synthetic)';
const answered = (n, answers = { stairs: 2, walk: 'easy', score_note: null }) => ({ id: `score-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: LABEL, answers });
const typedIn = (n, extra = {}) => ({ id: `paper-${n}`, label: LABEL, date: '2019-05-03', score: 72, ...extra });
const nulls = Object.freeze({ stairs: null, walk: null, score_note: null });
const shift = (days, now = new Date()) => { const d = new Date(now); d.setDate(d.getDate() + days); return localToday(d); };

async function signedIn(env) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const sheetOf = (fake, title = 'Health check scores') => fake.sheets.get([...fake.titles].find(([, t]) => t === title)[0]);

test('the declaration: finite numbers, min below max, step above 0, whole ends when step is 1, earliest a real date', async () => {
  assert.deepEqual(checkTypedScore(DECL, scoreQs), DECL);
  assert.ok(Object.isFrozen(checkTypedScore(DECL, scoreQs)));
  assert.deepEqual(checkTypedScore({ ...DECL, min: 0.5, max: 10, step: 0.5 }, scoreQs).step, 0.5);
  const bad = [
    null, [], 'Short Knee Score', { ...DECL, extra: 1 },
    { ...DECL, label: '' }, { ...DECL, label: '   ' }, { ...DECL, label: 'x'.repeat(121) }, { ...DECL, label: 'a\u0007b' }, { ...DECL, label: 5 },
    { ...DECL, min: NaN }, { ...DECL, max: Infinity }, { ...DECL, step: -Infinity }, { ...DECL, min: '0' }, { ...DECL, max: undefined },
    { ...DECL, min: 100, max: 100 }, { ...DECL, min: 101 }, { ...DECL, step: 0 }, { ...DECL, step: -1 },
    { ...DECL, min: 0.5 }, { ...DECL, max: 99.5 }, { ...DECL, max: 2e6 }, { ...DECL, step: 1e-7 },
    { ...DECL, earliest: '1990-02-30' }, { ...DECL, earliest: '1990-1-1' }, { ...DECL, earliest: '' }, { ...DECL, earliest: undefined },
  ];
  for (const decl of bad) assert.throws(() => checkTypedScore(decl, scoreQs), e => e.code === 'configuration', JSON.stringify(decl));
  // The first question carries a typed score, so its answer must never be an object.
  assert.throws(() => checkTypedScore(DECL, [{ id: 'kind', type: 'entry' }]), e => e.code === 'configuration');
  assert.throws(() => checkTypedScore(DECL, []), e => e.code === 'configuration');
  // Through the drive store, and the in-memory twin: a bad declaration is a configuration refusal when the sheet opens.
  const drive = await signedIn(fakeGoogle().env);
  assert.throws(() => drive.sheet('scores', scoreQs, { typedScore: { ...DECL, step: 0 } }), e => e.code === 'configuration');
  assert.throws(() => drive.sheet('scores', [{ id: 'kind', type: 'entry' }], { typedScore: DECL }), e => e.code === 'configuration');
  assert.equal(drive.sheet('scores', scoreQs).saveTyped.length, 1, 'every sheet has saveTyped');
  await assert.rejects(drive.sheet('scores', scoreQs).saveTyped(typedIn(1)), e => e.code === 'configuration', 'only a sheet that declares one takes it');
  const demo = new DemoStore({ questions });
  await demo.signIn();
  assert.throws(() => demo.openSheet('scores', scoreQs, { typedScore: { ...DECL, min: 200 } }), e => e.code === 'configuration');
  assert.deepEqual(demo.openSheet('scores', scoreQs, { typedScore: DECL }).typedScore, DECL);
  assert.equal(demo.openSheet('scores', scoreQs).typedScore, null);
});

test('the score: within min to max and on a step; kept on the scale exactly', async () => {
  for (const s of [0, 1, 72, 100]) assert.equal(typedScoreError(DECL, s), null, String(s));
  assert.equal(typedScoreError(DECL, -1), 'Please enter a score from 0 to 100.');
  assert.equal(typedScoreError(DECL, 100.0001), 'Please enter a score from 0 to 100.');
  assert.equal(typedScoreError(DECL, 72.5), 'Please enter a whole number.');
  for (const s of [NaN, Infinity, '72', null, undefined, true]) assert.equal(typedScoreError(DECL, s), 'Please enter the score as a number.');
  const half = { ...DECL, min: 0, max: 10, step: 0.5 };
  assert.equal(typedScoreError(half, 7.5), null);
  assert.equal(typedScoreError(half, 7.25), 'Please enter a multiple of 0.5.');
  const tenth = { ...DECL, min: 0, max: 1, step: 0.1 };
  assert.equal(typedScoreError(tenth, 0.1 + 0.2), null);
  assert.equal(canonicalScore(tenth, 0.1 + 0.2), 0.3, 'stored as 0.3, not 0.30000000000000004');
  const offset = { ...DECL, min: 3, max: 30, step: 3 };
  assert.equal(typedScoreError(offset, 4), 'Please enter a multiple of 3.', 'steps count from min');
  assert.equal(typedScoreError(offset, 6), null);

  const drive = await signedIn(fakeGoogle().env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  for (const score of [-1, 101, 72.5, '72', null]) await assert.rejects(sheet.saveTyped(typedIn(1, { score })), e => e.code === 'invalid_response', String(score));
  assert.deepEqual(await sheet.list(), [], 'nothing written by a refusal');
  await sheet.saveTyped(typedIn(1, { score: 0 }));
  await sheet.saveTyped(typedIn(2, { score: 100 }));
  assert.deepEqual((await sheet.list()).map(r => r.score), [0, 100]);
});

test('the date: a real date from earliest to today; saved_at is that date at local noon', async () => {
  for (const d of ['2019-05-03', '2000-02-29', '1990-01-01']) assert.ok(isRealDate(d), d);
  for (const d of ['2019-02-29', '1900-02-29', '2019-13-01', '2019-00-10', '2019-04-31', '2019-04-00', '19-05-03', '2019-5-3', '2019/05/03', ' 2019-05-03', 20190503, null, '0999-01-01'])
    assert.ok(!isRealDate(d), String(d));
  const now = new Date();
  assert.equal(typedDateError(DECL, DECL.earliest), null, 'earliest itself');
  assert.equal(typedDateError(DECL, '1989-12-31'), 'Please give a date from 1990-01-01.');
  assert.equal(typedDateError(DECL, localToday(now), now), null, 'today');
  assert.equal(typedDateError(DECL, shift(1, now), now), 'Please give a date no later than today.');
  assert.match(typedDateError(DECL, '2019-02-30'), /real date/);
  // Local noon, whatever the time zone (checked in a child process for each zone).
  const at = new Date(noonOf('2019-05-03'));
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes(), at.getSeconds(), at.getMilliseconds()], [2019, 4, 3, 12, 0, 0, 0]);
  const typed = fileURLToPath(new URL('../site/api/latest/typed-score.mjs', import.meta.url));
  const script = `import(${JSON.stringify(typed)}).then(m => { const iso = m.noonOf('2019-05-03'); const d = new Date(iso);
    const ok = m.typedAnswersOk([{ id: 'a', type: 'number', min: 0, max: 1, step: 1 }], { label: 'S', min: 0, max: 100, step: 1, earliest: '1990-01-01' },
      { a: { typed: { score: 5, source: 'typed from paper', date: '2019-05-03', note: null } } }, iso);
    console.log(JSON.stringify({ iso, local: [d.getDate(), d.getHours()], ok, today: m.localToday(new Date(Date.UTC(2026, 11, 14, 11, 30))) })); });`;
  const zones = { 'Pacific/Kiritimati': ['2019-05-02T22:00:00.000Z', '2026-12-15'], 'Pacific/Pago_Pago': ['2019-05-03T23:00:00.000Z', '2026-12-14'],
    'America/Los_Angeles': ['2019-05-03T19:00:00.000Z', '2026-12-14'], 'Europe/London': ['2019-05-03T11:00:00.000Z', '2026-12-14'], UTC: ['2019-05-03T12:00:00.000Z', '2026-12-14'] };
  for (const [tz, [iso, today]] of Object.entries(zones)) {
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(JSON.parse(out.stdout), { iso, local: [3, 12], ok: true, today }, tz);
  }

  const drive = await signedIn(fakeGoogle().env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  for (const date of ['1989-12-31', shift(1), '2019-02-29', '2019-5-3', '', undefined, new Date(2019, 4, 3)]) {
    await assert.rejects(sheet.saveTyped(typedIn(1, { date })), e => e.code === 'invalid_response', String(date));
  }
  await sheet.saveTyped(typedIn(1, { date: DECL.earliest }));
  await sheet.saveTyped(typedIn(2, { date: localToday() }));
  const [first, second] = await sheet.list();
  assert.equal(first.savedAt, noonOf('1990-01-01'));
  assert.equal(first.date, '1990-01-01');
  assert.equal(second.date, localToday());
  assert.equal(new Date(second.savedAt).getHours(), 12);
});

test('never both: a row has its answers or a typed score; save() and append() take answers only', async () => {
  const typedRowOf = (answers) => ({ ...answered(1), savedAt: noonOf('2019-05-03'), answers });
  const record = { typed: { score: 72, source: TYPED_SOURCE, date: '2019-05-03', note: null } };
  assert.ok(sheetRowOk(scoreQs, typedRowOf({ stairs: record, walk: null, score_note: null }), null, DECL));
  assert.ok(!sheetRowOk(scoreQs, typedRowOf({ stairs: record, walk: null, score_note: null })), 'not without the declaration');
  assert.ok(!sheetRowOk(scoreQs, typedRowOf({ stairs: record, walk: 'easy', score_note: null }), null, DECL), 'a typed score and an answer');
  assert.ok(!sheetRowOk(scoreQs, typedRowOf({ stairs: record, walk: null, score_note: 'a note' }), null, DECL), 'a typed score and an answered note');
  assert.ok(!sheetRowOk(scoreQs, typedRowOf({ stairs: null, walk: null, score_note: null }), null, DECL), 'neither');
  assert.ok(!sheetRowOk(scoreQs, { ...typedRowOf({ stairs: record, walk: null, score_note: null }), savedAt: '2019-05-05T12:00:00.000Z' }, null, DECL),
    'saved_at must be the record\'s date at a noon');
  for (const bad of [{ ...record.typed, source: 'typed' }, { ...record.typed, score: 101 }, { ...record.typed, date: '1980-01-01' }, { ...record.typed, note: ' x ' },
    { ...record.typed, extra: 1 }, { score: 72, source: TYPED_SOURCE, date: '2019-05-03' }]) {
    assert.ok(!typedRecordOk(DECL, { typed: bad }), JSON.stringify(bad));
  }
  assert.ok(!typedAnswersOk(scoreQs, DECL, { stairs: { typed: record.typed, more: 1 }, walk: null, score_note: null }, noonOf('2019-05-03')));
  // The in-memory store refuses to write both.
  const demo = new DemoStore({ questions });
  await demo.signIn();
  await demo.grantDrive();
  demo.useKey((await createDataKey()).key);
  const handle = demo.openSheet('scores', scoreQs, { typedScore: DECL });
  await assert.rejects(handle.save(typedRowOf({ stairs: record, walk: 'easy', score_note: null })), e => e.code === 'invalid_response');
  await handle.save(typedRowOf({ stairs: record, walk: null, score_note: null }));
  // The drive store: a row marked typed, or with a record as an answer, is refused by save() and append().
  const drive = await signedIn(fakeGoogle().env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await assert.rejects(sheet.save({ ...answered(1), typed: true, score: 72 }), e => e.code === 'invalid_response');
  await assert.rejects(sheet.save({ ...answered(1), answers: { stairs: record, walk: null, score_note: null } }), e => e.code === 'invalid_response');
  await assert.rejects(sheet.append([{ ...answered(1), score: 72 }]), e => e.code === 'invalid_response');
  await assert.rejects(sheet.saveTyped({ ...typedIn(1), answers: { stairs: 2 } }), e => e.code === 'invalid_response', 'saveTyped takes no answers');
  assert.deepEqual(await sheet.list(), []);
});

test('round trip: saved, read back marked typed, the same row again is one row, another with the same id a conflict', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await sheet.save(answered(1));
  assert.deepEqual(await sheet.saveTyped(typedIn(1, { note: '  Fictional: done at the clinic\r\nin pencil  ' })), { created: true });
  assert.deepEqual(await sheet.saveTyped(typedIn(2, { note: '   ' })), { created: true });
  assert.deepEqual(await sheet.saveTyped(typedIn(3, { note: '😀'.repeat(500) })), { created: true });
  await assert.rejects(sheet.saveTyped(typedIn(4, { note: 'a'.repeat(501) })), e => e.code === 'invalid_response');
  await assert.rejects(sheet.saveTyped(typedIn(4, { note: 'a\u0000b' })), e => e.code === 'invalid_response');
  await assert.rejects(sheet.saveTyped(typedIn(4, { label: 'Real person' })), e => e.code === 'invalid_response', 'the label rule applies');
  await assert.rejects(sheet.saveTyped(typedIn(4, { id: 'not ok' })), e => e.code === 'invalid_response');
  assert.deepEqual(await sheet.saveTyped(typedIn(1, { note: 'Fictional: done at the clinic\nin pencil' })), { created: false }, 'the same row, tidied, again');
  await assert.rejects(sheet.saveTyped(typedIn(1, { score: 73 })), e => e.code === 'conflict');
  await assert.rejects(sheet.saveTyped({ ...typedIn(1), id: 'score-1' }), e => e.code === 'conflict', 'an answered row\'s id');
  await assert.rejects(sheet.save({ ...answered(1), id: 'paper-1' }), e => e.code === 'conflict', 'a typed row\'s id');
  const list = await sheet.list();
  assert.deepEqual(list[0], answered(1), 'an answered row is as before, with no typed mark');
  assert.ok(!('typed' in list[0]));
  assert.deepEqual(list[1], { id: 'paper-1', savedAt: noonOf('2019-05-03'), label: LABEL, answers: nulls, typed: true, score: 72, source: 'typed from paper',
    date: '2019-05-03', note: 'Fictional: done at the clinic\nin pencil' });
  assert.equal(list[2].note, null, 'a blank note is none');
  assert.equal(list[3].note, '😀'.repeat(500));
  // Read again by a fresh drive store, as another page would.
  const again = await signedIn(fake.env);
  assert.deepEqual(await again.sheet('scores', scoreQs, { typedScore: DECL }).list(), list);
  // A handle opened without the declaration does not guess: a typed row there is a changed record.
  await assert.rejects(again.sheet('scores', scoreQs).list(), e => e.code === 'invalid_record');
});

test('stored: the score, source, date and note sealed in the first question\'s cell; nothing new in clear; every row looks alike', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const plain = drive.sheet('plain', scoreQs);
  await plain.save(answered(1));
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await sheet.save(answered(1));
  await sheet.save(answered(2, { stairs: 4, walk: 'hard', score_note: null }));
  await sheet.saveTyped(typedIn(1, { score: 72, note: 'Fictional pencil note' }));
  await sheet.saveTyped(typedIn(2, { score: 5, note: null }));
  await sheet.saveTyped(typedIn(3, { score: 100, note: '😀'.repeat(500) }));
  await sheet.saveTyped(typedIn(4, { score: 100, note: '"'.repeat(500) }));
  const [header, ...rows] = sheetOf(fake);
  assert.deepEqual(header, sheetOf(fake, 'Health check plain')[0], 'the same header as a sheet without typed scores: no new column');
  assert.deepEqual(header, ['_row', ...FIXED_COLUMNS, 'stairs', 'walk', 'score_note']);
  const lengths = rows.map(r => r.slice(4).map(c => c.length));
  for (const cells of rows) {
    assert.equal(cells.filter(c => !isEncrypted(c)).length, 4, 'only _row, response_id, saved_at and label are clear');
    for (const c of cells.slice(4)) assert.ok(String(c).startsWith('enc3:'));
    assert.equal(cells[3], LABEL, 'the site\'s own label');
    for (const c of cells.slice(2)) for (const bit of ['typed', 'paper', 'pencil', 'Short Knee', '😀']) assert.ok(!String(c).includes(bit), 'never in clear: ' + bit);
  }
  // The carrier cell (the first question's) is TYPED_CELL bytes in every row, answered or typed, with any note.
  assert.equal(new Set(lengths.map(l => l[0])).size, 1, 'the first question\'s cell: one size for every row');
  assert.ok(lengths[0][0] > TYPED_CELL);
  // The other cells of a typed row are empty answers, the size of a short answer.
  assert.deepEqual(new Set(lengths.map(l => l[1])).size, 1);
  assert.deepEqual(new Set(lengths.map(l => l[2])).size, 1);
  // A sheet without the declaration keeps its cells as before (no TYPED_CELL padding).
  assert.ok(sheetOf(fake, 'Health check plain')[1][4].length < lengths[0][0]);
  // What the carrier cell holds, opened with the key: the record and nothing more.
  const id = [...fake.titles].find(([, t]) => t === 'Health check scores')[0];
  const key = await importDataKey(JSON.parse([...fake.files.values()].find(f => f.name === 'health-check-data-key.json').content));
  const open = (r, c, fieldId) => decryptField(key, { sheet: id, responseId: r[1], fieldId, savedAt: r[2] }, r[c]);
  assert.deepEqual(await open(rows[2], 4, 'stairs'), { typed: { score: 72, source: TYPED_SOURCE, date: '2019-05-03', note: 'Fictional pencil note' } });
  assert.equal(await open(rows[2], 5, 'walk'), null);
  assert.equal(await open(rows[2], 6, 'score_note'), null, 'the note is in the record, not in the note question\'s cell');
  assert.equal(await open(rows[0], 4, 'stairs'), 2);
  // Clear: a typed row's saved_at is its paper date at local noon, earlier than the rows appended before it.
  assert.equal(rows[2][2], noonOf('2019-05-03'));
});

test('delete and change: a typed row is removed like any row; a change is a remove, then a new save', async () => {
  const demo = createRehearsal();
  const drive = createDriveStore({ clientId: demo.driveClientId, questions, env: demo.driveEnv });
  await drive.signIn();
  await drive.grantDrive();
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await sheet.save(answered(1));
  await sheet.saveTyped(typedIn(1));
  await sheet.saveTyped(typedIn(2, { score: 40 }));
  await assert.rejects(sheet.remove(['paper-9']), e => e.code === 'unknown_row');
  const out = await sheet.remove(['paper-1']);
  assert.equal(out.removed, 1);
  assert.deepEqual(out.rows.map(r => [r.id, r.typed ?? false]), [['score-1', false], ['paper-2', true]]);
  // A change: the same id, a corrected score, after the old row is removed.
  await assert.rejects(sheet.saveTyped(typedIn(2, { score: 45 })), e => e.code === 'conflict');
  await sheet.remove(['paper-2']);
  await sheet.saveTyped(typedIn(2, { score: 45, note: 'Fictional: corrected' }));
  const list = await sheet.list();
  assert.deepEqual(list.map(r => [r.id, r.score ?? null, r.note ?? null]), [['score-1', null, null], ['paper-2', 45, 'Fictional: corrected']]);
  // Both kinds go together in one remove.
  assert.deepEqual((await sheet.remove(['score-1', 'paper-2'])).rows, []);
});

test('list() marks typed rows; former() carries them over marked the same', async () => {
  const drive = await signedIn(fakeGoogle().env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await sheet.save(answered(1));
  await sheet.saveTyped(typedIn(1, { score: 12 }));
  const list = await sheet.list();
  assert.deepEqual(list.map(r => ({ typed: r.typed, score: r.score, source: r.source })),
    [{ typed: undefined, score: undefined, source: undefined }, { typed: true, score: 12, source: 'typed from paper' }]);
  assert.deepEqual(list[1].answers, nulls, 'no answers');
  assert.deepEqual(await sheet.former(), { items: [], unreadable: 0 });
});

test('storage.json and the guide describe typed results', () => {
  const storage = JSON.stringify(readJSON('site/api/latest/data/storage.json'));
  assert.match(storage, /typed from paper/);
  const guide = readFileSync(new URL('../docs/api-guide.md', import.meta.url), 'utf8');
  assert.match(guide, /## Typed results \(v0\.8\)/);
  assert.match(readFileSync(new URL('../site/api/v0/v0.8/notes/release.md', import.meta.url), 'utf8'), /[Tt]yped results/);
});

// What v0.7 (frozen) does with a sheet holding a typed row: it refuses to read it (whole), so it cannot save or delete
// in it either; it never rewrites or removes a row. It can still append answered rows, which v0.8 reads.
test('v0.7 and a typed row: list, save and remove are refused, nothing is written over; append still adds answered rows', async () => {
  const fake = fakeGoogle();
  const drive = await signedIn(fake.env);
  const sheet = drive.sheet('scores', scoreQs, { typedScore: DECL });
  await sheet.save(answered(1));
  const optional = scoreQs; // the note is optional: true already, as v0.8's text guidance says
  const older = createDriveStoreV07({ clientId: config.clientId, questions, env: fake.env });
  await older.signIn();
  await older.grantDrive();
  // Before any typed row, v0.7 reads the sheet as before: no new column, and v0.7 ignores the typedScore option.
  assert.deepEqual(await older.sheet('scores', optional, { typedScore: DECL }).list(), [answered(1)]);
  assert.equal(older.sheet('scores', optional).saveTyped, undefined, 'v0.7 has no saveTyped');

  await sheet.saveTyped(typedIn(1, { note: 'Fictional note' }));
  const before = JSON.stringify(sheetOf(fake));
  const old = older.sheet('scores', optional, { typedScore: DECL });
  await assert.rejects(old.list(), e => e.code === 'invalid_response', 'v0.7 calls the typed row incomplete, and refuses the whole read');
  await assert.rejects(old.save(answered(3)), e => e.code === 'invalid_response', 'save reads first, so it is refused too');
  await assert.rejects(old.remove(['score-1']), e => e.code === 'invalid_response', 'so is a delete');
  assert.equal(JSON.stringify(sheetOf(fake)), before, 'not a byte written');
  // append() reads nothing first: v0.7 adds an answered row beside the typed one, and v0.8 reads both.
  assert.deepEqual(await old.append([answered(2)]), { created: 1 });
  const list = await sheet.list();
  assert.deepEqual(list.map(r => [r.id, r.typed ?? false]), [['score-1', false], ['paper-1', true], ['score-2', false]]);
  assert.equal(list[1].note, 'Fictional note');
  await assert.rejects(old.list(), e => e.code === 'invalid_response', 'still refused while a typed row is there');
});
