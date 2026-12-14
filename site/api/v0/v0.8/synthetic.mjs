// Synthetic test people and answers. Deterministic: the same seed always gives the same people and answers.
// Every person here is fictional ("Test Person 01" and so on) and labelled synthetic. Nothing is real data.

// mulberry32: a small, fast, seeded generator. Not for security; only for repeatable test data.
export function seededRandom(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const decimals = (step) => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };
export const snap = (q, v) => {
  const n = Math.round((v - q.min) / q.step);
  const x = Math.min(q.max, Math.max(q.min, q.min + n * q.step));
  return Number(x.toFixed(decimals(q.step)));
};

// One plausible answer: usually inside the form's typical range, sometimes elsewhere in the allowed range.
export function syntheticAnswer(q, rnd) {
  // A text answer (v0.8) is optional: synthetic people leave it empty, so no made-up words stand for a person's own.
  if (q.type === 'text') return null;
  if (q.type === 'boolean') return rnd() < 0.5;
  if (q.type === 'choice') return q.options[Math.floor(rnd() * q.options.length)].value;
  const lo = q.typical && rnd() < 0.8 ? q.typical.min : q.min;
  let hi = q.typical && rnd() < 0.8 ? q.typical.max : q.max;
  // Keep wide typical ranges (such as steps) to a believable everyday spread.
  if (hi - lo > (q.max - q.min) / 2) hi = lo + (q.max - q.min) / 3;
  return snap(q, lo + rnd() * Math.max(0, hi - lo));
}

export function syntheticPerson(index) {
  const nn = String(index).padStart(2, '0');
  return {
    id: `synthetic-${nn}`,
    name: `Test Person ${nn}`,
    synthetic: true,
    label: `Test Person ${nn} (synthetic)`,
    passphrase: `test passphrase for Test Person ${nn}`, // a made-up passphrase for demos only
  };
}

export function syntheticAnswers(questions, rnd) {
  const answers = {};
  for (const q of questions) answers[q.id] = syntheticAnswer(q, rnd);
  return answers;
}

// n synthetic people, each with one response. savedAt is fixed from the seed so the output is repeatable.
export function syntheticUsers(questions, n = 5, seed = 2026) {
  const rnd = seededRandom(seed);
  const base = Date.UTC(2026, 0, 1);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const person = syntheticPerson(i);
    out.push({
      person,
      response: {
        id: `${person.id}-r1`,
        savedAt: new Date(base + Math.floor(rnd() * 300) * 86400000).toISOString(),
        label: person.label,
        answers: syntheticAnswers(questions, rnd),
      },
    });
  }
  return out;
}
