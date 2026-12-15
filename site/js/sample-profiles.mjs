// Test data: seven fictional sample profiles, back-dated checks and a gradual series between two profiles.
// Pure and deterministic (no DOM, no network, no clock unless one is passed in). Every answer is fictional
// test data. The profiles describe habits on a simple scale for testing the interface; they are not a health
// assessment and carry no clinical meaning.
import { seededRandom, snap } from './api.mjs';

// Which way is "better" for each question, for ordering the sample profiles only (+1 higher, -1 lower).
export const DIRECTION = {
  sleep_hours: 1, sleep_quality: 1, wake_rested: 1, exercise_days: 1, steps_estimate: 1, sitting_hours: -1,
  fruit_veg_portions: 1, water_glasses: 1, caffeine_drinks: -1, meal_pattern: 1, alcohol_units: -1, smoking: -1,
  screen_time_hours: -1, stress: -1, mood: 1, energy: 1, social_contact: 1, outdoor_minutes: 1,
};
// Choice options from the least to the most favourable habit, for moving gradually between profiles.
export const CHOICE_ORDER = {
  meal_pattern: ['irregular', 'mixed', 'regular'],
  social_contact: ['rarely', 'weekly', 'most_days'],
};

// One column per profile, from 1 (very poor habits) to 7 (excellent habits).
const TABLE = {
  sleep_hours:        [4.5, 5, 6, 6.5, 7, 7.5, 8],
  sleep_quality:      [1, 2, 2, 3, 4, 4, 5],
  wake_rested:        [false, false, false, true, true, true, true],
  exercise_days:      [0, 0, 1, 2, 3, 5, 6],
  steps_estimate:     [1500, 3000, 4500, 6000, 8000, 10000, 12500],
  sitting_hours:      [13, 11, 10, 8.5, 7, 6, 5],
  fruit_veg_portions: [0, 1, 2, 3, 5, 6, 8],
  water_glasses:      [1, 2, 3, 5, 6, 8, 8],
  caffeine_drinks:    [8, 6, 5, 3, 2, 1, 1],
  meal_pattern:       ['irregular', 'irregular', 'mixed', 'mixed', 'regular', 'regular', 'regular'],
  alcohol_units:      [40, 30, 20, 14, 8, 4, 2],
  smoking:            [true, true, false, false, false, false, false],
  screen_time_hours:  [8, 6.5, 5, 4, 3, 2, 1.5],
  stress:             [5, 4, 4, 3, 2, 2, 1],
  mood:               [1, 2, 2, 3, 4, 4, 5],
  energy:             [1, 2, 2, 3, 4, 4, 5],
  social_contact:     ['rarely', 'rarely', 'weekly', 'weekly', 'weekly', 'most_days', 'most_days'],
  outdoor_minutes:    [5, 15, 25, 40, 60, 90, 120],
};
const NAMES = ['very poor', 'poor', 'below average', 'average', 'good', 'very good', 'excellent'];

// The fictional ratings of the named examples (?example=sam, ?example=jo), one per saved check, oldest first, each a
// whole number inside its area's range in body-map.json (review HC76-4: the back takes 3 to 10). Sam's right knee
// flares and settles, the left one creeps up; Jo's lower back, stiff from long sitting, eases as the sitting hours
// fall, down to a mild stiffness.
export const SAMPLE_PAINS = Object.freeze({
  sam: Object.freeze([
    Object.freeze({ area: 'right_knee', levels: Object.freeze([2, 4, 6, 5, 3, 0, 2, 3]) }),
    Object.freeze({ area: 'left_knee', levels: Object.freeze([1, 0, 2, 1, 3, 4, 3, 1]) }),
  ]),
  jo: Object.freeze([
    Object.freeze({ area: 'lower_back', levels: Object.freeze([7, 6, 5, 5, 6, 4, 3, 3]) }),
  ]),
});

export const PROFILES = NAMES.map((name, i) => ({
  level: i + 1,
  name: name[0].toUpperCase() + name.slice(1),
  label: `Sample profile ${i + 1} of 7: ${name} habits`,
}));

function checkLevel(level) {
  if (!Number.isInteger(level) || level < 1 || level > PROFILES.length) throw new RangeError('Choose a sample profile from 1 to 7.');
}

// The answers for one profile, kept within each question's range and step.
export function profileAnswers(questions, level) {
  checkLevel(level);
  const answers = {};
  for (const q of questions) {
    const v = TABLE[q.id]?.[level - 1];
    if (v === undefined) throw new Error(`No sample answer for ${q.id}.`);
    answers[q.id] = typeof v === 'number' ? snap(q, v) : v;
  }
  return answers;
}

// A date n weeks or n months before `now` (a Date or ISO string), as an ISO string. Months are calendar
// months in UTC; a day that does not exist in the earlier month becomes that month's last day (31 May less
// three months is 28 or 29 February).
export const UNITS = ['weeks', 'months'];
export function backdate(now, n = 0, unit = 'weeks') {
  const base = new Date(now);
  if (!Number.isFinite(base.getTime())) throw new RangeError('Choose a valid date.');
  if (!Number.isInteger(n) || n < 0 || n > 600) throw new RangeError('Choose a whole number from 0 to 600.');
  if (!UNITS.includes(unit)) throw new RangeError('Choose weeks or months.');
  if (unit === 'weeks') return new Date(base.getTime() - n * 7 * 86400000).toISOString();
  const y = base.getUTCFullYear(), m = base.getUTCMonth() - n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const d = new Date(base);
  d.setUTCDate(1);
  d.setUTCFullYear(y, m, Math.min(base.getUTCDate(), last));
  return d.toISOString();
}

// One step of a gradual change from profile `from` to profile `to`, at fraction t (0 to 1). The ends are the
// profiles exactly; points in between move proportionally, with a small seeded variation so a series looks
// lived in rather than drawn with a ruler. Yes or no answers change once, at a seeded point along the way.
function between(questions, from, to, t, rnd, cuts) {
  const a = profileAnswers(questions, from), b = profileAnswers(questions, to);
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {};
  for (const q of questions) {
    const x = a[q.id], y = b[q.id];
    if (q.type === 'boolean') out[q.id] = t < cuts[q.id] ? x : y;
    else if (q.type === 'choice') {
      const order = CHOICE_ORDER[q.id] || q.options.map(o => o.value);
      const i = order.indexOf(x), j = order.indexOf(y);
      const k = Math.round(i + (j - i) * t + (rnd() - 0.5) * 0.6);
      out[q.id] = order[Math.min(Math.max(k, Math.min(i, j)), Math.max(i, j))];
    } else {
      // Variation of up to a twelfth of the gap between the profiles, or half a step, whichever is larger.
      const spread = Math.max(q.step / 2, Math.abs(y - x) / 12);
      out[q.id] = snap(q, x + (y - x) * t + (rnd() - 0.5) * 2 * spread);
    }
  }
  return out;
}

// `count` checks, oldest first, `every` weeks or months apart, the last one at `now`. Each check is a
// complete, valid, fictional response ready for the store. The same options and seed give the same series.
export function generateSeries(questions, { from, to, count, every = 1, unit = 'months', now, seed = 2026, idPrefix = 'sample-series' } = {}) {
  checkLevel(from);
  checkLevel(to);
  if (!Number.isInteger(count) || count < 2 || count > 12) throw new RangeError('Choose from 2 to 12 checks.');
  if (!Number.isInteger(every) || every < 1 || every > 12) throw new RangeError('Choose a spacing from 1 to 12.');
  const rnd = seededRandom(seed);
  const cuts = {};
  for (const q of questions) if (q.type === 'boolean') cuts[q.id] = 0.3 + rnd() * 0.4;
  return Array.from({ length: count }, (_, i) => ({
    id: `${idPrefix}-${seed}-${i + 1}`,
    savedAt: backdate(now, (count - 1 - i) * every, unit),
    // The one label every visit save uses: the stored sheet accepts only known test labels (store.mjs RESPONSE_LABEL),
    // so a longer label made Advanced and View spreadsheet refuse the whole rehearsal sheet (round 1, R1-01).
    label: 'Synthetic test visit',
    answers: between(questions, from, to, i / (count - 1), rnd, cuts),
  }));
}

// A rough summary of how favourable a set of answers is, from 0 to 1, for tests and sorting only.
// It is not a health score and is never shown as one.
export function sampleScore(questions, answers) {
  let total = 0, n = 0;
  for (const q of questions) {
    const dir = DIRECTION[q.id];
    if (!dir) continue;
    const v = answers[q.id];
    let x;
    if (q.type === 'boolean') x = v ? 1 : 0;
    else if (q.type === 'choice') {
      const order = CHOICE_ORDER[q.id];
      x = order.indexOf(v) / (order.length - 1);
    } else {
      const lo = Math.min(...TABLE[q.id]), hi = Math.max(...TABLE[q.id]);
      x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    }
    total += dir > 0 ? x : 1 - x;
    n++;
  }
  return n ? total / n : 0;
}
