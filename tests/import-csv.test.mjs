// Plan item B7: import measurements from a CSV file the person chooses, as dated entries in the change log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readJSON } from './helpers.mjs';
import { planImport, parseCsv, guessMeasure, MAX_IMPORT_ROWS, ImportError } from '../site/api/latest/import-csv.mjs';
import { MEASURES, measureValueOk, toStep, formatMeasure } from '../site/api/latest/measures.mjs';
import { createEntryLog, memorySheet, validateEntry, checkStoredEntry, toItem, fromItem, latest, timeline, EntryLogError, MAX_APPEND, ENTRY_QUESTIONS } from '../site/api/latest/entry-log.mjs';
import { changeRows } from '../site/js/entry-view.mjs';
import { measureSeries } from '../site/js/import-view.mjs';

const now = new Date('2026-12-14T10:00:00Z');
const day = iso => { const t = new Date(iso); return [t.getFullYear(), t.getMonth() + 1, t.getDate()]; };

test('the measures catalogue: data/measures.json is the same list the entry log checks against', () => {
  assert.deepEqual(readJSON('site/api/latest/data/measures.json').measures, MEASURES.map(m => ({ ...m })));
  const w = MEASURES.find(m => m.id === 'weight_kg');
  assert.ok(measureValueOk(w, 82.4));
  assert.ok(!measureValueOk(w, 82.43), 'off the step');
  assert.ok(!measureValueOk(w, 19.9) && !measureValueOk(w, 300.1) && !measureValueOk(w, NaN) && !measureValueOk(w, '82'));
  assert.equal(toStep(w, 82.4300001), 82.4);
  assert.equal(formatMeasure(MEASURES.find(m => m.id === 'steps_per_day'), 8400), '8,400 steps a day');
});

test('parser: ISO, DD/MM/YYYY and YYYY-MM-DD HH:MM dates, quotes, semicolons and a byte order mark', () => {
  const iso = planImport('Date,Weight\n2026-01-03,82.4\n2026-01-04,82.1\n', { now });
  assert.equal(iso.dateFormat, 'iso');
  assert.deepEqual(iso.entries.map(e => [e.target, e.value, day(e.observedAt)]), [['weight_kg', 82.4, [2026, 1, 3]], ['weight_kg', 82.1, [2026, 1, 4]]]);
  assert.ok(iso.entries.every(e => e.source === 'import' && e.kind === 'measure' && e.previous === null));
  const dmy = planImport('﻿when;kg;note\n03/01/2026;82,4;"a; b"\n13/01/2026;81,9;\n', { now });
  assert.equal(dmy.dateFormat, 'dmy', '13/01 can only be day first');
  assert.deepEqual(dmy.entries.map(e => [e.value, day(e.observedAt)]), [[82.4, [2026, 1, 3]], [81.9, [2026, 1, 13]]]);
  const timed = planImport('Timestamp,Resting HR\n2026-01-03 07:30,61\n', { now });
  const t = new Date(timed.entries[0].observedAt);
  assert.deepEqual([t.getHours(), t.getMinutes()], [7, 30], 'a time without a zone is local time');
  assert.deepEqual(parseCsv('a,"b ""c""",d\r\n1,2,3').rows, [['a', 'b "c"', 'd'], ['1', '2', '3']]);
});

test('parser: units by header and in cells; pounds and minutes converted; out of range and bad numbers skipped with reasons', () => {
  assert.deepEqual(guessMeasure('Weight (lbs)'), ['weight_kg', 'lb']);
  assert.deepEqual(guessMeasure('Body weight kg'), ['weight_kg', 'kg']);
  assert.deepEqual(guessMeasure('Heart rate'), ['resting_heart_rate_bpm', 'bpm']);
  assert.deepEqual(guessMeasure('Daily steps'), ['steps_per_day', 'steps']);
  assert.deepEqual(guessMeasure('Sleep minutes'), ['sleep_hours', 'min']);
  assert.equal(guessMeasure('Mood'), null);
  const p = planImport('Date,Weight (lbs),Sleep (min),Steps\n2026-01-03,181.5,450,"8,400"\n2026-01-04,82 kg,abc,12\n2026-01-05,9999,30,\n', { now });
  const v = Object.fromEntries(p.entries.filter(e => day(e.observedAt)[2] === 3).map(e => [e.target, e.value]));
  assert.deepEqual(v, { weight_kg: 82.3, sleep_hours: 7.5, steps_per_day: 8400 });
  assert.ok(p.entries.some(e => e.target === 'weight_kg' && e.value === 82 && day(e.observedAt)[2] === 4), '82 kg in a pounds column is read as kg');
  const reasons = p.skipped.map(s => s.line + ' ' + s.reason).join('\n');
  assert.match(reasons, /3 "abc" is not a number\./);
  assert.match(reasons, /4 Weight 9999 lb is outside 20 to 300 kg\./);
  assert.ok(p.rounded >= 1);
  // The person's choice wins over the header.
  const chosen = planImport('Date,Value\n2026-01-03,180\n', { now, mapping: { 1: 'weight_kg:lb' } });
  assert.equal(chosen.entries[0].value, 81.6);
  assert.match(planImport('Date,Value\n2026-01-03,180\n', { now }).error, /No column was recognised/);
  assert.throws(() => planImport('Date,Value\n2026-01-03,1\n', { now, mapping: { 1: 'blood_sugar' } }), ImportError);
});

test('parser: ambiguous dates are refused until the person picks the format', () => {
  const text = 'Date,Weight\n03/04/2026,80\n05/06/2026,81\n';
  const p = planImport(text, { now });
  assert.equal(p.ambiguous, true);
  assert.equal(p.entries.length, 0);
  assert.match(p.error, /Choose the date format/);
  assert.deepEqual(day(planImport(text, { now, dateFormat: 'dmy' }).entries[0].observedAt), [2026, 4, 3]);
  assert.deepEqual(day(planImport(text, { now, dateFormat: 'mdy' }).entries[0].observedAt), [2026, 3, 4]);
  // Unreadable or future dates are skipped, each with its reason.
  const bad = planImport('Date,Weight\n31/02/2026,80\n2027-06-01,80\n,80\n2026-01-01,80\n', { now });
  assert.deepEqual(bad.skipped.map(s => s.reason), ['The date "31/02/2026" could not be read.', 'The date is in the future.', 'No date.']);
  assert.equal(bad.entries.length, 1);
  assert.match(planImport('Weight\n80\n', { now }).error, /No column of dates/);
  assert.match(planImport('', { now }).error, /no rows/);
});

test('parser: rows are capped, and the file is never evaluated: formula-like cells stay text and are skipped', () => {
  const many = 'Date,Steps\n' + Array.from({ length: MAX_IMPORT_ROWS + 20 }, (_, i) => new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10) + ',' + (1000 + i)).join('\n');
  const p = planImport(many, { now });
  assert.equal(p.rows, MAX_IMPORT_ROWS);
  assert.equal(p.capped, true);
  assert.equal(p.entries.length, MAX_IMPORT_ROWS);
  assert.equal(planImport(many, { now, maxRows: 10 }).entries.length, 10);
  assert.throws(() => planImport(many, { now, maxRows: MAX_IMPORT_ROWS + 1 }), ImportError);
  assert.match(planImport('x'.repeat(2 * 1024 * 1024 + 1), { now }).error, /larger than 2 MB/);
  globalThis.__imported = false;
  const evil = planImport('Date,Weight,=cmd|"/c calc"!A1\n2026-01-03,=HYPERLINK("https://example.invalid";"x"),1\n2026-01-04,"${globalThis.__imported=true}",2\n2026-01-05,<img src=x onerror=alert(1)>,3\n2026-01-06,80,4\n', { now });
  assert.equal(globalThis.__imported, false);
  assert.deepEqual(evil.entries.map(e => e.value), [80], 'only the plain number is imported');
  assert.equal(evil.skipped.length, 3);
  assert.ok(evil.skipped.every(s => /is not a number\.$/.test(s.reason)));
  assert.ok(evil.entries.every(e => Object.values(e).every(v => typeof v !== 'string' || !/HYPERLINK|img|globalThis/.test(v))), 'no cell text in an entry');
  assert.equal(evil.columns.find(c => c.index === 2).measure, null, 'a formula-like header maps to nothing');
});

test('de-duplication: the same measure, observed day and value already in the log, or twice in the file, is left out', () => {
  const existing = [{ kind: 'measure', target: 'weight_kg', value: 82.4, observedAt: new Date(2026, 0, 3, 8).toISOString(), savedAt: '2026-12-01T00:00:00.000Z' }];
  const p = planImport('Date,Weight\n2026-01-03,82.4\n2026-01-03,82.4\n2026-01-03,82.5\n2026-01-04,82.4\n', { now, existing });
  assert.deepEqual(p.entries.map(e => [e.value, day(e.observedAt)[2]]), [[82.5, 3], [82.4, 4]]);
  assert.equal(p.duplicates, 2);
});

test('a measurement entry: checked strictly, observedAt kept, saved in the sheet\'s existing columns, read back', () => {
  const ok = { kind: 'measure', target: 'weight_kg', value: 82.4, previous: null, source: 'import', observedAt: '2026-01-03T12:00:00.000Z' };
  assert.equal(validateEntry(ok).observedAt, '2026-01-03T12:00:00.000Z');
  const refused = [
    { ...ok, target: 'blood_sugar' }, { ...ok, value: 19 }, { ...ok, value: 82.43 }, { ...ok, value: '82.4' },
    { ...ok, symptom: 'pain' }, { ...ok, source: 'check', checkId: 'c1' }, { ...ok, observedAt: 'yesterday' },
    { ...ok, observedAt: '1850-01-01' }, { ...ok, source: 'web' },
  ];
  for (const e of refused) assert.throws(() => validateEntry(e), EntryLogError, JSON.stringify(e));
  assert.throws(() => validateEntry({ kind: 'answer', target: 'sleep_hours', value: 7, source: 'edit', observedAt: '2026-01-03' },
    { questions: [{ id: 'sleep_hours', type: 'number', min: 0, max: 24, step: 0.25 }] }), /Only a measurement/);
  // The sheet keeps its columns: the value cell holds { value, observedAt }.
  const stored = { id: 'm1', savedAt: '2026-12-14T10:00:00.000Z', label: 'Synthetic test entry', checkId: null, symptom: null, ...ok };
  const item = toItem(stored);
  assert.deepEqual(Object.keys(item.answers), ENTRY_QUESTIONS.map(q => q.id));
  assert.deepEqual(item.answers.value, { value: 82.4, observedAt: '2026-01-03T12:00:00.000Z' });
  const back = fromItem(item);
  assert.equal(back.value, 82.4);
  assert.equal(back.observedAt, '2026-01-03T12:00:00.000Z');
  assert.equal(checkStoredEntry(back), back);
  // A row written before v0.4 reads with observedAt = saved_at.
  const older = fromItem({ id: 'p1', savedAt: '2026-12-01T09:00:00.000Z', label: 'x', answers: { kind: 'pain', target: 'right_knee', symptom: 'pain', value: 3, previous: null, source: 'digital-me', check_id: null } });
  assert.equal(older.observedAt, older.savedAt);
  // A stored measurement that is not right is refused, so the log leaves it out.
  assert.throws(() => checkStoredEntry(fromItem({ ...item, answers: { ...item.answers, value: 82.4 } })), /needs its date/);
  assert.throws(() => checkStoredEntry(fromItem({ ...item, answers: { ...item.answers, value: { value: 500, observedAt: ok.observedAt } } })), EntryLogError);
  assert.throws(() => checkStoredEntry({ ...older, observedAt: '2026-01-01T00:00:00.000Z' }), /Only a measurement/);
});

test('observedAt orders latest() and timeline(): a reading imported today for an earlier day does not replace a newer one', () => {
  const e = (id, value, observedAt, savedAt) => ({ id, kind: 'measure', target: 'weight_kg', value, previous: null, source: 'import', symptom: null, checkId: null, observedAt, savedAt });
  const entries = [
    e('a', 80.0, '2026-12-10T12:00:00.000Z', '2026-12-10T12:00:00.000Z'),
    e('b', 85.0, '2026-01-03T12:00:00.000Z', '2026-12-14T09:00:00.000Z'), // imported later, observed earlier
  ];
  assert.deepEqual(latest(entries).measures.map(m => [m.measure, m.value, m.at]), [['weight_kg', 80, '2026-12-10T12:00:00.000Z']]);
  const pts = timeline(entries, []);
  assert.deepEqual(pts.map(p => [p.id, p.at, p.measures[0].value]), [['b', '2026-01-03T12:00:00.000Z', 85], ['a', '2026-12-10T12:00:00.000Z', 80]]);
  assert.equal(pts[0].savedAt, '2026-12-14T09:00:00.000Z', 'savedAt stays when it was recorded');
  // One point per observed day in the chart: the last reading that day.
  const series = measureSeries(timeline([...entries, e('c', 80.2, '2026-12-10T18:00:00.000Z', '2026-12-10T18:00:00.000Z')], []));
  assert.deepEqual(series[0].points.map(p => p.value), [85, 80.2]);
  // The change log lists every entry, newest recorded first.
  assert.deepEqual(changeRows({ entries }).map(r => r.id), ['b', 'a']);
});

test('recordMany: all or none, and an import of 1200 values goes in appends of at most 500 rows', async () => {
  const sizes = [];
  const sheet = memorySheet({ delayMs: 0 });
  const log = createEntryLog({ debounceMs: 0 });
  log.attach({ list: sheet.list, append: items => { sizes.push(items.length); return sheet.append(items); } });
  const plan = planImport('Date,Steps\n' + Array.from({ length: 1200 }, (_, i) => new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10) + ',' + (2000 + i)).join('\n'), { now });
  assert.throws(() => log.recordMany([...plan.entries.slice(0, 2), { ...plan.entries[0], value: -1 }]), e => e instanceof EntryLogError && e.index === 2);
  assert.equal(log.pending, 0, 'nothing kept when one is refused');
  const made = log.recordMany(plan.entries);
  assert.equal(made.length, 1200);
  assert.ok(made.every(e => e.savedAt === made[0].savedAt && e.observedAt !== e.savedAt));
  while (log.pending) { await log.flush(); await log.settle(); }
  assert.deepEqual(sizes, [MAX_APPEND, MAX_APPEND, 200]);
  assert.equal((await sheet.list()).length, 1200);
  await log.load();
  assert.equal(log.list().length, 1200);
  assert.equal(log.skipped.length, 0);
  // Importing the same file again finds every value already there.
  const again = planImport('Date,Steps\n2023-01-01,2000\n', { now, existing: log.list() });
  assert.equal(again.entries.length, 0);
  assert.equal(again.duplicates, 1);
});

test('the fictional sample file imports cleanly and says it is fictional', () => {
  const text = readFileSync(new URL('../site/data/sample-measurements.csv', import.meta.url), 'utf8');
  assert.match(text, /Fictional sample: not a real person/);
  const p = planImport(text, { now });
  assert.equal(p.error, null);
  assert.equal(p.skipped.length, 0);
  assert.deepEqual([...new Set(p.entries.map(e => e.target))].sort(), ['resting_heart_rate_bpm', 'sleep_hours', 'steps_per_day', 'weight_kg']);
});

// v0.5 (cl-1.health.metrics): rows are de-duplicated by the date as written in the file, not by a local Date's day,
// so no time zone merges two written dates. Pacific/Apia skipped 2011-12-30: a local Date of that day is the 31st.
test('import: two written dates are never merged by the time zone (Pacific/Apia skipped 2011-12-30)', async () => {
  const csv = 'date,weight\n2011-12-29,80\n2011-12-30,80\n2011-12-31,80\n2011-12-31,80\n';
  const check = (plan) => {
    assert.equal(plan.entries.length, 3, 'one entry per written date');
    assert.equal(plan.duplicates, 1, 'only the repeated 31st is a duplicate');
  };
  check(planImport(csv, { now: new Date('2026-12-14T12:00:00Z') }));
  // The same plan in that zone, in a child process (the zone is fixed when a process starts).
  const { execFileSync } = await import('node:child_process');
  const url = new URL('../site/api/latest/import-csv.mjs', import.meta.url).href;
  const code = `const { planImport } = await import(${JSON.stringify(url)}); const p = planImport(${JSON.stringify(csv)}, { now: new Date('2026-12-14T12:00:00Z') });` +
    ` console.log(JSON.stringify({ n: p.entries.length, d: p.duplicates, skipped: new Date(2011, 11, 30, 12).getDate() }));`;
  const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'Pacific/Apia' } }).toString());
  if (out.skipped === 31) check({ entries: { length: out.n }, duplicates: out.d });
  else assert.equal(out.n, 3, 'this Node has no zone data for Apia; the written dates still stay apart');
});

// Review HC68-3: one instant written with two offsets has two written days but one observedAt: one entry, not two.
// A different value at that instant, or the same value at another instant of the same written day, is kept.
test('import: the same instant written with two offsets is one entry (review HC68-3)', () => {
  const csv = 'date,weight\n2026-01-03T23:30-05:00,80\n2026-01-04T04:30Z,80\n2026-01-04T04:30Z,81\n2026-01-04T04:31Z,82\n';
  const p = planImport(csv, { now });
  assert.equal(p.error, null);
  assert.deepEqual(p.entries.map(e => [e.value, e.observedAt]),
    [[80, '2026-01-04T04:30:00.000Z'], [81, '2026-01-04T04:30:00.000Z'], [82, '2026-01-04T04:31:00.000Z']]);
  assert.equal(p.duplicates, 1);
  // The other way round too.
  const q = planImport('date,weight\n2026-01-04T04:30Z,80\n2026-01-03T23:30-05:00,80\n', { now });
  assert.equal(q.entries.length, 1);
  assert.equal(q.duplicates, 1);
});
