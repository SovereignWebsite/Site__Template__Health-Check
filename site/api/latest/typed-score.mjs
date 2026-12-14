// Typed results (v0.8): a score the person types in from an old paper test, instead of answering a sheet's questions.
// Decided by cl-1.decisions on 14 Dec 2026, for the My Knee Score site; a general feature of the drive store's further
// sheets (B13): sheet(name, questions, { typedScore }).
//
// The site declares the score once: typedScore = { label, min, max, step, earliest } (earliest: the first date a paper
// test may carry, YYYY-MM-DD). A typed row is { id, label, savedAt, typed: true, score, source, date, note }: savedAt
// is the paper test's date at local noon, the score is on the declared scale, source is always TYPED_SOURCE, and the
// note is optional free text (questionnaire.mjs type 'text', up to TEXT_MAX characters). It has no answers. A row has
// either its answers or a typed score, never both. Bands are the site's to derive from the score; none is stored.
//
// How it is stored (store.mjs toRow): no new column. The typed score, its source, date and note are sealed together as
// { typed: { score, source, date, note } } in the enc3 cell of the sheet's first question (the carrier), and every other
// answer cell holds a sealed empty answer, as an empty optional answer does. The carrier must be a question whose
// answer can never be a JSON object (number, scale, boolean or choice), so the two cannot be confused, and it may not
// be optional (review HC75-1): v0.7 (frozen) checks such an answer's type and refuses a row whose carrier holds an
// object, so it can never take a typed row for an answered one. A text question cannot carry it: v0.7 checks no text,
// and would read the record as the first question's answer. In a sheet
// that declares a typed score, the carrier cell of every row, answered or typed, is padded to crypto.mjs TYPED_CELL
// bytes, so its size does not say which it is.
import { normaliseText, textAnswerError, validateAnswers, TEXT_MAX } from './questionnaire.mjs';

export const TYPED_SOURCE = 'typed from paper';
// The types whose answer is never an object (questionnaire.mjs validateAnswers, in v0.7 as in v0.8), so a typed record
// cannot pass for one. Not text (review HC75-1): v0.7's validateAnswers has no text branch and accepts any value there.
export const CARRIER_TYPES = Object.freeze(['number', 'scale', 'boolean', 'choice']);
// Scores and the scale's ends stay within plus or minus a million, and a step from 0.000001 (six decimal places), so
// a typed record always fits in TYPED_CELL bytes.
export const TYPED_LIMIT = 1e6;
const DECIMALS = 6;
const KEYS = ['label', 'min', 'max', 'step', 'earliest'];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export class TypedScoreError extends Error {
  constructor(message, code = 'configuration') { super(message); this.name = 'TypedScoreError'; this.code = code; }
}
const plain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
// How many decimal places a number needs (1e-7 needs 7), up to 20.
const decimals = (n) => { for (let d = 0; d < 20; d++) if (Number(n.toFixed(d)) === n) return d; return 20; };

// A calendar date written YYYY-MM-DD that exists (no 31 April, no 29 February outside a leap year), from year 1000.
export function isRealDate(s) {
  const m = typeof s === 'string' ? DATE.exec(s) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1000 || mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(Date.UTC(2000, 0, 1));
  t.setUTCFullYear(y, mo - 1, d);
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
const pad2 = (n) => String(n).padStart(2, '0');
// Today's date where the person is (the browser's time zone), YYYY-MM-DD.
export const localToday = (now = new Date()) => `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
// The paper test's date at local noon, as an ISO time (the row's saved_at). Noon, so that the date reads the same in
// every time zone within twelve hours of this one.
export function noonOf(date) {
  if (!isRealDate(date)) throw new TypedScoreError('Please give the date as a real date, YYYY-MM-DD.', 'invalid_response');
  const [y, mo, d] = date.split('-').map(Number);
  const t = new Date(2000, 0, 1, 12, 0, 0, 0);
  t.setFullYear(y, mo - 1, d);
  t.setHours(12, 0, 0, 0);
  return t.toISOString();
}

// The site's declaration, checked and copied: label (1 to 120 characters, no control characters), min < max, step > 0
// (finite numbers within TYPED_LIMIT, at most six decimal places; when step is 1, min and max are whole numbers, so
// every score is), earliest a real date. questions: the sheet's, whose first is the carrier. Throws TypedScoreError
// (configuration).
export function checkTypedScore(decl, questions) {
  const bad = (why) => { throw new TypedScoreError(`typedScore ${why}`); };
  if (!plain(decl)) bad('must be an object { label, min, max, step, earliest }');
  const extra = Object.keys(decl).filter((k) => !KEYS.includes(k));
  if (extra.length) bad(`has keys it does not know: ${extra.join(', ')}`);
  const { label, min, max, step, earliest } = decl;
  if (typeof label !== 'string' || !label.trim() || label.length > 120 || CONTROL.test(label)) bad('label must be 1 to 120 characters of text');
  for (const [k, v] of [['min', min], ['max', max], ['step', step]]) {
    if (!finite(v) || Math.abs(v) > TYPED_LIMIT || decimals(v) > DECIMALS) bad(`${k} must be a finite number within ${TYPED_LIMIT} and at most ${DECIMALS} decimal places`);
  }
  if (!(min < max)) bad('min must be less than max');
  if (!(step > 0)) bad('step must be more than 0');
  if (step === 1 && (!Number.isInteger(min) || !Number.isInteger(max))) bad('min and max must be whole numbers when step is 1');
  if (!isRealDate(earliest)) bad('earliest must be a real date, YYYY-MM-DD');
  const carrier = Array.isArray(questions) ? questions[0] : null;
  if (!carrier || !CARRIER_TYPES.includes(carrier.type)) bad(`needs the sheet's first question to be of type ${CARRIER_TYPES.join(', ')} (it carries the typed score; a text question cannot)`);
  if (carrier.optional) bad(`needs the sheet's first question (${carrier.id}) not to be optional: it carries the typed score, and an older page must never read a typed row as an answered one`);
  return Object.freeze({ label, min, max, step, earliest });
}

// The score on the declared scale, or why not. Whole multiples of step from min, compared once both are scaled to whole
// numbers, then rounded to the scale's decimal places (so 0.1 + 0.2 is kept as 0.3).
export function typedScoreError(decl, score) {
  if (!finite(score)) return 'Please enter the score as a number.';
  if (score < decl.min || score > decl.max) return `Please enter a score from ${decl.min} to ${decl.max}.`;
  const k = (score - decl.min) / decl.step;
  if (Math.abs(k - Math.round(k)) > 1e-9) return decl.step === 1 ? 'Please enter a whole number.' : `Please enter a multiple of ${decl.step}.`;
  return null;
}
export function canonicalScore(decl, score) {
  const places = Math.max(decimals(decl.min), decimals(decl.step));
  return Number((decl.min + Math.round((score - decl.min) / decl.step) * decl.step).toFixed(places));
}
// The paper test's date, or why not: a real date from the declaration's earliest to today, where the person is.
export function typedDateError(decl, date, now = new Date()) {
  if (!isRealDate(date)) return 'Please give the date of the paper test as a real date, YYYY-MM-DD.';
  if (date < decl.earliest) return `Please give a date from ${decl.earliest}.`;
  if (date > localToday(now)) return 'Please give a date no later than today.';
  return null;
}
// The note, tidied (CRLF to LF, trimmed; empty is none), or why not.
export function typedNote(note) {
  if (note === undefined || note === null) return { note: null };
  const why = textAnswerError({ type: 'text', maxLength: TEXT_MAX }, note);
  if (why) return { error: why };
  const t = normaliseText(note);
  return { note: t === '' ? null : t };
}

// A typed record as stored in the carrier cell: { typed: { score, source, date, note } }, exactly these keys.
export function typedRecordOk(decl, value) {
  if (!plain(value) || Object.keys(value).length !== 1 || !plain(value.typed)) return false;
  const r = value.typed;
  if (JSON.stringify(Object.keys(r).sort()) !== JSON.stringify(['date', 'note', 'score', 'source'])) return false;
  if (r.source !== TYPED_SOURCE || typedScoreError(decl, r.score) || !isRealDate(r.date) || r.date < decl.earliest) return false;
  if (r.note !== null && (typeof r.note !== 'string' || typedNote(r.note).note !== r.note)) return false;
  return true;
}
// A row's answers hold a typed score: the carrier holds a typed record, every other answer is empty, and the row's
// saved_at is the record's date at noon in some time zone (within 14 hours of noon UTC on that date).
export function typedAnswersOk(questions, decl, answers, savedAt) {
  if (!decl || !Array.isArray(questions) || !questions.length || !plain(answers)) return false;
  const [carrier, ...rest] = questions;
  const value = answers[carrier.id];
  if (!typedRecordOk(decl, value)) return false;
  if (rest.some((q) => answers[q.id] !== null && answers[q.id] !== undefined && answers[q.id] !== '')) return false;
  const [y, mo, d] = value.typed.date.split('-').map(Number);
  const noon = new Date(Date.UTC(2000, 0, 1, 12));
  noon.setUTCFullYear(y, mo - 1, d);
  const t = Date.parse(savedAt);
  return Number.isFinite(t) && Math.abs(t - noon.getTime()) <= 14 * 3600 * 1000;
}
// A carrier answer that is an object is never an answer (CARRIER_TYPES): it is a typed record, good or bad.
export const holdsTyped = (questions, answers) => plain(answers?.[questions?.[0]?.id]);
// A stored row's carrier cell that this version cannot read, in a sheet that declares a typed score (reviews HC75-2 and
// HC75-4): a record that does not check against the declaration as it is now (a score outside a narrowed scale, a date
// before a later earliest, a record of another shape), or a value that is not a valid answer to the carrier question.
// Such a row is left out on its own (skipped, unreadable), never the whole sheet. A cell that will not open (crypto) is
// still a changed record.
export function carrierUnreadable(questions, decl, answers) {
  if (!decl || !Array.isArray(questions) || !questions.length || !plain(answers)) return false;
  const q = questions[0];
  const v = answers[q.id];
  if (plain(v)) return !typedRecordOk(decl, v);
  return !validateAnswers([q], { [q.id]: v }).ok;
}

// The stored row of a typed save: every answer empty, the carrier holding the record.
export function typedRow(questions, { id, label, savedAt, score, date, note }) {
  const answers = Object.fromEntries(questions.map((q) => [q.id, null]));
  answers[questions[0].id] = { typed: { score, source: TYPED_SOURCE, date, note } };
  return { id, savedAt, label, answers };
}
// What list() gives for a stored typed row: answers all empty, marked typed.
export function typedItem(questions, item) {
  const r = item.answers[questions[0].id].typed;
  return { id: item.id, savedAt: item.savedAt, label: item.label, answers: Object.fromEntries(questions.map((q) => [q.id, null])),
    typed: true, score: r.score, source: r.source, date: r.date, note: r.note };
}
// For a given (not stored) row: answered rows go through validateAnswers as before; anything marked typed is refused
// there, so a typed row is only ever made by saveTyped.
export const markedTyped = (item) => Boolean(item) && typeof item === 'object' && (Object.hasOwn(item, 'typed') || Object.hasOwn(item, 'score'));
