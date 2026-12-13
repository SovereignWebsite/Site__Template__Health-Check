import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { scores, badness, levelOf, mergeMap, quickSet, kindsFor } from '../site/js/body-score.mjs';

const map = readJSON('site/data/body-map.json');
const q = id => questions.find(x => x.id === id);

test('Body map: the exact shape, every question linked to known areas, every area reachable', () => {
  assert.equal(map.version, 1);
  assert.deepEqual(Object.keys(map).sort(), ['areas', 'levels', 'questions', 'version']);
  const ids = new Set(map.areas.map(a => a.id));
  for (const id of ['head', 'neck', 'shoulders', 'upper_back', 'lower_back', 'chest', 'arms', 'elbows', 'wrists_hands',
    'hips', 'knees', 'ankles_feet', 'heart', 'lungs', 'stomach', 'liver', 'kidneys', 'brain']) assert.ok(ids.has(id), id);
  for (const id of ['heart', 'lungs', 'stomach', 'liver', 'kidneys', 'brain'])
    assert.equal(map.areas.find(a => a.id === id).group, 'organ');
  for (const a of map.areas) assert.deepEqual(Object.keys(a).sort(), ['group', 'id', 'kinds', 'label']);
  // R8-08, R10-07 (Dinis, 13 Dec 2026): organs take pain only; stiffness on joints and the back; weakness on limbs and joints.
  for (const a of map.areas.filter(a => a.group === 'organ')) assert.deepEqual(a.kinds, ['pain'], a.id);
  for (const id of ['knees', 'hips', 'elbows', 'shoulders', 'wrists_hands', 'ankles_feet']) assert.deepEqual(kindsFor(map, id), ['pain', 'stiff', 'weak'], id);
  assert.deepEqual(kindsFor(map, 'lower_back'), ['pain', 'stiff']);
  assert.deepEqual(kindsFor(map, 'arms'), ['pain', 'weak']);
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
  const pained = scores({ smoking: false }, questions, map, [{ area: 'knees', level: 7, kind: 'pain' },
    { area: 'lungs', level: 3, kind: 'stiff' }, { area: 'nowhere', level: 10, kind: 'pain' }]);
  assert.equal(pained.knees, 0.7);
  assert.equal(pained.lungs, 0.3);
  assert.equal(pained.nowhere, undefined);
  assert.deepEqual(scores({}, questions, map), {});
});

test('Body score: an override replaces entries by question id or area id', () => {
  const override = { questions: { smoking: [{ area: 'knees', weight: 1, better: 'low' }] },
    areas: [{ id: 'knees', label: 'Knee joints', group: 'lower_body' }] };
  assert.deepEqual(scores({ smoking: true }, questions, map, [], override), { knees: 1 });
  const merged = mergeMap(map, override);
  assert.equal(merged.areas.find(a => a.id === 'knees').label, 'Knee joints');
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
