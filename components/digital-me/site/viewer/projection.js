// Frozen wire vocabulary from the Health Check v1.0.0 JSON Schema.
// Site__Template__Health-Check @ 06c51bfcce9a41b324d0d1639cb4f3b943f131b8
// Only definitions, never example answers, belong in this module.
const catalogue = [
  {"id":"sleep_hours","section":"Sleep","text":"On a usual night, how many hours do you sleep?","type":"number","unit":"hours","min":0,"max":16,"step":0.5},
  {"id":"sleep_quality","section":"Sleep","text":"How would you rate your sleep quality?","type":"scale","unit":"1 to 5","min":1,"max":5,"step":1},
  {"id":"wake_rested","section":"Sleep","text":"Do you usually wake feeling rested?","type":"boolean","unit":""},
  {"id":"exercise_days","section":"Activity","text":"On how many days a week do you exercise for 30 minutes or more?","type":"number","unit":"days a week","min":0,"max":7,"step":1},
  {"id":"steps_estimate","section":"Activity","text":"Roughly how many steps do you walk on a usual day?","type":"number","unit":"steps a day","min":0,"max":40000,"step":500},
  {"id":"sitting_hours","section":"Activity","text":"How many hours a day do you spend sitting?","type":"number","unit":"hours a day","min":0,"max":20,"step":0.5},
  {"id":"fruit_veg_portions","section":"Food and drink","text":"How many portions of fruit and vegetables do you eat on a usual day?","type":"number","unit":"portions a day","min":0,"max":15,"step":1},
  {"id":"water_glasses","section":"Food and drink","text":"How many glasses of water do you drink on a usual day?","type":"number","unit":"glasses a day","min":0,"max":20,"step":1},
  {"id":"caffeine_drinks","section":"Food and drink","text":"How many caffeinated drinks do you have on a usual day?","type":"number","unit":"drinks a day","min":0,"max":15,"step":1},
  {"id":"meal_pattern","section":"Food and drink","text":"How regular are your mealtimes?","type":"choice","unit":"","options":[{"value":"regular","label":"Mostly regular"},{"value":"mixed","label":"Sometimes regular"},{"value":"irregular","label":"Mostly irregular"}]},
  {"id":"alcohol_units","section":"Habits","text":"How many units of alcohol do you drink in a usual week?","type":"number","unit":"units a week","min":0,"max":100,"step":1},
  {"id":"smoking","section":"Habits","text":"Do you currently smoke or vape?","type":"boolean","unit":""},
  {"id":"screen_time_hours","section":"Habits","text":"Outside work, how many hours a day do you spend on screens?","type":"number","unit":"hours a day","min":0,"max":20,"step":0.5},
  {"id":"stress","section":"Wellbeing","text":"Over the last two weeks, how stressed have you felt?","type":"scale","unit":"1 to 5","min":1,"max":5,"step":1},
  {"id":"mood","section":"Wellbeing","text":"Over the last two weeks, how would you rate your mood?","type":"scale","unit":"1 to 5","min":1,"max":5,"step":1},
  {"id":"energy","section":"Wellbeing","text":"How would you rate your energy on a usual day?","type":"scale","unit":"1 to 5","min":1,"max":5,"step":1},
  {"id":"social_contact","section":"Wellbeing","text":"How often do you talk with friends or family?","type":"choice","unit":"","options":[{"value":"most_days","label":"Most days"},{"value":"weekly","label":"A few times a week"},{"value":"rarely","label":"Rarely"}]},
  {"id":"outdoor_minutes","section":"Wellbeing","text":"How many minutes a day do you spend outdoors?","type":"number","unit":"minutes a day","min":0,"max":600,"step":5}
]

const parts = ['left_arm', 'right_arm', 'left_knee', 'right_knee', 'head', 'back']
const demoOnly = parts.map(id => ({
  id, section: 'Body map', type: 'scale', unit: 'of 10', min: 0, max: 10, step: 1,
  text: `How much discomfort do you feel in your ${id.replace('_', ' ')}?`
}))

const titles = new Map(Object.entries({
  sleep_hours: 'Sleep duration', sleep_quality: 'Sleep quality', wake_rested: 'Waking rested',
  exercise_days: 'Exercise', steps_estimate: 'Steps', sitting_hours: 'Sitting time',
  fruit_veg_portions: 'Fruit and veg', water_glasses: 'Water', caffeine_drinks: 'Caffeine',
  meal_pattern: 'Mealtimes', alcohol_units: 'Alcohol', smoking: 'Smoking or vaping',
  screen_time_hours: 'Screen time', stress: 'Stress', mood: 'Mood', energy: 'Energy',
  social_contact: 'Social contact', outdoor_minutes: 'Time outdoors',
  left_arm: 'Left arm', right_arm: 'Right arm', left_knee: 'Left knee', right_knee: 'Right knee',
  head: 'Head', back: 'Back'
}))

const number = new Intl.NumberFormat('en-GB')

export function titleFor(q) {
  return titles.get(q.id) ?? q.text
}

export function format(q, answer) {
  if (answer.state === 'missing') return 'Missing'
  if (answer.state === 'withheld') return 'Withheld'
  const value = answer.value
  if (q.type === 'boolean') return value ? 'Yes' : 'No'
  if (q.type === 'choice') return q.options.find(option => option.value === value).label
  if (q.type === 'scale') return number.format(value) + ' / ' + q.max
  return (number.format(value) + ' ' + q.unit).trim()
}

// Ratio measures the presence of answers. Their values never affect it.
export function sectionList(projection, visitIndex) {
  const sections = new Map()
  const {answers} = projection.visits[visitIndex]
  for (const {id, section} of projection.questions) {
    if (!sections.has(section)) sections.set(section, {count: 0, total: 0})
    const entry = sections.get(section)
    entry.total++
    if (answers[id].state === 'value') entry.count++
  }
  return Array.from(sections, ([name, data]) => ({name, ratio: data.count / data.total}))
}

function check(condition) {
  // Never echo field contents into exceptions or console output.
  if (!condition) throw new TypeError('Invalid Digital Me projection')
}

function field(object, key) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key)
  check(descriptor?.enumerable && Object.hasOwn(descriptor, 'value'))
  return descriptor.value
}

function record(input, keys) {
  check(input !== null && typeof input === 'object' && !Array.isArray(input))
  const prototype = Object.getPrototypeOf(input)
  check(prototype === Object.prototype || prototype === null)
  check(Reflect.ownKeys(input).length === keys.length)
  return Object.fromEntries(keys.map(k => [k, field(input, k)]))
}

function list(input, map) {
  check(Array.isArray(input) && input.length > 0)
  check(Reflect.ownKeys(input).length === input.length + 1)
  return Object.freeze(Array.from({length: input.length}, (_, i) => map(field(input, i), i)))
}

// Exact structural equality, including option order. Rebuild only allowlisted keys.
function copyDefinition(input, expected) {
  if (Array.isArray(expected)) {
    check(Array.isArray(input) && input.length === expected.length)
    return list(input, (item, i) => copyDefinition(item, expected[i]))
  }
  if (typeof expected === 'object') {
    const keys = Object.keys(expected)
    const copy = record(input, keys)
    for (const k of keys) copy[k] = copyDefinition(copy[k], expected[k])
    return Object.freeze(copy)
  }
  check(input === expected)
  return expected
}

function cell(input, question) {
  check(input !== null && typeof input === 'object')
  const state = field(input, 'state')
  if (state === 'missing' || state === 'withheld') {
    return Object.freeze(record(input, ['state']))
  }
  check(state === 'value')
  const answer = record(input, ['state', 'value'])
  const {value} = answer
  if (question.type === 'boolean') {
    check(typeof value === 'boolean')
  } else if (question.type === 'choice') {
    check(question.options.some(option => option.value === value))
  } else {
    check(Number.isFinite(value) && value >= question.min && value <= question.max)
    check(Number.isInteger(value / question.step))
    if (value === 0) answer.value = 0
  }
  return Object.freeze(answer)
}

// The public mount calls validate(input) without options. Only the isolated
// fictional rehearsal host may opt in to the additional body map vocabulary.
export function validate(input, {demo = false} = {}) {
  const data = record(input, ['version', 'questions', 'visits'])
  if (data.version !== '1.0.0') throw new TypeError('Unsupported Digital Me version')
  const definitions = demo === true ? catalogue.concat(demoOnly) : catalogue
  check(Array.isArray(data.questions) && data.questions.length <= definitions.length)
  const ids = new Set()
  const questions = list(data.questions, q => {
    check(q !== null && typeof q === 'object')
    const id = field(q, 'id')
    const definition = definitions.find(item => item.id === id)
    check(definition && !ids.has(id))
    ids.add(id)
    return copyDefinition(q, definition)
  })

  const keys = [...ids]
  const selected = new Set()
  const visits = list(data.visits, (v, i) => {
    const {label, answers} = record(v, ['label', 'answers'])
    check(label === 'Visit ' + (i + 1))
    const copy = record(answers, keys)
    let hasSelection = false
    for (const q of questions) {
      const answer = cell(copy[q.id], q)
      copy[q.id] = answer
      if (answer.state !== 'withheld') {
        selected.add(q.id)
        hasSelection = true
      }
    }
    check(hasSelection)
    return Object.freeze({label, answers: Object.freeze(copy)})
  })
  check(selected.size === ids.size)
  return Object.freeze({version: data.version, questions, visits})
}
