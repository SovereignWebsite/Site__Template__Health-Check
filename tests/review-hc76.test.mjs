// Review HC76 on B18's one 0 to 10 rating per body area (API v0.9). Older separate ratings of one area at one moment
// fold to the highest level, whatever their kinds, the band then following the number (HC76-1), the same way in every
// fold, the last row on equal levels (HC76-2); an undo may put back a value outside the area's range only when a real
// earlier entry of that area had it (HC76-3); every sample profile's ratings sit inside their areas' ranges (HC76-4);
// and two mutants: a level of 2.5 and an undo of 11 are refused. Fictional data only; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON, questions } from './helpers.mjs';
import { foldPains, scores, levelAllowed, rangeFor } from '../site/api/latest/body-score.mjs';
import { validateEntry, latest, fromCheck, timeline, createEntryLog } from '../site/api/latest/entry-log.mjs';
import { toPainRows, listPains, cleanPains } from '../site/api/latest/pain-store.mjs';
import { validatePayload, decodePayload, fitPayload } from '../site/api/latest/doctor-link.mjs';
import { createDataKey, importDataKey } from '../site/api/latest/crypto.mjs';
import * as v08doctor from '../site/api/v0/v0.8/doctor-link.mjs';
import { SAMPLE_PAINS } from '../site/js/sample-profiles.mjs';
import { samples } from '../site/js/dashboard.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
const map08 = readJSON('site/api/v0/v0.8/data/body-map.json');
const areaIds = map.areas.map(a => a.id);
const at = m => `2026-12-15T09:${String(m).padStart(2, '0')}:00.000Z`;
let n = 0;
const row = (savedAt, fields) => ({ id: 'e' + (++n), savedAt, observedAt: savedAt, label: 'Synthetic test entry',
  previous: null, checkId: 'c1', source: 'check', kind: 'pain', ...fields });
const both = list => [list, [...list].reverse()];

// The two cases of the finding, as rows of the older pains sheet.
const STIFF8_PAIN0 = [{ area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 0, kind: 'pain' }];
const PAIN2_WEAK1 = [{ area: 'neck', level: 2, kind: 'pain' }, { area: 'neck', level: 1, kind: 'weak' }];

test('HC76-1: foldPains and scores: stiffness 8 with pain 0 is 8 (pain band); pain 2 with weakness 1 is 2 (weakness band)', () => {
  for (const order of both(STIFF8_PAIN0)) assert.deepEqual(foldPains(order), [{ area: 'right_knee', level: 8, kind: 'pain' }]);
  for (const order of both(PAIN2_WEAK1)) assert.deepEqual(foldPains(order), [{ area: 'neck', level: 2, kind: 'weak' }]);
  for (const order of both(STIFF8_PAIN0)) assert.equal(scores({}, [], map, order).right_knee, 0.8);
  for (const order of both(PAIN2_WEAK1)) assert.equal(scores({}, [], map, order).neck, 0.2);
});

test('HC76-1: listPains folds an older check the same way', async () => {
  const key = await importDataKey((await createDataKey()).record);
  const rows = await toPainRows(key, 'sheetA', 'old1', at(1), [...STIFF8_PAIN0, ...PAIN2_WEAK1]);
  const store = { key, painSheetId: async () => 'sheetA', readPainRows: async () => rows };
  assert.deepEqual(await listPains(store), { old1: [{ area: 'right_knee', level: 8, kind: 'pain' }, { area: 'neck', level: 2, kind: 'weak' }] });
});

test('HC76-1: the entry log at one moment (a check\'s rows), fromCheck and the timeline fold the same way', () => {
  for (const [rows, want] of [[STIFF8_PAIN0, [8, 'pain']], [PAIN2_WEAK1, [2, 'weak']]]) {
    for (const order of both(rows)) {
      const entries = order.map(p => row(at(2), { target: p.area, symptom: p.kind, value: p.level }));
      assert.deepEqual(latest(entries).pains.map(p => [p.level, p.kind]), [want], JSON.stringify(order));
      assert.deepEqual(fromCheck({ id: 'c1', savedAt: at(2), answers: {} }, order).map(e => [e.value, e.symptom]), [want]);
      const [point] = timeline([], [{ id: 'c1', savedAt: at(2), answers: {} }], { pains: { c1: order } });
      assert.deepEqual(point.pains.map(p => [p.level, p.kind]), [want]);
      // The check's own entries in the log, with no pains sheet: the same.
      const [own] = timeline(entries, [{ id: 'c1', savedAt: at(2), answers: {} }]);
      assert.deepEqual(own.pains.map(p => [p.level, p.kind]), [want]);
    }
  }
});

test('HC76-1: a doctor link made by v0.8 with several kinds for one area reads as the highest level', () => {
  // v0.8 sends each kind separately, as it rated them.
  const rows = [{ id: 'c1', savedAt: at(1), answers: { sleep_hours: 7 } }];
  const { data } = v08doctor.fitPayload(questions, rows, rows[0], new Set(['sleep_hours']), { c1: [...STIFF8_PAIN0, ...PAIN2_WEAK1] });
  assert.equal(data.c[0].p.length, 4, 'v0.8 sends four ratings');
  const text = v08doctor.encodePayload(data);
  assert.deepEqual(decodePayload(text, questions, map).c[0].p, [['right_knee', 8, 'pain'], ['neck', 2, 'weak']]);
  assert.deepEqual(validatePayload(data, questions, map).c[0].p, [['right_knee', 8, 'pain'], ['neck', 2, 'weak']]);
  // v0.9's own link from the same older rows says the same.
  assert.deepEqual(fitPayload(questions, rows, rows[0], new Set(['sleep_hours']), { c1: [...STIFF8_PAIN0, ...PAIN2_WEAK1] }).data.c[0].p,
    [['right_knee', 8, 'pain'], ['neck', 2, 'weak']]);
  assert.ok(map08.areas.length, 'the v0.8 map is still served');
});

test('HC76-2: foldPains and latest() agree on rows of one kind at one moment, and keep the last of equal levels', () => {
  for (const levels of [[3, 5], [5, 3], [4, 9, 6]]) {
    const rows = levels.map(level => ({ area: 'right_knee', level, kind: 'pain' }));
    const entries = rows.map(p => row(at(3), { target: p.area, symptom: p.kind, value: p.level }));
    const folded = foldPains(rows).map(p => p.level);
    assert.deepEqual(folded, [Math.max(...levels)]);
    assert.deepEqual(latest(entries).pains.map(p => p.level), folded, JSON.stringify(levels));
    assert.deepEqual(cleanPains(rows, areaIds).map(p => p.level), folded);
  }
  // Equal levels: one rating, the level and its band the same whichever row is kept (the last given, in both).
  const same = ['stiff', 'pain', 'weak'].map(symptom => row(at(4), { target: 'neck', symptom, value: 5 }));
  for (const order of [same, [...same].reverse()]) {
    assert.deepEqual(latest(order).pains.map(p => [p.level, p.kind]), [[5, 'stiff']], 'the band follows the number');
    assert.deepEqual(foldPains(order.map(e => ({ area: e.target, level: e.value, kind: e.symptom }))), [{ area: 'neck', level: 5, kind: 'stiff' }]);
  }
  // Taps at one moment from Digital Me (not a check): the order given, the last one is the value.
  const taps = [6, 4].map(value => row(at(6), { target: 'neck', symptom: 'stiff', value, source: 'digital-me', checkId: null }));
  assert.deepEqual(latest(taps).pains.map(p => p.level), [4]);
});

test('HC76-3: an undo may put back an out-of-range value only when it is the value of a real earlier entry of that area', () => {
  const ctx = { questions, map };
  assert.deepEqual(rangeFor(map, 'lower_back'), { min: 3, max: 10 });
  const undo = (value, previous, earlier) => validateEntry({ kind: 'pain', target: 'lower_back', value, previous, source: 'undo' }, { ...ctx, earlier });
  const refused = (value, previous, earlier) => assert.throws(() => undo(value, previous, earlier), e => e.code === 'invalid_entry', JSON.stringify({ value, earlier }));
  // No earlier entry at all: range-checked.
  refused(2, 5, []);
  refused(2, 5, undefined);
  // The entry it undoes: a rating of 5 whose value before was 2 (an older check's rating, from before v0.9).
  const undone = { kind: 'pain', target: 'lower_back', value: 5, previous: 2, source: 'digital-me' };
  assert.equal(undo(2, 5, [undone]).value, 2);
  // A real earlier entry of that area with that value (an older row).
  assert.equal(undo(1, 5, [{ kind: 'pain', target: 'lower_back', value: 1, previous: null, source: 'check', checkId: 'c0' }]).value, 1);
  // Not that area, not that value, or only an undo saying so: range-checked.
  refused(2, 5, [{ ...undone, target: 'upper_back' }]);
  refused(1, 5, [undone]);
  refused(2, 5, [{ kind: 'pain', target: 'lower_back', value: 2, previous: 5, source: 'undo' }]);
  refused(2, 5, [{ kind: 'answer', target: 'lower_back', value: 2, source: 'edit' }]);
  // HC77-1: the undo's value is that entry's value before, but the undo's own value before is not that entry's value
  // (it does not undo that entry): range-checked, so a match on the value before alone is not enough.
  refused(2, 6, [undone]);
  refused(2, null, [undone]);
  // Inside the range an undo needs nothing earlier.
  assert.equal(undo(4, 5, []).value, 4);
});

test('HC76-3: the log gives its own entries as the earlier ones; an undo of a value nobody had is refused', () => {
  const log = createEntryLog({ questions, map, id: (() => { let i = 0; return () => 'id' + (++i); })(), timers: { setTimeout() { return 0; }, clearTimeout() {} } });
  assert.throws(() => log.record({ kind: 'pain', target: 'lower_back', value: 2, previous: 5, source: 'undo' }), e => e.code === 'invalid_entry');
  log.record({ kind: 'pain', target: 'lower_back', value: 5, previous: 2, source: 'digital-me' });
  assert.equal(log.record({ kind: 'pain', target: 'lower_back', value: 2, previous: 5, source: 'undo' }).value, 2);
  assert.throws(() => log.record({ kind: 'pain', target: 'lower_back', value: 1, previous: 2, source: 'undo' }), e => e.code === 'invalid_entry');
  assert.throws(() => log.recordMany([{ kind: 'pain', target: 'lower_back', value: 0, previous: 5, source: 'undo' }]), e => e.code === 'invalid_entry');
  assert.equal(log.recordMany([{ kind: 'pain', target: 'lower_back', value: 2, previous: 5, source: 'undo' }]).length, 1);
});

test('Mutants: a level of 2.5 is not allowed; an undo of 11 is refused even when an earlier entry claims 11', () => {
  assert.equal(levelAllowed(map, 'right_knee', 2.5), false);
  assert.equal(levelAllowed(map, 'lower_back', 4.5), false);
  assert.equal(levelAllowed(map, 'right_knee', 2), true);
  const ctx = { questions, map };
  assert.throws(() => validateEntry({ kind: 'pain', target: 'right_knee', value: 11, previous: 5, source: 'undo' }, ctx), e => e.code === 'invalid_entry');
  const claim = [{ kind: 'pain', target: 'right_knee', value: 11, previous: 5, source: 'digital-me' }, { kind: 'pain', target: 'right_knee', value: 5, previous: 11, source: 'digital-me' }];
  assert.throws(() => validateEntry({ kind: 'pain', target: 'right_knee', value: 11, previous: 5, source: 'undo' }, { ...ctx, earlier: claim }), e => e.code === 'invalid_entry');
  assert.throws(() => validateEntry({ kind: 'pain', target: 'right_knee', value: 2.5, previous: 5, source: 'undo' }, { ...ctx, earlier: [{ ...claim[0], value: 2.5 }] }), e => e.code === 'invalid_entry');
});

test('HC76-4: every sample profile\'s ratings are whole numbers inside their areas\' ranges, one per sample check', () => {
  const profiles = Object.entries(SAMPLE_PAINS);
  assert.deepEqual(profiles.map(([id]) => id).sort(), ['jo', 'sam']);
  for (const [id, series] of profiles) {
    for (const { area, levels } of series) {
      assert.ok(areaIds.includes(area), id + ': ' + area);
      assert.equal(levels.length, samples.length, id + ': one rating per sample check');
      for (const level of levels) assert.ok(levelAllowed(map, area, level), `${id}: ${area} ${level} outside ${JSON.stringify(rangeFor(map, area))}`);
      // As the example saves them: the pains sheet with the ranges accepts every check's ratings.
      const ranges = Object.fromEntries(series.map(s => [s.area, rangeFor(map, s.area)]));
      levels.forEach((_, i) => assert.doesNotThrow(() => cleanPains(series.map(s => ({ area: s.area, level: s.levels[i] })), areaIds, ranges)));
    }
  }
  // Jo's back stays inside 3 to 10.
  assert.ok(SAMPLE_PAINS.jo[0].levels.every(l => l >= 3));
});
