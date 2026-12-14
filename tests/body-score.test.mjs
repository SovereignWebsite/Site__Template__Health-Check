import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { scores, badness, levelOf, mergeMap, quickSet, kindsFor, areasFor, areaLabel, readableIds } from '../site/api/latest/body-score.mjs';
import { PAIR_IDS } from '../site/api/latest/pain-store.mjs';

const PAIRS = ['shoulders', 'arms', 'elbows', 'wrists_hands', 'hips', 'knees', 'ankles_feet'];
const SIDES = ['left_shoulder', 'right_shoulder', 'left_arm', 'right_arm', 'left_elbow', 'right_elbow', 'left_wrist_hand',
    'right_wrist_hand', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle_foot', 'right_ankle_foot'];

const map = readJSON('site/api/latest/data/body-map.json');
const q = id => questions.find(x => x.id === id);

test('Body map: the exact shape, every question linked to known areas, every area reachable', () => {
  assert.equal(map.version, 1);
  assert.deepEqual(Object.keys(map).sort(), ['aliases', 'areas', 'levels', 'questions', 'version']);
  const ids = new Set(map.areas.map(a => a.id));
  for (const id of ['head', 'neck', 'upper_back', 'lower_back', 'chest', 'heart', 'lungs', 'stomach', 'liver', 'kidneys',
    'brain', ...SIDES]) assert.ok(ids.has(id), id);
  for (const id of ['heart', 'lungs', 'stomach', 'liver', 'kidneys', 'brain'])
    assert.equal(map.areas.find(a => a.id === id).group, 'organ');
  for (const a of map.areas) assert.deepEqual(Object.keys(a).sort(), ['group', 'id', 'kinds', 'label']);
  // R8-08, R10-07 (Dinis, 13 Dec 2026): organs take pain only; stiffness on joints and the back; weakness on limbs and joints.
  for (const a of map.areas.filter(a => a.group === 'organ')) assert.deepEqual(a.kinds, ['pain'], a.id);
  for (const side of ['left_', 'right_']) {
    for (const id of ['knee', 'hip', 'elbow', 'shoulder', 'wrist_hand', 'ankle_foot']) assert.deepEqual(kindsFor(map, side + id), ['pain', 'stiff', 'weak'], side + id);
    assert.deepEqual(kindsFor(map, side + 'arm'), ['pain', 'weak']);
  }
  assert.deepEqual(kindsFor(map, 'lower_back'), ['pain', 'stiff']);
  assert.deepEqual(kindsFor({ areas: [{ id: 'x' }] }, 'x'), ['pain', 'stiff', 'weak'], 'an area without kinds allows all three');
  const reached = new Set();
  for (const question of questions) {
    const links = map.questions[question.id];
    assert.ok(links?.length, question.id + ' is linked to at least one area');
    for (const l of links) {
      assert.ok(ids.has(l.area), l.area);
      assert.ok(l.weight > 0 && l.weight <= 1);
      assert.ok(['high', 'low'].includes(l.better));
      reached.add(l.area);
    }
  }
  assert.deepEqual(Object.keys(map.questions).sort(), questions.map(x => x.id).sort());
  assert.equal(reached.size, ids.size);
  assert.deepEqual(map.levels.map(l => l.max), [0.2, 0.5, 1]);
});

test('Body score: each answer type normalised in the better direction', () => {
  assert.equal(badness(q('sleep_hours'), 8, 'high'), 0);
  assert.equal(badness(q('sleep_hours'), 0, 'high'), 1);
  assert.equal(badness(q('sleep_hours'), 3.5, 'high'), 0.5);
  assert.equal(badness(q('alcohol_units'), 10, 'low'), 0);
  assert.equal(badness(q('alcohol_units'), 100, 'low'), 1);
  assert.equal(badness(q('smoking'), true, 'low'), 1);
  assert.equal(badness(q('smoking'), false, 'low'), 0);
  assert.equal(badness(q('wake_rested'), false, 'high'), 1);
  assert.equal(badness(q('meal_pattern'), 'regular', 'high'), 0);
  assert.equal(badness(q('meal_pattern'), 'mixed', 'high'), 0.5);
  assert.equal(badness(q('meal_pattern'), 'irregular', 'high'), 1);
  assert.equal(badness(q('stress'), 5, 'low'), 1);
  assert.equal(badness(q('mood'), 1, 'high'), 1);
  assert.equal(badness(q('mood'), undefined, 'high'), null);
});

test('Body score: every answer changes at least one area', () => {
  for (const question of questions) {
    const good = { sleep_hours: 8, sleep_quality: 5, wake_rested: true, exercise_days: 5, steps_estimate: 10000,
      sitting_hours: 4, fruit_veg_portions: 6, water_glasses: 8, caffeine_drinks: 1, meal_pattern: 'regular',
      alcohol_units: 2, smoking: false, screen_time_hours: 2, stress: 2, mood: 4, energy: 4,
      social_contact: 'most_days', outdoor_minutes: 60 };
    const bad = { ...good, [question.id]: question.type === 'boolean' ? !good[question.id] :
      question.type === 'choice' ? question.options.at(-1).value :
      map.questions[question.id][0].better === 'high' ? question.min : question.max };
    const a = scores(good, questions, map), b = scores(bad, questions, map);
    assert.ok(Object.keys(b).some(k => b[k] > a[k]), question.id);
  }
});

test('Body score: weighted mean per area, pains raise an area, unanswered areas are left out', () => {
  const s = scores({ smoking: true }, questions, map);
  assert.deepEqual(s, { lungs: 1, heart: 1, chest: 1 });
  const mixed = scores({ smoking: true, exercise_days: 7 }, questions, map);
  assert.equal(mixed.heart, 0.7 / 1.7);
  const pained = scores({ smoking: false }, questions, map, [{ area: 'right_knee', level: 7, kind: 'pain' },
    { area: 'lungs', level: 3, kind: 'stiff' }, { area: 'nowhere', level: 10, kind: 'pain' }]);
  assert.equal(pained.right_knee, 0.7);
  assert.equal(pained.left_knee, undefined, 'a new entry on the right knee leaves the left knee alone');
  assert.equal(pained.lungs, 0.3);
  assert.equal(pained.nowhere, undefined);
  assert.deepEqual(scores({}, questions, map), {});
});

test('Body score: an override replaces entries by question id or area id', () => {
  const override = { questions: { smoking: [{ area: 'left_knee', weight: 1, better: 'low' }] },
    areas: [{ id: 'left_knee', label: 'Left knee joint', group: 'lower_body' }] };
  assert.deepEqual(scores({ smoking: true }, questions, map, [], override), { left_knee: 1 });
  const merged = mergeMap(map, override);
  assert.equal(merged.areas.find(a => a.id === 'left_knee').label, 'Left knee joint');
  assert.deepEqual(merged.aliases, map.aliases, 'the aliases stay');
  assert.deepEqual(mergeMap(map, { aliases: { kneecaps: ['left_knee'] } }).aliases.kneecaps, ['left_knee']);
  assert.equal(merged.areas.length, map.areas.length);
  assert.equal(map.questions.smoking.length, 3, 'the map itself is unchanged');
});

test('Body score: levels and the quick check', () => {
  assert.equal(levelOf(0, map.levels).label, 'Fine');
  assert.equal(levelOf(0.3, map.levels).label, 'Watch');
  assert.equal(levelOf(0.9, map.levels).label, 'Problem');
  assert.equal(levelOf(undefined, map.levels), undefined);
  const quick = quickSet(questions, map, 8);
  assert.equal(quick.length, 8);
  const reached = new Set(quick.flatMap(x => map.questions[x.id].map(l => l.area)));
  assert.equal(reached.size, map.areas.length, 'the quick check reaches every area');
  assert.deepEqual(quick, questions.filter(x => quick.includes(x)), 'in the form order');
});

test('Left and right (B5): 25 areas, no pair id left, each pair split into its two sides with the same links', () => {
  assert.equal(map.areas.length, 25);
  const ids = map.areas.map(a => a.id);
  for (const id of PAIRS) assert.ok(!ids.includes(id), id + ' is no longer an area');
  for (const list of Object.values(map.questions)) for (const l of list) assert.ok(!PAIRS.includes(l.area), l.area);
  assert.deepEqual(Object.keys(map.aliases), PAIRS);
  assert.deepEqual([...PAIR_IDS], PAIRS, 'the pain store reads the same old ids');
  for (const [old, sides] of Object.entries(map.aliases)) {
    assert.equal(sides.length, 2);
    const [l, r] = sides.map(id => map.areas.find(a => a.id === id));
    assert.ok(l.id.startsWith('left_') && r.id.startsWith('right_') && l.id.slice(5) === r.id.slice(6), old);
    assert.match(l.label, /^Left [a-z ]+$/);
    assert.equal(r.label, 'Right' + l.label.slice(4));
    assert.equal(l.group, r.group);
    assert.deepEqual(l.kinds, r.kinds);
    // Every question that reaches one side reaches the other, with the same weight and direction.
    for (const list of Object.values(map.questions)) {
      const a = list.find(x => x.area === l.id), b = list.find(x => x.area === r.id);
      assert.deepEqual(a && { weight: a.weight, better: a.better }, b && { weight: b.weight, better: b.better }, old);
    }
  }
  // Every question still reaches at least one area, and between them every area.
  for (const qn of questions) assert.ok(map.questions[qn.id].length, qn.id);
  assert.equal(new Set(Object.values(map.questions).flat().map(l => l.area)).size, 25);
  assert.deepEqual(readableIds(map).length, 32);
});

test('Left and right (B5): an older "knees" entry reads and colours both knees; a new right knee entry only the right', () => {
  assert.deepEqual(areasFor(map, 'knees'), ['left_knee', 'right_knee']);
  assert.deepEqual(areasFor(map, 'right_knee'), ['right_knee']);
  assert.deepEqual(areasFor(map, 'tail'), []);
  assert.deepEqual(areasFor(map, 'constructor'), [], 'only the map\'s own aliases');
  assert.equal(areaLabel(map, 'knees'), 'Knees (both)');
  assert.equal(areaLabel(map, 'wrists_hands'), 'Wrists and hands (both)');
  assert.equal(areaLabel(map, 'right_knee'), 'Right knee');
  const old = scores({}, questions, map, [{ area: 'knees', level: 7, kind: 'pain' }]);
  assert.deepEqual(old, { left_knee: 0.7, right_knee: 0.7 });
  const now = scores({}, questions, map, [{ area: 'right_knee', level: 7, kind: 'pain' }]);
  assert.deepEqual(now, { right_knee: 0.7 });
  // An older entry and a newer one together: each side takes the higher.
  assert.deepEqual(scores({}, questions, map, [{ area: 'knees', level: 3, kind: 'pain' }, { area: 'right_knee', level: 8, kind: 'pain' }]),
    { left_knee: 0.3, right_knee: 0.8 });
});
