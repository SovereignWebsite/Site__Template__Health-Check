import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {validate, format, sectionList, titleFor} from '../site/viewer/projection.js'

const fixture = (name = 'small') => JSON.parse(readFileSync(new URL('../site/examples/' + name + '.json', import.meta.url)))
const demo = {demo:true}

function rejects(edit, name = 'small', options) {
  const projection = fixture(name)
  edit(projection)
  assert.throws(() => validate(projection, options), TypeError, String(edit))
}

test('the four states in the issue example survive a round trip and format distinctly', () => {
  const source = fixture()
  const result = validate(source)
  assert.deepEqual(result, source)
  const display = result.visits.flatMap(v => result.questions.map(q => format(q, v.answers[q.id])))
  assert.deepEqual(display, ['0 days a week', 'No', 'Missing', 'Withheld'])
  assert.deepEqual(sectionList(result, 0), [{name:'Activity',ratio:1}, {name:'Sleep',ratio:1}])
  assert.deepEqual(sectionList(result, 1), [{name:'Activity',ratio:0}, {name:'Sleep',ratio:0}])
})

test('only the copy is deeply frozen, including choice options', () => {
  const source = fixture('visits')
  const result = validate(source)
  const question = questions => questions.find(q => q.id === 'meal_pattern')
  const ensureFrozen = item => {
    if (typeof item !== 'object') return
    assert.ok(Object.isFrozen(item))
    Object.values(item).forEach(ensureFrozen)
  }
  ensureFrozen(result)
  assert.deepEqual(validate(result), result)
  question(source.questions).options[1].label = 'New label'
  source.visits[0].answers.meal_pattern.value = 'regular'
  assert.equal(format(question(result.questions),result.visits[0].answers.meal_pattern), 'Sometimes regular')
  assert.throws(() => { result.visits[0].answers.meal_pattern.value = 'regular' }, TypeError)
})

test('the full fictional example has five sections, 14 selected questions and eight visits', () => {
  const p = validate(fixture('visits'))
  assert.equal(p.visits.length, 8)
  assert.equal(p.questions.length, 14)
  const sections = sectionList(p, 4)
  assert.equal(sections.length, 5)
  assert.deepEqual(sections[0], {name:'Sleep',ratio:2/3})
  assert.equal(format(p.questions[0], p.visits[0].answers.sleep_hours), '6.5 hours')
  assert.equal(titleFor({id:'unknown',text:'Example'}), 'Example')
})

test('body region rehearsal requires a separate opt-in and keeps the original answers intact', () => {
  const body = fixture('body')
  assert.throws(() => validate(body), TypeError)
  assert.throws(() => validate(body,{demo:'yes'}), TypeError)
  const p = validate(body, demo)
  assert.deepEqual(p.questions.slice(6), fixture('visits').questions)
  assert.deepEqual(p.visits.map(v => v.answers.left_arm.value), [0,2,5,undefined,7,6,4,3])
  assert.equal(format(p.questions[0], p.visits[3].answers.left_arm), 'Missing')
  assert.equal(format(p.questions[0], p.visits[7].answers.left_arm), '3 / 10')
  assert.equal(titleFor(p.questions[0]), 'Left arm')
  assert.equal(sectionList(p, 7).length, 6)
  rejects(p => { p.questions[1].text = 'Other' }, 'body', demo)
  rejects(p => { p.visits[1].answers.left_arm.value = 11 }, 'body', demo)
  rejects(p => { p.visits[1].answers.left_arm.value = 0.5 }, 'body', demo)
})

test('unknown versions, empty arrays, duplicate questions and unmatched IDs fail', () => {
  for (const edit of [
    p => { p.version = '1.0.1' },
    p => { p.questions = [] },
    p => { p.visits = [] },
    p => { p.questions[1] = p.questions[0] },
    p => { p.questions[0].id = 'another_id' },
    p => { p.visits[1].label = 'Visit 3' },
    p => { p.visits[0].label = '2026-04-08' },
    p => { delete p.visits[0].answers.exercise_days },
    p => { p.visits[0].answers.outdoor_minutes = {state:'missing'} },
    p => { p.visits[0].answers = null }
  ]) rejects(edit)
})

test('withheld throughout violates the union rule, entirely withheld visits violate selection', () => {
  rejects(p => { p.visits[0].answers.wake_rested = {state:'withheld'} })
  rejects(p => { p.visits[1].answers.exercise_days = {state:'withheld'} })
  const p = fixture()
  p.visits[0].answers.exercise_days = {state:'missing'}
  p.visits[0].answers.wake_rested = {state:'missing'}
  assert.deepEqual(validate(p), p)
})

test('no unselected metadata, raw notes, altered question definitions or free text', () => {
  for (const edit of [
    p => { p.identity = 'Example' },
    p => { p.visits[0].note = 'Example' },
    p => { p.visits[0].answers.exercise_days.comment = 'Example' },
    p => { p.questions[0].typical = {min:1,max:3} },
    p => { p.questions[0].max = 17 },
    p => { p.questions[0].text = 'Example' }
  ]) rejects(edit)
  rejects(p => { p.questions.find(q => q.type === 'choice').options[0].label = 'Example' }, 'visits')
  rejects(p => { p.questions.find(q => q.type === 'choice').options.reverse() }, 'visits')
})

test('answers honour exact types, bounds, steps and options, including all gaps', () => {
  for (const value of [null, true, '0', -1, 8, 3.5, NaN, Infinity, {}, []]) {
    rejects(p => { p.visits[0].answers.exercise_days.value = value })
  }
  for (const value of ['false', 0, null]) rejects(p => { p.visits[0].answers.wake_rested.value = value })
  for (const value of ['Sometimes regular', 1, 'unknown']) {
    rejects(p => { p.visits[0].answers.meal_pattern.value = value }, 'visits')
  }
  for (const answer of [
    {state:'value'}, {state:'skipped'}, {state:'missing',value:0}, {state:'withheld',value:false}
  ]) rejects(p => { p.visits[1].answers.exercise_days = answer })
})

test('non-JSON properties, sparse arrays and getters fail without running host code', () => {
  let invoked = false
  rejects(p => { delete p.questions[0] })
  rejects(p => { p[Symbol('hidden')] = 'hidden' })
  rejects(p => { p.visits.metadata = 'hidden' })
  rejects(p => { Object.defineProperty(p.questions[0], 'meta', {value:1}) })
  rejects(p => { Object.setPrototypeOf(p.visits[0], {data:1}) })
  rejects(p => { Object.defineProperty(p.visits[0].answers, 'wake_rested', {get() { invoked = true }}) })
  assert.equal(invoked, false)
})

// Set DIGITAL_ME_CONTRACT to docs/digital-me from the pinned Health Check tree.
// All inputs are read locally, with no download or fixture lookup by the viewer.
const directory = process.env.DIGITAL_ME_CONTRACT
function pinned(path, digest) {
  const source = readFileSync(join(directory, path))
  assert.equal(createHash('sha256').update(source).digest('hex'), digest)
  return JSON.parse(source)
}

test('Google conductor contract at 06c51bfcce9a41b324d0d1639cb4f3b943f131b8', {
  skip: directory ? false : 'Set DIGITAL_ME_CONTRACT to the pinned local handoff directory'
}, () => {
  const schema = pinned('schema.json', '58cfe514836e30af37b0c3ba573660ba0a134b91faed4752d93697e576625ec0')
  const full = pinned('examples/four-visits.json', '0b588129fe7ae985ea216e9d0055fb9b76ab43ada9cb43c43125c65a36af3c2a')
  const gaps = pinned('examples/gaps.json', '7394f83ac8930a8f6b1a14b5a1a13187b0715f35292f30714ffba2be88dfd122')
  for (const input of [full, gaps]) {
    assert.deepEqual(validate(input), input)
    assert.deepEqual(input.questions, schema.properties.questions.items.enum)
    assert.equal(input.questions.length, 18)
    assert.equal(sectionList(input, 0).length, 5)
    for (const q of input.questions) {
      for (const v of input.visits) assert.ok(format(q, v.answers[q.id]).length > 0)
    }
  }
  assert.equal(gaps.visits[1].answers.steps_estimate.state, 'missing')
  assert.equal(gaps.visits[1].answers.smoking.state, 'withheld')
  assert.equal(gaps.visits[2].answers.smoking.value, false)
  assert.equal(gaps.visits[2].answers.steps_estimate.value, 0)
})
