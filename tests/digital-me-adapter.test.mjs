import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { project } from '../site/js/digital-me-adapter.mjs';

const fixture = name => readJSON('docs/digital-me/examples/' + name + '.json');
const one = (id, value) => project(questions, [{ answers: { [id]: value }, ids: [id] }]);

test('only selected cells and display metadata cross the boundary, with local visit ordinals', () => {
  const never = () => { throw Error('Read an unselected field.'); };
  const result = project(questions, [
    { ids: ['exercise_days', 'wake_rested'], id: 'internal', savedAt: '2026-10-01',
      answers: { wake_rested: false, exercise_days: 0, get smoking() { return never(); } } },
    { ids: ['exercise_days'], get key() { return never(); },
      answers: { get wake_rested() { return never(); }, get mood() { return never(); } } },
  ]);
  assert.deepEqual(result, {
    version: '1.0.0',
    questions: [
      { id: 'wake_rested', section: 'Sleep', text: 'Do you usually wake feeling rested?', type: 'boolean', unit: '' },
      { id: 'exercise_days', section: 'Activity', text: 'On how many days a week do you exercise for 30 minutes or more?',
        type: 'number', unit: 'days a week', min: 0, max: 7, step: 1 },
    ],
    visits: [
      { label: 'Visit 1', answers: { wake_rested: { state: 'value', value: false }, exercise_days: { state: 'value', value: 0 } } },
      { label: 'Visit 2', answers: { wake_rested: { state: 'withheld' }, exercise_days: { state: 'missing' } } },
    ],
  });
});

test('missing is distinct from withheld and inherited properties are never answers', () => {
  for (const answers of [{}, Object.create({ stress: 3 }), { stress: undefined }, { stress: null }, { stress: '' }]) {
    const data = project(questions, [{ answers, ids: ['stress'] }]);
    assert.deepEqual(data.visits[0].answers.stress, { state: 'missing' });
  }
});

test('no references back to source state, including choice labels', () => {
  const catalogue = structuredClone(questions);
  const choice = catalogue.find(q => q.id === 'meal_pattern');
  choice.options[0].extra = 'private';
  const answers = { meal_pattern: 'regular' };
  const snapshot = project(catalogue, [{ answers, ids: [choice.id] }]);
  choice.options[0].label = 'Edited';
  answers.meal_pattern = 'mixed';
  assert.deepEqual(snapshot.questions[0].options[0], { label: 'Mostly regular', value: 'regular' });
  assert.equal(snapshot.visits[0].answers.meal_pattern.value, 'regular');
  function check(node) {
    if (typeof node === 'object') {
      assert.ok(Object.isFrozen(node));
      Object.values(node).forEach(check);
    }
  }
  check(snapshot);
});

test('every selected visit requires a nonempty, unique, explicit set of known IDs', () => {
  for (const ids of [undefined, [], ['sleep_hours', 'sleep_hours'], ['stress', 'unknown'], ['__proto__'],
    ['constructor'], 'smoking', new Set(['smoking']), [null]]) {
    assert.throws(() => project(questions, [{ answers: {}, ids }]));
  }
  for (const selections of [undefined, {}, [], [null], Array(2), [{ ids: ['smoking'] }], [{ answers: [], ids: ['mood'] }]]) {
    assert.throws(() => project(questions, selections));
  }
  assert.throws(() => project(questions, [{ ids: ['energy'], answers: { energy: 1 } }, { ids: [], answers: {} }]));
});

test('invalid typed cells fail closed without reporting input values', () => {
  for (const [id, values] of Object.entries({
    exercise_days: [-1, 8, '1', false, Infinity, NaN, {}],
    sleep_hours: [6.25, 16.5, 6.50000000001],
    steps_estimate: [1001],
    stress: [0, 1.5, 6],
    wake_rested: [0, 1, 'false', []],
    social_contact: ['regular', 'private', { value: 'weekly' }],
  })) {
    for (const value of values) assert.throws(() => one(id, value), { message: 'Invalid selected answer.' });
  }
});

test('both fictional histories round-trip through the current 18 questions and pinned v1 schema catalogue', () => {
  const schema = readJSON('docs/digital-me/schema.json');
  for (const name of ['four-visits', 'gaps']) {
    const data = fixture(name);
    assert.equal(data.version, schema.properties.version.const);
    assert.equal(data.questions.length, 18);
    assert.deepEqual(data.questions, schema.properties.questions.items.enum);
    assert.deepEqual(data.questions.map(q => q.id), questions.map(q => q.id));
    assert.ok(data.visits.length > 1);
    const selections = data.visits.map(({ answers }) => {
      const ids = Object.keys(answers).filter(id => answers[id].state !== 'withheld');
      if (name === 'four-visits') assert.ok(Object.values(answers).every(cell => cell.state === 'value'));
      return { ids, answers: Object.fromEntries(ids.map(id => [id, answers[id].value])) };
    });
    assert.deepEqual(project(questions, selections), data);
  }
});

test('brief HC5 criterion 3: every key that crosses the boundary is on an allow-list, for all 18 questions', () => {
  const answers = {};
  for (const q of questions) answers[q.id] = q.type === 'boolean' ? true : q.type === 'choice' ? q.options[0].value : q.min;
  const ids = questions.map(q => q.id);
  const result = project(questions, [{ answers, ids, name: 'Sam', savedAt: '2026-12-12', id: 'v1', key: 'secret' }, { answers: {}, ids: ids.slice(0, 1) }]);
  const keys = o => Object.keys(o).sort();
  assert.deepEqual(keys(result), ['questions', 'version', 'visits']);
  const allowed = { boolean: ['id', 'section', 'text', 'type', 'unit'], number: ['id', 'max', 'min', 'section', 'step', 'text', 'type', 'unit'],
    scale: ['id', 'max', 'min', 'section', 'step', 'text', 'type', 'unit'], choice: ['id', 'options', 'section', 'text', 'type', 'unit'] };
  assert.equal(result.questions.length, 18);
  for (const q of result.questions) {
    assert.deepEqual(keys(q), allowed[q.type], q.id);
    if (q.type === 'choice') for (const o of q.options) assert.deepEqual(keys(o), ['label', 'value'], q.id);
  }
  for (const v of result.visits) {
    assert.deepEqual(keys(v), ['answers', 'label']);
    assert.match(v.label, /^Visit [12]$/);
    assert.deepEqual(keys(v.answers), [...ids].sort());
    for (const c of Object.values(v.answers)) assert.deepEqual(keys(c), c.state === 'value' ? ['state', 'value'] : ['state']);
  }
  assert.doesNotMatch(JSON.stringify(result), /Sam|2026-12-12|"v1"|secret/);
});
