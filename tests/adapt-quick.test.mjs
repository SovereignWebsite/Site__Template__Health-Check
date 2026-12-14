import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { quickSet, adaptQuick } from '../site/api/latest/body-score.mjs';

const map = readJSON('site/api/latest/data/body-map.json');
const base = quickSet(questions, map, 8);
const ids = list => list.map(e => e.q.id);
const linked = area => questions.filter(q => (map.questions[q.id] ?? []).some(l => l.area === area)).map(q => q.id);

test('Adapt: no pains adds nothing; an unknown area adds nothing', () => {
  assert.deepEqual(adaptQuick(base, questions, map, []), []);
  assert.deepEqual(adaptQuick(base, questions, map, [{ area: 'tail', level: 5 }]), []);
});

test('Adapt: right knee pain adds the knee questions not yet in the quick set, in form order, with the right knee as reason', () => {
  const added = adaptQuick(base, questions, map, [{ area: 'right_knee', level: 6, kind: 'pain' }]);
  const want = linked('right_knee').filter(id => !base.some(q => q.id === id));
  assert.ok(want.length > 0, 'the map links at least one knee question outside the quick set');
  assert.deepEqual(ids(added), want);
  assert.ok(added.every(e => e.area === 'right_knee'));
  assert.ok(added.every(e => !base.includes(e.q)), 'nothing already in the set is added twice');
});

test('Adapt: an older entry on the old "knees" id adds the questions either knee would', () => {
  const old = adaptQuick(base, questions, map, [{ area: 'knees', level: 6, kind: 'pain' }]);
  assert.deepEqual(ids(old), ids(adaptQuick(base, questions, map, [{ area: 'left_knee' }])));
  assert.ok(old.length > 0 && old.every(e => e.area === 'knees'));
});

test('Adapt: the same input gives the same output, and a second area keeps the first one\'s questions first', () => {
  const one = adaptQuick(base, questions, map, [{ area: 'right_knee' }]);
  assert.deepEqual(adaptQuick(base, questions, map, [{ area: 'right_knee' }]), one);
  const two = adaptQuick(base, questions, map, [{ area: 'right_knee' }, { area: 'head' }], {}, one);
  assert.deepEqual(ids(two).slice(0, one.length), ids(one));
  assert.equal(new Set(ids(two)).size, two.length, 'no question twice');
  for (const e of two.slice(one.length)) assert.equal(e.area, 'head');
});

test('Adapt: removing the pain removes unanswered added questions and keeps answered ones', () => {
  const pains = [{ area: 'head' }];
  const added = adaptQuick(base, questions, map, pains);
  assert.ok(added.length >= 2, 'head adds at least two questions');
  const answered = added[0].q.id;
  const after = adaptQuick(base, questions, map, [], { [answered]: 3 }, added);
  assert.deepEqual(ids(after), [answered]);
  assert.equal(after[0].area, 'head', 'it keeps its reason');
  assert.deepEqual(adaptQuick(base, questions, map, [], {}, added), []);
});

test('Adapt: the inputs are not changed', () => {
  const pains = [{ area: 'right_knee' }], answers = { energy: 4 };
  const before = JSON.stringify([pains, answers, base.map(q => q.id)]);
  adaptQuick(base, questions, map, pains, answers, []);
  assert.equal(JSON.stringify([pains, answers, base.map(q => q.id)]), before);
});
