// Run locally with node --test src/health-data.test.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { healthQuestions, healthExample, healthValidate } = require('../../site/designs/lab/health-data.js')
const ids = healthQuestions.map(q => q.id)

test('All 18 fields match the adaptation of f59bd5b data/questions.json', () => {
  assert.equal(healthQuestions.length, 18)
  assert.equal(new Set(ids).size, 18)
  assert.deepEqual(healthQuestions.reduce((groups, q) => {
    groups[q.group] = (groups[q.group] || 0) + 1
    return groups
  }, {}), { Sleep: 3, Activity: 3, 'Food and drink': 4, Habits: 3, Wellbeing: 5 })
  assert.deepEqual(healthQuestions.filter(q => q.private).map(q => q.id),
    ['alcohol_units', 'smoking', 'stress', 'mood'])
  assert.deepEqual(healthQuestions.filter(q => q.labels).map(q => [q.id,q.labels.min,q.labels.max]), [
    ['sleep_quality','Very poor','Very good'], ['stress','Not at all','Very'],
    ['mood','Very low','Very good'], ['energy','Very low','Very high']
  ])
  // Fingerprint covers every label, endpoint, option, unit and flag in order.
  assert.equal(createHash('sha256').update(JSON.stringify(healthQuestions)).digest('hex'),
    '38404884740865535ddd5ae833456c19d5df73c0f6b95e398330fcfaf4137452')
})

test('Seven independent synthetic entries are complete, deterministic and valid', () => {
  const snapshots = new Set()
  assert.deepEqual(healthExample(), healthExample(0))
  for (let i = 0; i <= 6; i++) {
    const response = healthExample(i)
    snapshots.add(JSON.stringify(response))
    assert.deepEqual(response, healthExample(i))
    assert.deepEqual(Object.keys(response), ids)
    assert.deepEqual(healthValidate(response), [])
    response.mood = null
    assert.notEqual(healthExample(i).mood, null)
  }
  assert.equal(snapshots.size, 7)
  for (const i of [-1,7,1.5,NaN,'2',null]) assert.throws(() => healthExample(i), RangeError)
})

test('Missing and invalid IDs are returned exactly once in source order', () => {
  for (const answers of [undefined,null,{},Object.create(healthExample())]) {
    assert.deepEqual(healthValidate(answers), ids)
  }
  const bad = {...healthExample(), smoking: true, steps_estimate: 1234, sleep_hours: 30, meal_pattern:'never'}
  delete bad.mood
  assert.deepEqual(healthValidate(bad), ['sleep_hours','steps_estimate','meal_pattern','smoking','mood'])
})

test('Each choice accepts only exact option labels. All numeric ticks including endpoints pass', () => {
  const response = healthExample()
  for (const q of healthQuestions) {
    const check = value => healthValidate({...response, [q.id]:value})
    const invalid = [null,undefined,'',false,true,NaN,Infinity,-Infinity,'other']
    if (q.type === 'choice') {
      for (const label of q.options) {
        assert.deepEqual(check(label), [])
        invalid.push(label.toLowerCase(), ' '+label)
      }
    } else {
      assert.equal(q.type,'number')
      assert.ok(q.step>0)
      for (let n=q.min; n<=q.max; n+=q.step) assert.deepEqual(check(n), [])
      invalid.push(q.min-q.step, q.max+q.step, q.min+q.step/2, String(q.min))
    }
    for (const value of invalid) assert.deepEqual(check(value), [q.id], q.id)
  }
})

test('Plain script works with neither CommonJS nor DOM nor network globals', () => {
  const source = readFileSync(require.resolve('../../site/designs/lab/health-data.js'),'utf8')
  const result = runInNewContext(source+'\nJSON.stringify(healthValidate(healthExample(6)))', {})
  assert.equal(result,'[]')
})
