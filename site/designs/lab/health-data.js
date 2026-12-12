// Offline adaptation of SovereignWebsite/Site__Template__Health-Check.
// https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/f59bd5b371be84f92c6e4933b6609cc85f6414d0/site/data/questions.json#L6-L23
// Labels, section order, units, numeric limits and confidentiality flags
// are preserved. Option strings replace wire codes and booleans. Scales
// stay numeric and keep both endpoints. Private is a display classification.
// These invented examples are held in memory. This file has no persistence.
const healthQuestions = [
  {"id":"sleep_hours","label":"On a usual night, how many hours do you sleep?","group":"Sleep","private":false,"type":"number","options":[],"min":0,"max":16,"step":0.5,"unit":"hours"},
  {"id":"sleep_quality","label":"How would you rate your sleep quality?","group":"Sleep","private":false,"type":"number","options":[],"min":1,"max":5,"step":1,"unit":"1 to 5","labels":{"min":"Very poor","max":"Very good"}},
  {"id":"wake_rested","label":"Do you usually wake feeling rested?","group":"Sleep","private":false,"type":"choice","options":["Yes","No"],"min":null,"max":null,"step":null,"unit":""},
  {"id":"exercise_days","label":"On how many days a week do you exercise for 30 minutes or more?","group":"Activity","private":false,"type":"number","options":[],"min":0,"max":7,"step":1,"unit":"days a week"},
  {"id":"steps_estimate","label":"Roughly how many steps do you walk on a usual day?","group":"Activity","private":false,"type":"number","options":[],"min":0,"max":40000,"step":500,"unit":"steps a day"},
  {"id":"sitting_hours","label":"How many hours a day do you spend sitting?","group":"Activity","private":false,"type":"number","options":[],"min":0,"max":20,"step":0.5,"unit":"hours a day"},
  {"id":"fruit_veg_portions","label":"How many portions of fruit and vegetables do you eat on a usual day?","group":"Food and drink","private":false,"type":"number","options":[],"min":0,"max":15,"step":1,"unit":"portions a day"},
  {"id":"water_glasses","label":"How many glasses of water do you drink on a usual day?","group":"Food and drink","private":false,"type":"number","options":[],"min":0,"max":20,"step":1,"unit":"glasses a day"},
  {"id":"caffeine_drinks","label":"How many caffeinated drinks do you have on a usual day?","group":"Food and drink","private":false,"type":"number","options":[],"min":0,"max":15,"step":1,"unit":"drinks a day"},
  {"id":"meal_pattern","label":"How regular are your mealtimes?","group":"Food and drink","private":false,"type":"choice","options":["Mostly regular","Sometimes regular","Mostly irregular"],"min":null,"max":null,"step":null,"unit":""},
  {"id":"alcohol_units","label":"How many units of alcohol do you drink in a usual week?","group":"Habits","private":true,"type":"number","options":[],"min":0,"max":100,"step":1,"unit":"units a week"},
  {"id":"smoking","label":"Do you currently smoke or vape?","group":"Habits","private":true,"type":"choice","options":["Yes","No"],"min":null,"max":null,"step":null,"unit":""},
  {"id":"screen_time_hours","label":"Outside work, how many hours a day do you spend on screens?","group":"Habits","private":false,"type":"number","options":[],"min":0,"max":20,"step":0.5,"unit":"hours a day"},
  {"id":"stress","label":"Over the last two weeks, how stressed have you felt?","group":"Wellbeing","private":true,"type":"number","options":[],"min":1,"max":5,"step":1,"unit":"1 to 5","labels":{"min":"Not at all","max":"Very"}},
  {"id":"mood","label":"Over the last two weeks, how would you rate your mood?","group":"Wellbeing","private":true,"type":"number","options":[],"min":1,"max":5,"step":1,"unit":"1 to 5","labels":{"min":"Very low","max":"Very good"}},
  {"id":"energy","label":"How would you rate your energy on a usual day?","group":"Wellbeing","private":false,"type":"number","options":[],"min":1,"max":5,"step":1,"unit":"1 to 5","labels":{"min":"Very low","max":"Very high"}},
  {"id":"social_contact","label":"How often do you talk with friends or family?","group":"Wellbeing","private":false,"type":"choice","options":["Most days","A few times a week","Rarely"],"min":null,"max":null,"step":null,"unit":""},
  {"id":"outdoor_minutes","label":"How many minutes a day do you spend outdoors?","group":"Wellbeing","private":false,"type":"number","options":[],"min":0,"max":600,"step":5,"unit":"minutes a day"}
]

// Synthetic diary for one fictional person. Each row maps to one question.
// Column 0 is the current example, columns 1 to 6 go backwards in time.
function healthExample(index = 0) {
  if (!Number.isInteger(index) || index < 0 || index > 6) {
    throw new RangeError('Choose a synthetic entry from 0 to 6.')
  }
  const regular = 'Mostly regular', mixed = 'Sometimes regular'
  const often = 'Most days', weekly = 'A few times a week'
  const diary = {
    sleep_hours:        [7.5, 7, 6, 8, 7.5, 7, 6.5],
    sleep_quality:      [4, 4, 3, 5, 4, 3, 3],
    wake_rested:        ['Yes', 'Yes', 'No', 'Yes', 'Yes', 'No', 'No'],
    exercise_days:      [4, 3, 3, 5, 4, 2, 3],
    steps_estimate:     [8500, 7500, 6000, 9500, 8000, 5500, 6500],
    sitting_hours:      [6.5, 7, 8.5, 5, 7.5, 9, 8],
    fruit_veg_portions: [5, 4, 4, 6, 5, 4, 5],
    water_glasses:      [7, 8, 6, 8, 7, 6, 7],
    caffeine_drinks:    [2, 2, 3, 1, 2, 2, 3],
    meal_pattern:       [regular, regular, mixed, regular, regular, mixed, mixed],
    alcohol_units:      [2, 0, 3, 2, 0, 2, 4],
    smoking:            ['No', 'No', 'No', 'No', 'No', 'No', 'No'],
    screen_time_hours:  [2.5, 3.5, 4, 2, 3, 4.5, 3.5],
    stress:             [2, 3, 3, 2, 2, 4, 3],
    mood:               [4, 4, 3, 5, 4, 3, 4],
    energy:             [4, 3, 3, 5, 4, 3, 3],
    social_contact:     [often, often, weekly, often, weekly, weekly, often],
    outdoor_minutes:    [45, 35, 25, 75, 40, 20, 30]
  }
  return Object.fromEntries(healthQuestions.map(({id}) => [id, diary[id][index]]))
}

function healthValidate(answers) {
  const missingOrInvalid = []
  for (const q of healthQuestions) {
    const v = answers && Object.prototype.hasOwnProperty.call(answers, q.id)
      ? answers[q.id] : undefined
    const ok = q.type === 'choice'
      ? q.options.includes(v)
      : Number.isFinite(v) && v >= q.min && v <= q.max &&
        Math.abs((v - q.min) / q.step - Math.round((v - q.min) / q.step)) < 1e-9
    if (!ok) missingOrInvalid.push(q.id)
  }
  return missingOrInvalid
}

if(typeof module!=='undefined')module.exports={healthQuestions,healthExample,healthValidate}
