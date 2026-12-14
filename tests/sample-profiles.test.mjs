import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { validateAnswers } from '../site/api/latest/questionnaire.mjs';
import {
  PROFILES, DIRECTION, CHOICE_ORDER, profileAnswers, backdate, generateSeries, sampleScore,
} from '../site/js/sample-profiles.mjs';

const NOW = '2026-12-13T10:30:00.000Z';
const valid = answers => {
  const v = validateAnswers(questions, answers);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.equal(Object.keys(answers).length, questions.length);
};
// Oriented so that a higher number is always the more favourable habit.
const oriented = (q, v) => {
  const d = DIRECTION[q.id];
  if (q.type === 'boolean') return d * (v ? 1 : 0);
  if (q.type === 'choice') return d * CHOICE_ORDER[q.id].indexOf(v);
  return d * v;
};

test('Samples: seven named profiles, worst to best, with neutral labels', () => {
  assert.equal(PROFILES.length, 7);
  assert.deepEqual(PROFILES.map(p => p.level), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(PROFILES[0].label, 'Sample profile 1 of 7: very poor habits');
  assert.equal(PROFILES[6].label, 'Sample profile 7 of 7: excellent habits');
  for (const p of PROFILES) assert.doesNotMatch(p.label, /diagnos|disease|disorder|risk|patient/i);
  assert.ok(questions.every(q => DIRECTION[q.id]), 'every question has a direction');
  for (const [id, order] of Object.entries(CHOICE_ORDER)) {
    assert.deepEqual([...order].sort(), questions.find(q => q.id === id).options.map(o => o.value).sort());
  }
});

test('Samples: every profile is a valid answer for every question, within range and step', () => {
  for (const p of PROFILES) valid(profileAnswers(questions, p.level));
  assert.throws(() => profileAnswers(questions, 0), RangeError);
  assert.throws(() => profileAnswers(questions, 8), RangeError);
  assert.deepEqual(profileAnswers(questions, 3), profileAnswers(questions, 3));
});

test('Samples: profiles move from worst to best on every question, and are coherent at the ends', () => {
  const all = PROFILES.map(p => profileAnswers(questions, p.level));
  for (const q of questions) {
    const values = all.map(a => oriented(q, a[q.id]));
    for (let i = 1; i < values.length; i++) assert.ok(values[i] >= values[i - 1], q.id + ' at profile ' + (i + 1));
    assert.ok(values[6] > values[0], q.id + ' differs between profile 1 and 7');
  }
  const scores = all.map(a => sampleScore(questions, a));
  for (let i = 1; i < 7; i++) assert.ok(scores[i] > scores[i - 1]);
  const [worst, best] = [all[0], all[6]];
  assert.equal(worst.smoking, true);
  assert.equal(worst.exercise_days, 0);
  assert.ok(worst.sleep_hours < 6 && worst.stress === 5 && worst.mood === 1);
  assert.equal(best.smoking, false);
  assert.ok(best.sleep_hours >= 7 && best.exercise_days >= 5 && best.stress === 1 && best.mood === 5);
});

test('Samples: back-dating is exactly n weeks or n calendar months before a fixed now', () => {
  assert.equal(backdate(NOW, 0, 'weeks'), NOW);
  assert.equal(backdate(NOW, 0, 'months'), NOW);
  assert.equal(backdate(NOW, 1, 'weeks'), '2026-12-06T10:30:00.000Z');
  for (const n of [1, 2, 5, 26, 52]) {
    assert.equal(Date.parse(NOW) - Date.parse(backdate(NOW, n, 'weeks')), n * 7 * 86400000);
  }
  assert.equal(backdate(NOW, 3, 'months'), '2026-09-13T10:30:00.000Z');
  assert.equal(backdate(NOW, 12, 'months'), '2025-12-13T10:30:00.000Z');
  assert.equal(backdate(NOW, 14, 'months'), '2025-10-13T10:30:00.000Z');
  for (let n = 0; n <= 24; n++) {
    const d = new Date(backdate(NOW, n, 'months'));
    const months = (2026 - d.getUTCFullYear()) * 12 + 11 - d.getUTCMonth();
    assert.equal(months, n);
    assert.equal(d.getUTCDate(), 13);
    assert.equal(d.toISOString().slice(10), NOW.slice(10));
  }
  // A day the earlier month lacks becomes its last day.
  assert.equal(backdate('2026-05-31T09:00:00.000Z', 3, 'months'), '2026-02-28T09:00:00.000Z');
  assert.equal(backdate('2024-03-31T09:00:00.000Z', 1, 'months'), '2024-02-29T09:00:00.000Z');
  assert.equal(backdate(new Date(NOW), 2, 'weeks'), '2026-11-29T10:30:00.000Z');
  assert.throws(() => backdate(NOW, -1, 'weeks'), RangeError);
  assert.throws(() => backdate(NOW, 1.5, 'weeks'), RangeError);
  assert.throws(() => backdate(NOW, 1, 'days'), RangeError);
  assert.throws(() => backdate('not a date', 1, 'weeks'), RangeError);
});

test('Samples: a series has the count and spacing asked for, ending now, all valid and labelled as test data', () => {
  const series = generateSeries(questions, { from: 2, to: 6, count: 6, every: 1, unit: 'months', now: NOW, seed: 7 });
  assert.equal(series.length, 6);
  assert.deepEqual(series.map(s => s.savedAt.slice(0, 10)),
    ['2026-07-13', '2026-08-13', '2026-09-13', '2026-10-13', '2026-11-13', '2026-12-13']);
  assert.equal(new Set(series.map(s => s.id)).size, 6);
  for (const s of series) {
    valid(s.answers);
    assert.match(s.label, /\b(test|synthetic)\b/i);
    assert.match(s.id, /^[a-zA-Z0-9_-]{1,256}$/);
  }
  assert.deepEqual(series[0].answers, profileAnswers(questions, 2));
  assert.deepEqual(series.at(-1).answers, profileAnswers(questions, 6));
  const weekly = generateSeries(questions, { from: 1, to: 7, count: 12, every: 2, unit: 'weeks', now: NOW, seed: 1 });
  for (let i = 1; i < weekly.length; i++) {
    assert.equal(Date.parse(weekly[i].savedAt) - Date.parse(weekly[i - 1].savedAt), 14 * 86400000);
  }
  assert.equal(weekly.at(-1).savedAt, NOW);
  assert.throws(() => generateSeries(questions, { from: 2, to: 6, count: 1, now: NOW }), RangeError);
  assert.throws(() => generateSeries(questions, { from: 2, to: 6, count: 13, now: NOW }), RangeError);
  assert.throws(() => generateSeries(questions, { from: 0, to: 6, count: 4, now: NOW }), RangeError);
});

test('Samples: a series moves gradually from start to end, with small variation, for many seeds', () => {
  for (let seed = 1; seed <= 60; seed++) {
    for (const [from, to] of [[1, 7], [2, 6], [7, 1], [3, 5], [4, 4]]) {
      const count = 2 + (seed % 11);
      const series = generateSeries(questions, { from, to, count, every: 1, unit: 'weeks', now: NOW, seed });
      const scores = series.map(s => { valid(s.answers); return sampleScore(questions, s.answers); });
      const a = sampleScore(questions, profileAnswers(questions, from));
      const b = sampleScore(questions, profileAnswers(questions, to));
      const sign = Math.sign(b - a);
      scores.forEach((s, i) => {
        // Each check stays close to the straight line between the two profiles. The two yes or no answers
        // change once each at a seeded point, which alone can move a check 2/18 (0.11) off the line.
        const line = a + (b - a) * i / (count - 1);
        assert.ok(Math.abs(s - line) < 0.15, `seed ${seed}, ${from} to ${to}, check ${i + 1}: ${s} vs ${line}`);
        // Monotone-ish: no step goes back by more than a little.
        if (i && sign) assert.ok(sign * (s - scores[i - 1]) > -0.08, `seed ${seed}, ${from} to ${to}, step ${i}`);
      });
      if (sign) assert.ok(sign * (scores.at(-1) - scores[0]) > 0);
    }
  }
  // Interior checks vary, so a series does not look drawn with a ruler.
  const a = generateSeries(questions, { from: 2, to: 6, count: 6, now: NOW, seed: 3 });
  const b = generateSeries(questions, { from: 2, to: 6, count: 6, now: NOW, seed: 4 });
  assert.notDeepEqual(a.slice(1, -1).map(s => s.answers), b.slice(1, -1).map(s => s.answers));
});

test('Samples: a series is the same for the same seed', () => {
  const options = { from: 2, to: 6, count: 8, every: 3, unit: 'weeks', now: NOW, seed: 2026 };
  assert.deepEqual(generateSeries(questions, options), generateSeries(questions, options));
  assert.notDeepEqual(generateSeries(questions, options), generateSeries(questions, { ...options, seed: 2027 }));
});
