import { config } from '../api/latest/config.js';
const PRODUCT = config.productName || 'Health check'; // config.productName: a site's own name in these strings
import { validateAnswers } from '../api/latest/questionnaire.mjs';
import { formatValue } from '../api/latest/results.mjs';

export function recipientEmail(value) {
  const email = String(value ?? '').trim();
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) || email.includes('..')) {
    throw Error('Enter one test email address.');
  }
  return email;
}

// The text written to the shared report in Drive, byte for byte as before round 1: a rating stays "3 1 to 5" there.
// The on-screen "3 out of 5" (R1-02) waits for Dinis's decision before it reaches the readable Drive file.
// The answered() guard sends a missing rating to formatValue ("no answer") rather than "undefined 1 to 5". reportText
// accepts only a complete response, where every rating is answered, so the report's text is unchanged (tested).
const answered = v => v !== undefined && v !== null && v !== '';
const reportValue = (q, v) => q.type === 'scale' && answered(v) ? `${v} ${q.unit}` : formatValue(q, v);

// Explicit selection only. Internal IDs, keys, the patient label and other answers stay out.
// link: the doctor view's link for the same selection (doctor-link.mjs), added as the report's last line.
export function reportText(questions, response, selected, link) {
  if (!response || !validateAnswers(questions, response.answers).ok) throw Error('No complete response.');
  const items = questions.filter(q => selected.has(q.id));
  if (!items.length || items.length !== selected.size) throw Error('Choose one or more answers.');
  return [PRODUCT + ' | Synthetic test report', 'Fictional answers for testing only.',
    '', ...items.map(q => q.text + '  ' + reportValue(q, response.answers[q.id])),
    ...(link ? ['', 'Open in Digital Me: ' + link] : [])].join('\n');
}

// History and Digital Me list visits by the visit's date, oldest first, not by the order they were saved: back-dated
// sample checks saved later still fall into place. Equal dates keep their save order. Returns a new array.
export function byVisitDate(rows) {
  const time = row => { const t = Date.parse(row?.savedAt); return Number.isFinite(t) ? t : Infinity; };
  return rows.map((row, i) => [time(row), i, row]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , row]) => row);
}
