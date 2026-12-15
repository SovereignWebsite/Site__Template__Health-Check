import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { scores, badness, levelOf, mergeMap, quickSet, kindsFor, areasFor, areaLabel, readableIds, bandFor, bandWord, BANDS, rangeFor,
  levelsFor, levelAllowed, foldPains } from '../site/api/latest/body-score.mjs';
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
  // B18 (v0.9): an area has a label and a group, and a "range" when it uses only part of the 0 to 10 scale.
  for (const a of map.areas) assert.deepEqual(Object.keys(a).filter(k => k !== 'range').sort(), ['group', 'id', 'label'], a.id);
  // The head and the organs pain only (7 to 10); the neck and the back stiffness and pain (3 to 10); limbs and joints all.
  for (const a of map.areas.filter(a => a.group === 'organ')) assert.deepEqual(a.range, [7, 10], a.id);
  for (const id of ['head', 'chest']) assert.deepEqual(rangeFor(map, id), { min: 7, max: 10 }, id);
  for (const id of ['neck', 'upper_back', 'lower_back']) assert.deepEqual(rangeFor(map, id), { min: 3, max: 10 }, id);
  for (const side of ['left_', 'right_']) {
    for (const id of ['knee', 'hip', 'elbow', 'shoulder', 'wrist_hand', 'ankle_foot', 'arm']) assert.deepEqual(kindsFor(map, side + id), ['pain', 'stiff', 'weak'], side + id);
  }
  assert.deepEqual(kindsFor(map, 'lower_back'), ['pain', 'stiff']);
  assert.deepEqual(kindsFor(map, 'head'), ['pain']);
  assert.deepEqual(kindsFor({ areas: [{ id: 'x' }] }, 'x'), ['pain', 'stiff', 'weak'], 'an area without a range uses the whole scale');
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
    assert.deepEqual(l.range, r.range);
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

// B18 (Dinis, 14 and 15 Dec 2026): one rating from 0 to 10 per area, read as a spectrum.
test('B18: bandFor reads 0 to 2 as weakness, 3 to 6 as stiffness and 7 to 10 as pain, and nothing else', () => {
  const want = ['weak', 'weak', 'weak', 'stiff', 'stiff', 'stiff', 'stiff', 'pain', 'pain', 'pain', 'pain'];
  for (let n = 0; n <= 10; n++) assert.equal(bandFor(n), want[n], String(n));
  // The two boundaries.
  assert.equal(bandFor(2), 'weak'); assert.equal(bandFor(3), 'stiff');
  assert.equal(bandFor(6), 'stiff'); assert.equal(bandFor(7), 'pain');
  for (const bad of [-1, 11, 2.5, '3', null, undefined, NaN]) assert.equal(bandFor(bad), null, String(bad));
  assert.equal(bandWord(2), 'Weakness'); assert.equal(bandWord(3), 'Stiffness'); assert.equal(bandWord(7, { lower: true }), 'pain');
  assert.equal(bandWord(12), '');
  assert.deepEqual(BANDS.map(b => [b.id, b.min, b.max]), [['weak', 0, 2], ['stiff', 3, 6], ['pain', 7, 10]]);
});

test('B18: restricted areas offer only their numbers; a bad or missing range is the whole scale', () => {
  assert.deepEqual(levelsFor(map, 'head'), [7, 8, 9, 10]);
  assert.deepEqual(levelsFor(map, 'lower_back'), [3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(levelsFor(map, 'right_knee'), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(levelAllowed(map, 'head', 6), false);
  assert.equal(levelAllowed(map, 'head', 7), true);
  assert.equal(levelAllowed(map, 'right_knee', 0), true);
  assert.equal(levelAllowed(map, 'right_knee', 11), false);
  assert.deepEqual(rangeFor(map, 'knees'), { min: 0, max: 10 }, 'an old pair id');
  for (const range of [[5, 2], [-1, 4], [0, 11], [1.5, 3], 'x', [3]]) {
    assert.deepEqual(rangeFor({ areas: [{ id: 'x', range }] }, 'x'), { min: 0, max: 10 }, JSON.stringify(range));
  }
});

test('B18, HC76-1: older separate ratings fold to one per area: the highest level, whatever its kind, the number as it was', () => {
  assert.deepEqual(foldPains([
    { area: 'right_knee', level: 3, kind: 'weak' }, { area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 2, kind: 'pain' },
    { area: 'lower_back', level: 1, kind: 'weak' }, { area: 'lower_back', level: 5, kind: 'stiff' },
    { area: 'left_elbow', level: 9, kind: 'weak' },
  ]), [
    // A stiffness of 8 is the highest: 8 on the new scale, pain.
    { area: 'right_knee', level: 8, kind: 'pain' },
    { area: 'lower_back', level: 5, kind: 'stiff' },
    // A weakness of 9 is 9 on the new scale: pain.
    { area: 'left_elbow', level: 9, kind: 'pain' },
  ]);
  // The finding: a stiffness of 8 and a pain of 0 at one moment is 8 (pain band), never 0 (weakness), in either order.
  for (const order of [[0, 1], [1, 0]]) {
    const two = [{ area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 0, kind: 'pain' }];
    assert.deepEqual(foldPains(order.map(i => two[i])), [{ area: 'right_knee', level: 8, kind: 'pain' }]);
  }
  // A pain of 2 and a weakness of 1: 2, the weakness band (the band follows the number).
  assert.deepEqual(foldPains([{ area: 'neck', level: 2, kind: 'pain' }, { area: 'neck', level: 1, kind: 'weak' }]),
    [{ area: 'neck', level: 2, kind: 'weak' }]);
  // A new rating has no kind: its own band counts; not a valid level: left out.
  assert.deepEqual(foldPains([{ area: 'head', level: 8 }, { area: 'neck', level: null }, { area: 'chest', level: 12 }, null]),
    [{ area: 'head', level: 8, kind: 'pain' }]);
  // The body map's colours use the one folded value: an older check with pain 2 and stiffness 8 on one knee scores 0.8,
  // and stiffness 8 with pain 0 too (scores folds the same way).
  const s = scores({}, [], map, [{ area: 'right_knee', level: 2, kind: 'pain' }, { area: 'right_knee', level: 8, kind: 'stiff' }]);
  assert.equal(s.right_knee, 0.8);
  assert.equal(scores({}, [], map, [{ area: 'right_knee', level: 8, kind: 'stiff' }, { area: 'right_knee', level: 0, kind: 'pain' }]).right_knee, 0.8);
});

