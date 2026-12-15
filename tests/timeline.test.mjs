// The charts' timeline (entry-log.mjs timeline): saved checks and the change log as one series, one point per change,
// a check and its own entries one point, and a rating tapped then saved in a check one point (the check). Fictional data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline, FOLD_SOURCES } from '../site/api/latest/entry-log.mjs';

const at = (day, hh = 12, mm = 0, ss = 0) => new Date(Date.UTC(2026, 11, day, hh, mm, ss)).toISOString();
let n = 0;
const entry = (savedAt, fields) => ({ id: 'e' + (++n), savedAt, label: 'Synthetic test entry', symptom: null, previous: null, checkId: null, ...fields });
const rating = (savedAt, area, level, source = 'digital-me', more = {}) =>
  entry(savedAt, { kind: 'pain', target: area, symptom: 'pain', value: level, source, ...more });
const answer = (savedAt, target, value, source = 'edit', more = {}) => entry(savedAt, { kind: 'answer', target, value, source, ...more });
const check = (id, savedAt, answers = {}) => ({ id, savedAt, answers });

test('Checks and entries make one series, oldest first, one point per change', () => {
  const checks = [check('c1', at(1), { sleep_hours: 7, energy: 3 }), check('c2', at(8), { sleep_hours: 8, energy: 4 })];
  const tuesday = answer(at(3), 'energy', 2);
  const knee = rating(at(5), 'right_knee', 4);
  const points = timeline([knee, tuesday], checks, { pains: { c1: [{ area: 'right_knee', kind: 'pain', level: 6 }] } });
  assert.deepEqual(points.map(p => [p.kind, p.at]), [['check', at(1)], ['entry', at(3)], ['entry', at(5)], ['check', at(8)]]);
  assert.deepEqual(points[1].answers, { energy: 2 });
  assert.deepEqual(points[1].pains, []);
  assert.equal(points[1].source, 'edit');
  // One scale per area (B18, v0.9): a point's kind is the band of its level (4 and 6: stiffness).
  assert.deepEqual(points[2].pains, [{ area: 'right_knee', kind: 'stiff', level: 4 }]);
  assert.deepEqual(points[0].pains, [{ area: 'right_knee', level: 6, kind: 'stiff' }]);
  assert.equal(points[0].savedAt, points[0].at);
  assert.deepEqual(points[3].pains, []);
});

test('A check and its own check entries are one point, never two', () => {
  const c = check('c1', at(2), { energy: 4 });
  const own = [answer(at(2), 'energy', 4, 'check', { checkId: 'c1' }), rating(at(2), 'neck', 3, 'check', { checkId: 'c1' })];
  const points = timeline(own, [c]);
  assert.equal(points.length, 1);
  assert.equal(points[0].kind, 'check');
  assert.equal(points[0].entries.length, 2);
  // Without the pains read, the check's ratings come from its own entries.
  assert.deepEqual(points[0].pains, [{ area: 'neck', level: 3, kind: 'stiff' }]);
  // The pains read win when there are some.
  assert.deepEqual(timeline(own, [c], { pains: { c1: [] } })[0].pains, []);
});

test('A check entry whose check is gone (deleted, or not read yet) is left out', () => {
  const points = timeline([answer(at(2), 'energy', 4, 'check', { checkId: 'gone' }), answer(at(3), 'energy', 2)], []);
  assert.deepEqual(points.map(p => p.kind), ['entry']);
  assert.deepEqual(points[0].answers, { energy: 2 });
});

test('A rating tapped in this session and then saved in a check is one point: the check', () => {
  const tapped = rating(at(14, 10, 0), 'right_knee', 4);
  const c = check('c1', at(14, 10, 20), { energy: 3 });
  const pains = { c1: [{ area: 'right_knee', kind: 'pain', level: 4 }] };
  const points = timeline([tapped], [c], { pains, since: at(14, 9, 30) });
  assert.deepEqual(points.map(p => p.kind), ['check']);
  assert.deepEqual(points[0].folded, [tapped]);
  // Not this session and more than a minute apart: both points stay.
  assert.deepEqual(timeline([tapped], [c], { pains }).map(p => p.kind), ['entry', 'check']);
  assert.deepEqual(timeline([tapped], [c], { pains, since: at(14, 10, 5) }).map(p => p.kind), ['entry', 'check']);
});

test('Within the same minute folds without a session, on either side of the check', () => {
  const c = check('c1', at(14, 10, 0, 30), {});
  const pains = { c1: [{ area: 'neck', kind: 'pain', level: 2 }] };
  assert.deepEqual(timeline([rating(at(14, 10, 0, 0), 'neck', 2)], [c], { pains }).map(p => p.kind), ['check']);
  assert.deepEqual(timeline([rating(at(14, 10, 1, 0), 'neck', 2)], [c], { pains }).map(p => p.kind), ['check']);
  assert.deepEqual(timeline([rating(at(14, 10, 2, 0), 'neck', 2)], [c], { pains }).map(p => p.kind), ['check', 'entry']);
});

test('Only the most recent matching entry folds; a different level, an import or an earlier check keeps its points', () => {
  const since = at(1);
  const pains = { c1: [{ area: 'neck', kind: 'pain', level: 5 }] };
  const c = check('c1', at(14, 11), {});
  // Tapped 3 then 5: the 5 folds, the 3 stays a point of its own.
  const three = rating(at(14, 10), 'neck', 3), five = rating(at(14, 10, 30), 'neck', 5);
  assert.deepEqual(timeline([three, five], [c], { pains, since }).map(p => p.entries[0]?.id ?? p.kind), [three.id, 'check']);
  // Tapped 5 then 3: the most recent is 3, not the check's 5, so nothing folds.
  const laterThree = rating(at(14, 10, 40), 'neck', 3);
  assert.equal(timeline([five, laterThree], [c], { pains, since }).length, 3);
  // An imported value is never folded.
  assert.equal(timeline([rating(at(14, 10, 30), 'neck', 5, 'import')], [c], { pains, since }).length, 2);
  assert.deepEqual(FOLD_SOURCES, ['digital-me', 'edit', 'undo']);
  // A check between the entry and this one that carries the same thing keeps the entry with its own time.
  const first = check('c0', at(14, 10, 45), {});
  const both = { ...pains, c0: [{ area: 'neck', kind: 'pain', level: 5 }] };
  const points = timeline([rating(at(14, 10, 30), 'neck', 5)], [first, c], { pains: both, since });
  assert.deepEqual(points.map(p => p.id), ['c0', 'c1']);
  assert.equal(points[0].folded.length, 1);
  assert.equal(points[1].folded.length, 0);
});

test('Answers given while filling a check fold into it; a locked answer never folds', () => {
  const since = at(14, 9);
  const given = [answer(at(14, 9, 10), 'energy', 4), answer(at(14, 9, 11), 'sleep_hours', 7)];
  const c = { ...check('c1', at(14, 9, 20), { energy: 4, sleep_hours: 'enc2:x' }), locked: ['sleep_hours'] };
  const points = timeline(given, [c], { since });
  assert.deepEqual(points.map(p => p.kind), ['entry', 'check']);
  assert.deepEqual(points[0].answers, { sleep_hours: 7 });
  assert.deepEqual(points[1].locked, ['sleep_hours']);
  assert.deepEqual(points[1].folded, [given[0]]);
});

test('A cleared rating is a point with no level; bad times and bad checks are skipped', () => {
  const points = timeline([rating(at(3), 'neck', null), rating('not a date', 'neck', 2)], [check('c1', 'nope'), null, { savedAt: at(1) }]);
  assert.equal(points.length, 1);
  assert.deepEqual(points[0].pains, [{ area: 'neck', kind: 'pain', level: null }]);
  assert.deepEqual(timeline(), []);
});

test('The same moment: the check comes before the entry', () => {
  const points = timeline([answer(at(2), 'energy', 1)], [check('c1', at(2), { energy: 4 })]);
  assert.deepEqual(points.map(p => p.kind), ['check', 'entry']);
});

test('B18: a check\'s older separate ratings are one point per area, the highest level; a new rating and an older one fold', () => {
  const c = check('c1', at(2), {});
  const older = { c1: [{ area: 'right_knee', kind: 'stiff', level: 8 }, { area: 'right_knee', kind: 'pain', level: 2 }, { area: 'neck', kind: 'weak', level: 1 }] };
  const [p] = timeline([], [c], { pains: older });
  // The highest level wins (review HC76-1): the stiffness of 8 over the pain of 2, read as pain on the one scale.
  assert.deepEqual(p.pains, [{ area: 'right_knee', level: 8, kind: 'pain' }, { area: 'neck', level: 1, kind: 'weak' }]);
  // A rating tapped in this session and saved in the check: one point, whatever kind the older row named.
  const tapped = rating(at(2, 11, 59, 30), 'right_knee', 8);
  const points = timeline([tapped], [c], { pains: older, since: at(1) });
  assert.deepEqual(points.map(x => x.kind), ['check']);
  assert.deepEqual(points[0].folded, [tapped]);
});
