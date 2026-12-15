import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionsDoc, questions, readJSON } from './helpers.mjs';
import { validateAnswers } from '../site/api/latest/questionnaire.mjs';

const schema = readJSON('site/api/latest/data/questions.schema.json');

// A small validator for the subset of JSON Schema that questions.schema.json uses (no dependencies).
function validate(node, value, path, errors) {
  if (node.$ref) node = node.$ref.split('/').slice(1).reduce((n, k) => n[k], schema);
  const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  if (node.const !== undefined && value !== node.const) errors.push(`${path}: must be ${node.const}`);
  if (node.enum && !node.enum.includes(value)) errors.push(`${path}: not one of ${node.enum}`);
  if (node.type) {
    const t = typeOf(value);
    if (!(t === node.type || (node.type === 'integer' && Number.isInteger(value)))) { errors.push(`${path}: must be ${node.type}`); return; }
  }
  if (typeof value === 'string') {
    if (node.minLength && value.length < node.minLength) errors.push(`${path}: too short`);
    if (node.pattern && !new RegExp(node.pattern).test(value)) errors.push(`${path}: does not match ${node.pattern}`);
  }
  if (typeof value === 'number' && node.exclusiveMinimum !== undefined && !(value > node.exclusiveMinimum)) errors.push(`${path}: too small`);
  if (Array.isArray(value)) {
    if (node.minItems && value.length < node.minItems) errors.push(`${path}: too few items`);
    if (node.items) value.forEach((v, i) => validate(node.items, v, `${path}[${i}]`, errors));
  }
  if (typeOf(value) === 'object') {
    for (const k of node.required || []) if (!(k in value)) errors.push(`${path}: ${k} is required`);
    if (node.additionalProperties === false) for (const k of Object.keys(value)) if (!(k in (node.properties || {}))) errors.push(`${path}: ${k} is not allowed`);
    for (const [k, sub] of Object.entries(node.properties || {})) if (k in value) validate(sub, value[k], `${path}.${k}`, errors);
    for (const rule of node.allOf || []) {
      const probe = []; validate(rule.if, value, path, probe);
      if (!probe.length && rule.then) validate(rule.then, value, path, errors);
    }
  }
}

test('questions.json is valid against questions.schema.json', () => {
  const errors = [];
  validate(schema, questionsDoc, '$', errors);
  assert.deepEqual(errors, []);
});

test('the schema check really catches a bad question', () => {
  const errors = [];
  validate(schema, { ...questionsDoc, questions: [{ id: 'Bad Id', section: 'x', text: 'x', type: 'number', unit: '', confidential: false }] }, '$', errors);
  assert.ok(errors.some((e) => e.includes('does not match')) && errors.some((e) => e.includes('min is required')));
});

test('18 questions with unique ids', () => {
  assert.equal(questions.length, 18);
  assert.equal(new Set(questions.map((q) => q.id)).size, 18);
});

test('ranges are sane', () => {
  for (const q of questions) {
    if (q.type === 'number' || q.type === 'scale') {
      assert.ok(q.min < q.max, `${q.id}: min < max`);
      assert.ok(q.step > 0 && q.step <= q.max - q.min, `${q.id}: step`);
      if (q.typical) assert.ok(q.min <= q.typical.min && q.typical.min <= q.typical.max && q.typical.max <= q.max, `${q.id}: typical inside the range`);
    }
    if (q.type === 'scale') assert.ok(q.labels?.min && q.labels?.max, `${q.id}: scale labels`);
    if (q.type === 'choice') assert.equal(new Set(q.options.map((o) => o.value)).size, q.options.length, `${q.id}: unique options`);
    if (q.type === 'boolean' || q.type === 'choice') assert.equal(q.typical, undefined, `${q.id}: no typical value for yes/no or choice`);
  }
});

test('at least 3 confidential questions, including alcohol, smoking and mood', () => {
  const c = questions.filter((q) => q.confidential).map((q) => q.id);
  assert.ok(c.length >= 3);
  for (const id of ['alcohol_units', 'smoking', 'mood']) assert.ok(c.includes(id), id);
});

test('validateAnswers accepts good answers and names the bad ones', () => {
  const good = {};
  for (const q of questions) good[q.id] = q.type === 'boolean' ? false : q.type === 'choice' ? q.options[0].value : q.min;
  assert.deepEqual(validateAnswers(questions, good), { ok: true, errors: [] });
  const bad = { ...good, sleep_hours: 30, steps_estimate: 1234, smoking: 'maybe', meal_pattern: 'never' };
  delete bad.mood;
  const ids = validateAnswers(questions, bad).errors.map((e) => e.id).sort();
  assert.deepEqual(ids, ['meal_pattern', 'mood', 'sleep_hours', 'smoking', 'steps_estimate']);
});

test('R3-02: number hints and step errors read without "steps of", with an example on the step', async () => {
  const { rangeHint, stepHint } = await import('../site/api/latest/questionnaire.mjs');
  const { checkDate } = await import('../site/api/latest/results.mjs');
  const by = Object.fromEntries(questions.map((q) => [q.id, q]));
  assert.equal(rangeHint(by.sleep_hours), '0 to 16 hours · whole or half numbers, for example 8.5');
  assert.equal(rangeHint(by.steps_estimate), '0 to 40,000 steps a day · a multiple of 500, for example 10,000');
  for (const q of questions.filter((x) => x.type === 'number')) {
    assert.doesNotMatch(rangeHint(q), /steps of/, q.id);
    if (q.step === 1) assert.equal(stepHint(q), 'whole numbers', q.id);
    const example = Number(stepHint(q).match(/for example ([\d,.]+)/)?.[1].replace(/,/g, '') ?? q.min);
    assert.ok(validateAnswers([q], { [q.id]: example }).ok, `${q.id}: the example passes the form's own check`);
  }
  assert.deepEqual(validateAnswers([by.steps_estimate], { steps_estimate: 8250 }).errors.map((e) => e.message), ['Please use a multiple of 500.']);
  assert.deepEqual(validateAnswers([by.sleep_hours], { sleep_hours: 7.25 }).errors.map((e) => e.message), ['Please use a whole or half number.']);
  // 09:30 on 12 Dec in the machine's own time zone: the page shows local time.
  assert.match(checkDate(new Date(2026, 11, 12, 9, 30).toISOString()), /^12 Dec 2026(,| at) 09:30$/);
});
