// The measures a person can import or record as dated entries (plan item B7, Dinis, 13 Dec 2026: "import data
// (weight)"): a small fixed catalogue, each with a label, a unit and the range and step a value must meet. The same
// list is published as data/measures.json for other sites; the entry log checks against this copy, so it needs no
// fetch. A site that needs another measure asks for it in a new API version.
export const MEASURES = Object.freeze([
  { id: 'weight_kg', label: 'Weight', unit: 'kg', min: 20, max: 300, step: 0.1 },
  { id: 'resting_heart_rate_bpm', label: 'Resting heart rate', unit: 'bpm', min: 30, max: 220, step: 1 },
  { id: 'sleep_hours', label: 'Sleep', unit: 'hours', min: 0, max: 24, step: 0.25 },
  { id: 'steps_per_day', label: 'Steps', unit: 'steps a day', min: 0, max: 100000, step: 1 },
].map(m => Object.freeze(m)));

export const measureById = (id, measures = MEASURES) => measures.find(m => m.id === id) ?? null;

// The number of decimal places a step has (0.1 -> 1, 0.25 -> 2, 1 -> 0).
const places = step => (String(step).split('.')[1] || '').length;

// A value rounded to the measure's step (82.43 kg -> 82.4), as a plain number without binary noise.
export function toStep(measure, v) {
  const n = Math.round(v / measure.step) * measure.step;
  return Number(n.toFixed(places(measure.step)));
}

// True when v is a finite number in the measure's range and on its step.
export function measureValueOk(measure, v) {
  if (!measure || typeof v !== 'number' || !Number.isFinite(v) || v < measure.min || v > measure.max) return false;
  return Math.abs(toStep(measure, v) - v) < 1e-9;
}

// "82.4 kg", "7.5 hours", "8,400 steps a day".
export function formatMeasure(measure, v) {
  if (v === null || v === undefined) return 'no value';
  const n = measure.step >= 1 ? Math.round(v).toLocaleString('en-GB') : String(v);
  return n + ' ' + measure.unit;
}
