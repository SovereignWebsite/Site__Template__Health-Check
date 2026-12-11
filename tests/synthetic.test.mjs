import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { syntheticUsers, seededRandom } from '../site/js/synthetic.mjs';
import { validateAnswers } from '../site/js/questionnaire.mjs';

test('the generator is deterministic for a seed', () => {
  assert.deepEqual(syntheticUsers(questions, 5, 42), syntheticUsers(questions, 5, 42));
  assert.notDeepEqual(syntheticUsers(questions, 5, 42), syntheticUsers(questions, 5, 43));
  const a = seededRandom(7), b = seededRandom(7);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('every synthetic answer is valid and in range, across many seeds', () => {
  for (let seed = 1; seed <= 50; seed++) {
    for (const { response } of syntheticUsers(questions, 5, seed)) {
      const v = validateAnswers(questions, response.answers);
      assert.ok(v.ok, `seed ${seed}: ${JSON.stringify(v.errors)}`);
    }
  }
});

test('synthetic people are clearly fictional and labelled synthetic', () => {
  const users = syntheticUsers(questions, 12, 1);
  users.forEach(({ person }, i) => {
    assert.equal(person.name, `Test Person ${String(i + 1).padStart(2, '0')}`);
    assert.equal(person.synthetic, true);
    assert.match(person.label, /\(synthetic\)$/);
  });
});
