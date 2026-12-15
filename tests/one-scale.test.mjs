// B18 (Dinis, 14 and 15 Dec 2026): one rating from 0 to 10 per body area, read as a spectrum (0 to 2 weakness, 3 to 6
// stiffness, 7 to 10 pain). Older separate pain, stiffness and weakness ratings fold to one per area (the highest
// level, review HC76-1), nothing written back. And what the frozen v0.8 API makes of data v0.9 writes. Fictional data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON, questions } from './helpers.mjs';
import { validateEntry, checkStoredEntry, latest, fromCheck, timeline } from '../site/api/latest/entry-log.mjs';
import { cleanPains, toPainRows, fromPainRows, listPains } from '../site/api/latest/pain-store.mjs';
import { fitPayload, decodePayload, encodePayload, describePayload } from '../site/api/latest/doctor-link.mjs';
import { createDataKey, importDataKey } from '../site/api/latest/crypto.mjs';
import * as v08entries from '../site/api/v0/v0.8/entry-log.mjs';
import * as v08pains from '../site/api/v0/v0.8/pain-store.mjs';
import * as v08doctor from '../site/api/v0/v0.8/doctor-link.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
const map08 = readJSON('site/api/v0/v0.8/data/body-map.json');
const areaIds = map.areas.map(a => a.id);
const at = m => `2026-12-15T09:${String(m).padStart(2, '0')}:00.000Z`;
let n = 0;
const stored = (savedAt, fields) => Object.freeze({ id: 'e' + (++n), savedAt, observedAt: savedAt, label: 'Synthetic test entry',
  previous: null, checkId: null, source: 'digital-me', kind: 'pain', ...fields });

test('B18 new writes: one entry per area, its symptom the band of its value, inside the area\'s range', () => {
  const ctx = { questions, map };
  const knee = validateEntry({ kind: 'pain', target: 'right_knee', value: 4, previous: 8, source: 'digital-me' }, ctx);
  assert.deepEqual(knee, { kind: 'pain', target: 'right_knee', symptom: 'stiff', value: 4, previous: 8, source: 'digital-me', checkId: null });
  assert.equal(validateEntry({ kind: 'pain', target: 'head', value: 9, source: 'check', checkId: 'c1' }, ctx).symptom, 'pain');
  assert.throws(() => validateEntry({ kind: 'pain', target: 'head', value: 6, source: 'digital-me' }, ctx), /from 7 to 10/);
  assert.throws(() => validateEntry({ kind: 'pain', target: 'lower_back', value: 2, source: 'digital-me' }, ctx), /from 3 to 10/);
  // The pains sheet: a check's ratings, one row per area, the kind cell the band of the level.
  assert.deepEqual(cleanPains([{ area: 'head', level: 8 }, { area: 'left_elbow', level: 1 }, { area: 'right_knee', level: 5 }], areaIds,
    { head: { min: 7, max: 10 } }), [{ area: 'head', level: 8, kind: 'pain' }, { area: 'left_elbow', level: 1, kind: 'weak' }, { area: 'right_knee', level: 5, kind: 'stiff' }]);
  assert.throws(() => cleanPains([{ area: 'head', level: 3 }], areaIds, { head: { min: 7, max: 10 } }), e => e.code === 'invalid_pain');
});

test('B18 older entries: still read; the newest of an area is its value; at one moment the highest level', () => {
  // Rows written before v0.9: a stiffness on an organ (outside today's range) and separate kinds on one knee.
  const old = [
    stored(at(1), { target: 'heart', symptom: 'stiff', value: 3 }),
    stored(at(2), { target: 'right_knee', symptom: 'pain', value: 2 }),
    stored(at(3), { target: 'right_knee', symptom: 'stiff', value: 8 }),
  ];
  for (const e of old) assert.equal(checkStoredEntry(e, { questions, map }), e, 'read as saved, not held to the range now');
  assert.throws(() => checkStoredEntry(stored(at(1), { target: 'tail', symptom: 'pain', value: 3 }), { questions, map }));
  // Taps at different times: the newest is the area's value (here the stiffness of 8, which reads as pain on the scale).
  assert.deepEqual(latest(old).pains.map(p => [p.area, p.level, p.kind]), [['heart', 3, 'stiff'], ['right_knee', 8, 'pain']]);
  // A new rating after them wins whatever their kinds.
  const now = [...old, stored(at(4), { target: 'right_knee', symptom: 'weak', value: 1 })];
  assert.deepEqual(latest(now).pains.find(p => p.area === 'right_knee'), { area: 'right_knee', kind: 'weak', level: 1, at: at(4), source: 'digital-me' });
  // Saved at the same moment (a check's three ratings, in any order): the highest level wins (review HC76-1).
  const same = ['pain', 'stiff', 'weak'].map((symptom, i) => stored(at(5), { target: 'left_knee', symptom, value: [2, 6, 9][i], source: 'check', checkId: 'c0' }));
  for (const order of [same, [...same].reverse(), [same[1], same[0], same[2]]]) {
    assert.deepEqual(latest(order).pains.map(p => [p.area, p.level, p.kind]), [['left_knee', 9, 'pain']]);
  }
  assert.deepEqual(latest(same.slice(0, 2)).pains.map(p => [p.level, p.kind]), [[6, 'stiff']]);
  // Taps at one moment (not one check's rows): the order given, the last is the value.
  const taps = [6, 4].map(value => stored(at(5), { target: 'left_knee', symptom: 'stiff', value }));
  assert.deepEqual(latest(taps).pains.map(p => p.level), [4]);
  assert.deepEqual(latest([same[2]]).pains.map(p => [p.level, p.kind]), [[9, 'pain']]);
  // A check read from the pains sheet: folded before it becomes entries.
  const derived = fromCheck({ id: 'c1', savedAt: at(6), answers: {} },
    [{ area: 'neck', kind: 'weak', level: 1 }, { area: 'neck', kind: 'stiff', level: 4 }, { area: 'neck', kind: 'pain', level: 7 }]);
  assert.deepEqual(derived.map(e => [e.target, e.value, e.symptom]), [['neck', 7, 'pain']]);
  // A cleared rating clears the area, whatever kind an older row named.
  assert.deepEqual(latest([...old, stored(at(7), { target: 'right_knee', symptom: 'stiff', value: null, previous: 8 })]).pains.map(p => p.area), ['heart']);
});

test('B18 pains sheet: listPains folds an older check\'s three rows to one per area; the rows are not changed', async () => {
  const key = await importDataKey((await createDataKey()).record);
  const rows = await toPainRows(key, 'sheetA', 'old1', at(1), [
    { area: 'right_knee', level: 3, kind: 'weak' }, { area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 5, kind: 'pain' },
    { area: 'lower_back', level: 2, kind: 'weak' }, { area: 'lower_back', level: 6, kind: 'stiff' }]);
  const store = { key, painSheetId: async () => 'sheetA', readPainRows: async () => rows };
  assert.deepEqual(await listPains(store), { old1: [{ area: 'right_knee', level: 8, kind: 'pain' }, { area: 'lower_back', level: 6, kind: 'stiff' }] });
  assert.equal((await fromPainRows(key, 'sheetA', rows)).old1.length, 5, 'all five rows still there and readable');
});

test('B18 sharing: the doctor link carries one rating per area, its kind the band; an older link reads the same way', () => {
  const rows = [{ id: 'c1', savedAt: at(1), answers: { sleep_hours: 7 } }];
  const older = { c1: [{ area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 2, kind: 'pain' }, { area: 'neck', level: 4, kind: 'pain' }] };
  const { data } = fitPayload(questions, rows, rows[0], new Set(['sleep_hours']), older);
  assert.deepEqual(data.c[0].p, [['right_knee', 8, 'pain'], ['neck', 4, 'stiff']]);
  assert.match(describePayload(data), /Right knee 8 of 10 \(pain\), Neck 4 of 10 \(stiffness\)/);
  // A link made before v0.9 with two kinds for one area.
  const before = { v: 1, c: [{ t: '2026-12-01', a: {}, p: [['left_knee', 7, 'stiff'], ['left_knee', 3, 'pain']] }] };
  assert.deepEqual(decodePayload(encodePayload(before), questions, map).c[0].p, [['left_knee', 7, 'pain']]);
});

// What the frozen v0.8 API (still served at /api/v0/v0.8/ for other sites) makes of data written by v0.9. Nothing is
// corrupted: v0.8 only reads, and every row it reads is one it accepts or leaves out.
test('B18 compatibility: v0.8 reads v0.9 pains rows and doctor links as ratings of the band\'s kind', async () => {
  const key = await importDataKey((await createDataKey()).record);
  const written = cleanPains([{ area: 'right_knee', level: 4 }, { area: 'head', level: 9 }, { area: 'left_arm', level: 1 }], areaIds);
  const rows = await toPainRows(key, 'sheetA', 'c9', at(1), written);
  // v0.8 opens every row: a rating of 4 reads as stiffness 4, 9 as pain 9, 1 as weakness 1.
  assert.deepEqual(await v08pains.fromPainRows(key, 'sheetA', rows, map08.areas.map(a => a.id)),
    { c9: [{ area: 'right_knee', level: 4, kind: 'stiff' }, { area: 'head', level: 9, kind: 'pain' }, { area: 'left_arm', level: 1, kind: 'weak' }] });
  const rowsBack = [{ id: 'c9', savedAt: at(1), answers: { sleep_hours: 7 } }];
  const { data } = fitPayload(questions, rowsBack, rowsBack[0], new Set(['sleep_hours']), { c9: written });
  assert.deepEqual(v08doctor.decodePayload(encodePayload(data), questions, map08), data);
});

test('B18 compatibility: v0.8 reads v0.9 entries; a band its old map did not allow for an area is left out, never changed', () => {
  const v09 = [
    stored(at(1), { target: 'right_knee', symptom: 'pain', value: 8 }),
    stored(at(2), { target: 'right_knee', symptom: 'stiff', value: 4, previous: 8 }),
    // v0.8's map gave the arms pain and weakness only: a v0.9 rating of 5 there (stiffness) does not pass its check.
    stored(at(3), { target: 'left_arm', symptom: 'stiff', value: 5 }),
  ];
  const ok = [], left = [];
  for (const e of v09) {
    try { v08entries.checkStoredEntry(e, { questions, map: map08 }); ok.push(e); } catch { left.push(e.id); }
  }
  assert.equal(ok.length, 2);
  assert.deepEqual(left, [v09[2].id], 'v0.8 lists that row as left out (log.skipped), as it does any row it cannot check');
  // v0.8 keys a rating by area and kind, so it shows the area's newest value in each band it was given: here the pain
  // of 8 from before and the stiffness of 4 now. v0.9 shows the 4 only. The rows themselves are the same.
  assert.deepEqual(v08entries.latest(ok).pains.map(p => [p.area, p.kind, p.level]), [['right_knee', 'pain', 8], ['right_knee', 'stiff', 4]]);
  assert.deepEqual(latest(ok).pains.map(p => [p.area, p.kind, p.level]), [['right_knee', 'stiff', 4]]);
  // The timeline v0.9 draws from the same entries: one series for the knee.
  assert.deepEqual(timeline(ok, []).map(p => p.pains[0].level), [8, 4]);
});
