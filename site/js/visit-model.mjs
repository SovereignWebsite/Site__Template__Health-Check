import { validateAnswers } from './questionnaire.mjs';
import { formatValue } from './results.mjs';

export function recipientEmail(value) {
  const email = String(value ?? '').trim();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) || email.includes('..')) {
    throw Error('Enter one test email address.');
  }
  return email;
}

// A reader of a report has no form beside it, so a rating names its two ends: "2 out of 5 (1 = Not at all, 5 = Very)"
// (round 1, R1-02: a clinician could not tell whether 2 for stress was good or bad).
const anchors = q => q.type === 'scale' && q.labels ? ` (${q.min} = ${q.labels.min}, ${q.max} = ${q.labels.max})` : '';

// Explicit selection only. Internal IDs, keys, the patient label and other answers stay out.
export function reportText(questions, response, selected) {
  if (!response || !validateAnswers(questions, response.answers).ok) throw Error('No complete response.');
  const items = questions.filter(q => selected.has(q.id));
  if (!items.length || items.length !== selected.size) throw Error('Choose one or more answers.');
  return ['Health check | Synthetic test report', 'Fictional answers for testing only.',
    '', ...items.map(q => q.text + '  ' + formatValue(q, response.answers[q.id]) + anchors(q))].join('\n');
}

// History and Digital Me list visits by the visit's date, oldest first, not by the order they were saved: back-dated
// sample checks saved later still fall into place. Equal dates keep their save order. Returns a new array.
export function byVisitDate(rows) {
  const time = row => { const t = Date.parse(row?.savedAt); return Number.isFinite(t) ? t : Infinity; };
  return rows.map((row, i) => [time(row), i, row]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , row]) => row);
}
