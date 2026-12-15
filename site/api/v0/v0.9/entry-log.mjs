// The entry log (plan item B14, Dinis, 14 Dec 2026: "As soon as the user make a change, we should save it ... a log
// of every single entry that was done ... full auditability also in provenance"). Every answer or rating the person
// changes is one entry: what (an answer to a question, or a rating of a body area and symptom), the value, the value
// before, where it came from and when. The log only ever appends: an entry is never edited or deleted here, and a
// correction is a new entry (an undo is an entry with source 'undo' that puts the value before back).
//
// It is kept as a further encrypted spreadsheet beside the answers (B13's sheet mechanism): the sheet "entries", whose
// columns are response_id (the entry id), saved_at, label, then kind, target, symptom, value, previous, source and
// check_id, each an enc2 cell bound to that spreadsheet, the entry and the column. No new scope, no second consent.
//
// Measurements (plan item B7, v0.4): an entry of kind 'measure' is one dated reading of a measure from the fixed
// catalogue (measures.mjs: weight, resting heart rate, sleep, steps), for example imported from a CSV file the person
// chose (import-csv.mjs, source 'import'). Its observedAt is the date the reading was taken; savedAt stays the time it
// was recorded. Every entry has an observedAt: for answers and ratings it is their savedAt. The sheet keeps its columns
// (an existing "entries" spreadsheet reads and appends as before): a measure's value cell holds
// { value, observedAt }, and a row read back without one (every row written before v0.4) has observedAt = saved_at.
//
//   const log = createEntryLog({ questions, map, label });
//   log.attach(driveStore.sheet(ENTRY_SHEET, ENTRY_QUESTIONS));  // or memorySheet() in the rehearsal; none: in memory
//   log.record({ kind: 'pain', target: 'right_knee', value: 4, previous: 6, source: 'digital-me' });
//   log.onStatus(s => ...);   // s.state: 'idle' | 'local' | 'saving' | 'saved' | 'error'
//   await log.load();         // the entries already saved, then log.list() oldest first; latest(log.list())
//
// Saving: record() queues the entry and saves after a pause (debounceMs, 800 ms by default), so a burst of taps is
// one append of several rows. Never more than one append in flight. A failed append keeps its entries queued and is
// tried again only on retry() (the person's action) or the next record(), never on its own.
//
// The spreadsheet set up again in another tab or on another device (sheet_changed, review HC56-2): the append is
// refused and nothing is written. The log then follows the pointer once, by itself: the sheet's reopen(), a read of
// the spreadsheet it names now, then one append of every entry that is not there yet, by id: those still queued,
// those this log read or saved before (in memory), and those the sheet's former() reads from the spreadsheet used
// before. So nothing is lost and the earlier spreadsheet's rows are carried over, with their own ids and times. If
// that fails too, the error is shown and Retry does the same again. status.moved: how many entries were carried
// over; status.unreadable: how many earlier spreadsheets could not be read (their rows not in memory are not shown).
import { validateAnswers, normaliseText, textAnswerError } from './questionnaire.mjs';
import { bandFor, levelAllowed, rangeFor, foldPains } from './body-score.mjs';
import { MEASURES, measureById, measureValueOk } from './measures.mjs';

export const ENTRY_SHEET = 'entries';
export const ENTRY_KINDS = Object.freeze(['answer', 'pain', 'measure']);
// The most rows one append sends (the drive store's limit): a longer queue, such as an import, goes in several.
export const MAX_APPEND = 500;
// The most entries one recordMany() takes: a longer import goes in several calls (review HC61-2; import-view.mjs).
export const MAX_RECORD = 5000;
// undo: an entry that puts back the value before another entry (the log never deletes; Dinis, 14 Dec 2026).
export const ENTRY_SOURCES = Object.freeze(['digital-me', 'check', 'import', 'edit', 'undo']);
// The symptom column of a rating (B18, v0.9: one rating per area from 0 to 10). A new rating's symptom is the band of
// its value (body-score.mjs bandFor), never chosen: the column stays so a reader from before v0.9 still opens the row.
// Older rows hold the kind the person chose then; they are read as they are, and folded to one per area (latest).
export const SYMPTOMS = Object.freeze(['pain', 'stiff', 'weak']);
// The sheet's own columns, after response_id, saved_at and label. Each cell holds a JSON value; optional ones may be empty.
export const ENTRY_QUESTIONS = Object.freeze([
  { id: 'kind', type: 'entry' },
  { id: 'target', type: 'entry' },
  { id: 'symptom', type: 'entry', optional: true },
  { id: 'value', type: 'entry', optional: true },
  { id: 'previous', type: 'entry', optional: true },
  { id: 'source', type: 'entry' },
  { id: 'check_id', type: 'entry', optional: true },
].map(q => Object.freeze(q)));
export const ENTRY_COLUMNS = Object.freeze(['response_id', 'saved_at', 'label', ...ENTRY_QUESTIONS.map(q => q.id)]);
export const ENTRY_LABEL = 'Synthetic test entry';

export class EntryLogError extends Error {
  constructor(code, message) { super(message); this.name = 'EntryLogError'; this.code = code; }
}
const fail = (message) => { throw new EntryLogError('invalid_entry', message); };
const validId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(v);
const present = v => v !== undefined && v !== null && v !== '';
const level = v => Number.isInteger(v) && v >= 0 && v <= 10;
// An observed time: an ISO time from 1900 on. -> the time as toISOString(), or null.
function observedTime(v) {
  if (typeof v !== 'string' || v.length > 40 || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).getUTCFullYear() >= 1900 ? new Date(t).toISOString() : null;
}

// One entry, checked against the questions and the body map: a known question with a value it accepts, or a body
// area and a whole number from 0 to 10 inside the area's range (body-score.mjs rangeFor; v0.9, B18). A rating's
// symptom is set here to the band of its value (bandFor), or of the value before for a cleared rating; a symptom given
// is not used. An undo may put back an older value outside the area's range (a rating from before v0.9) only when a
// real earlier entry of the log for that area (earlier: the log's entries, given by record) had that value, or is the
// entry it undoes (its value the undo's previous and its previous the undo's value); otherwise it is held to the range
// as any rating is (review HC76-3). null is "no value" (a
// cleared rating, or no value before). A measure (v0.4): a measure of the catalogue (measures), a value in its range
// and on its step, and optionally observedAt, the ISO time the reading was taken (the log stamps savedAt when there is
// none); only a measure may have an observedAt other than its savedAt. Returns a plain copy with only the entry's own
// fields (observedAt only for a measure, null when not given).
export function validateEntry(entry, { questions = [], map = null, measures = MEASURES, earlier = [] } = {}) {
  if (!entry || typeof entry !== 'object') fail('An entry must be an object.');
  const { kind, target, source } = entry;
  const value = entry.value ?? null, previous = entry.previous ?? null, checkId = entry.checkId ?? null;
  if (!ENTRY_KINDS.includes(kind)) fail(`An entry's kind must be one of ${ENTRY_KINDS.join(', ')}.`);
  if (!ENTRY_SOURCES.includes(source)) fail(`An entry's source must be one of ${ENTRY_SOURCES.join(', ')}.`);
  if (checkId !== null && !validId(checkId)) fail('A check id is letters, digits, _ or -.');
  if (source === 'check' && checkId === null) fail('An entry from a check names the check.');
  if (kind !== 'measure' && present(entry.observedAt) && entry.observedAt !== entry.savedAt) fail('Only a measurement has a date of its own.');
  if (kind === 'measure') {
    const m = measureById(target, measures);
    if (!m) fail(`No measure has the id ${target}.`);
    if (present(entry.symptom)) fail('A measurement has no symptom.');
    if (source === 'check' || checkId !== null) fail('A measurement is not part of a check.');
    for (const v of [value, previous]) if (v !== null && !measureValueOk(m, v)) fail(`${m.label}: a value is a number from ${m.min} to ${m.max} ${m.unit}, in steps of ${m.step}.`);
    let observedAt = null;
    if (present(entry.observedAt)) {
      observedAt = observedTime(entry.observedAt);
      if (!observedAt) fail('A measurement\'s date must be a valid date from 1900 on.');
    }
    return { kind, target, symptom: null, value, previous, source, checkId, observedAt };
  }
  if (kind === 'answer') {
    const q = questions.find(x => x.id === target);
    if (!q) fail(`No question has the id ${target}.`);
    if (present(entry.symptom)) fail('An answer has no symptom.');
    const accepts = q.recorded ? v => recordedOk(q, v) : v => validateAnswers([q], { [q.id]: v }).ok;
    // A text answer (v0.8) is kept tidied (CRLF to LF, trimmed); a blank one is no value (null), as a cleared rating.
    const tidy = v => (q.type === 'text' && typeof v === 'string' ? (normaliseText(v) || null) : v);
    const [now, before] = [tidy(value), tidy(previous)];
    for (const v of [now, before]) if (v !== null && !accepts(v)) fail(`${q.id}: the value is not one this question accepts.`);
    return { kind, target, symptom: null, value: now, previous: before, source, checkId };
  }
  if (!map?.areas?.some(a => a.id === target)) fail(`No body area has the id ${target}.`);
  if (present(entry.symptom) && !SYMPTOMS.includes(entry.symptom)) fail(`A rating's symptom must be one of ${SYMPTOMS.join(', ')}.`);
  for (const v of [value, previous]) if (v !== null && !level(v)) fail('A rating is a whole number from 0 to 10.');
  if (value !== null && !levelAllowed(map, target, value) && !(source === 'undo' && undoes(earlier, target, value, previous))) {
    const r = rangeFor(map, target);
    fail(`${target}: a rating is a whole number from ${r.min} to ${r.max}.`);
  }
  const symptom = bandFor(value) ?? bandFor(previous) ?? 'pain';
  return { kind, target, symptom, value, previous, source, checkId };
}

// Whether an undo's value outside the area's range was the value of a real earlier rating of that area (HC76-3): an
// entry of the log (not an undo itself) whose value it is, or whose value before it is with the undo's previous as its
// value (the entry it undoes).
// It trusts a stored entry's previous, which validateEntry checks only to be 0 to 10 (review HC77-2): a person could put
// a value outside the area's range through their own log. Accepted: it is the person's own data and still within 0 to
// 10; the per-area range is a presentation rule.
function undoes(earlier, target, value, previous) {
  return Array.isArray(earlier) && earlier.some(e => e && e.kind === 'pain' && e.target === target && e.source !== 'undo' &&
    (e.value === value || (e.previous === value && e.value === previous)));
}

// A question marked recorded (question-overrides.mjs history, B10): one of the person's own questions, read back from
// the log. Its range or options may have changed since an answer was given, so a stored answer is checked by its kind
// only: a number for a number or a rating, one of the values an option may have for a choice.
// A text answer (v0.8): a string as a text question of the most characters allowed accepts (its maxLength may have
// changed since), never empty.
// type 'any': a question of the person's own whose definition is not known here (review HC62-2): a number, a choice or
// (v0.8) a text answer.
function recordedOk(q, v) {
  if (q.type === 'number' || q.type === 'scale') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9;
  if (q.type === 'choice') return typeof v === 'string' && v.length <= 40 && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(v);
  if (q.type === 'text') return typeof v === 'string' && normaliseText(v) !== '' && textAnswerError({ type: 'text' }, v) === null;
  if (q.type === 'any') return recordedOk({ type: 'number' }, v) || recordedOk({ type: 'choice' }, v) || recordedOk({ type: 'text' }, v);
  return false;
}
// The id of a question of the person's own (question-overrides.mjs ADDED_ID).
const OWN_ID = /^my-[a-z0-9]+(?:-[a-z0-9]+)*$/;

// A key per thing that has a value: an answer, a measure, or a body area (v0.9: one rating per area, whatever the
// symptom of an older row).
export const entryKey = e => e.kind === 'answer' ? 'answer:' + e.target : e.kind === 'measure' ? 'measure:' + e.target : 'pain:' + e.target;
const byTime = (a, b) => Date.parse(a.savedAt) - Date.parse(b.savedAt);
// When the value was so: its observedAt (a measurement's own date), or else when it was saved.
export const observedAt = e => e?.observedAt || e?.savedAt;
const byObserved = (a, b) => Date.parse(observedAt(a)) - Date.parse(observedAt(b)) || byTime(a, b);
// Older ratings of one area saved together by one check (before v0.9 a check's pain, stiffness and weakness, at the
// same moment): the highest level is the one kept, and on equal levels the last given, as body-score.mjs foldPains keeps
// (reviews HC76-1, HC76-2). Other entries at one moment (taps, an undo) keep the order given: the last is the value.
const sameCheck = (a, b) => a.kind === 'pain' && b.kind === 'pain' && a.source === 'check' && b.source === 'check' &&
  a.checkId === b.checkId && Date.parse(observedAt(a)) === Date.parse(observedAt(b)) && a.savedAt === b.savedAt;

// Fold entries into the latest value of each thing (newest wins: by observedAt, then saved_at; the order given breaks
// a tie), so a weight imported today for last March does not replace one taken yesterday. A null value (a
// cleared rating) removes it. A body area has one rating (v0.9, B18): its newest, whatever the symptom of an older
// row; among older ratings of one area saved by one check at the same moment, the highest level wins (the last given on
// equal levels). A rating's
// kind is the band of its level (bandFor): an older stiffness of 8 reads as 8, pain. "Newest" is by saved_at, which each device stamps from its own clock (review HC54-4): two
// devices with clocks apart can fold in the order their clocks say, not the order the changes were made. saved_at is
// bound into each encrypted cell of the row (crypto.mjs sealField, enc3), so it cannot be changed in the sheet without
// the row failing to open; rows saved before (enc2) are not bound to it. -> { answers: { <question id>: { value, at, source } },
//                                  pains: [{ area, kind, level, at, source }],
//                                  measures: [{ measure, value, at, savedAt, source }] }  (at: the observed time)
export function latest(entries = []) {
  const now = new Map();
  for (const e of entries.map((e, i) => [e, i]).sort(([a, i], [b, j]) => byObserved(a, b) || i - j).map(([e]) => e)) {
    const was = now.get(entryKey(e));
    if (was && sameCheck(was, e) && Number.isInteger(e.value) && was.value > e.value) continue;
    if (e.value === null || e.value === undefined) now.delete(entryKey(e));
    else now.set(entryKey(e), e);
  }
  const answers = {}, pains = [], measures = [];
  for (const e of now.values()) {
    if (e.kind === 'answer') answers[e.target] = { value: e.value, at: e.savedAt, source: e.source };
    else if (e.kind === 'measure') measures.push({ measure: e.target, value: e.value, at: observedAt(e), savedAt: e.savedAt, source: e.source });
    else pains.push({ area: e.target, kind: bandFor(e.value) ?? e.symptom, level: e.value, at: e.savedAt, source: e.source });
  }
  return { answers, pains, measures };
}

// A saved check as entries, for folding checks saved before the log, or never logged, with the log (not stored).
// pains: the check's entries for where it hurts, [{ area, kind, level }], folded to one per area (foldPains).
export function fromCheck(check, pains = []) {
  const base = { savedAt: check.savedAt, source: 'check', checkId: check.id, previous: null, derived: true };
  return [
    ...Object.entries(check.answers || {}).filter(([, v]) => present(v))
      .map(([target, value]) => ({ ...base, id: check.id + '-' + target, kind: 'answer', target, symptom: null, value })),
    ...foldPains(pains)
      .map(p => ({ ...base, id: check.id + '-' + p.area + '-' + p.kind, kind: 'pain', target: p.area, symptom: p.kind, value: p.level })),
  ];
}

// The timeline the charts draw (Dinis, 14 Dec 2026): saved checks and the change log together, one point per change,
// oldest first. An answer changed on Tuesday is a point on Tuesday, not only in the next check.
//
//   timeline(log.list(), checks, { pains: savedPains, since: sessionStart })
//   -> [{ id, kind: 'check' | 'entry', at, savedAt, checkId, source, answers, locked, pains, measures, entries, folded }]
//
// Measurements (v0.4): an entry point of a 'measure' entry carries measures [{ measure, value }] and is placed at its
// observedAt (at), not when it was saved (savedAt): a weight imported today for 3 January is a point on 3 January.
// Every other point has measures []. An imported value is never folded.
//
// A check point: the check's own answers (and its locked list) and its ratings (pains[check.id], or else its own
// 'check' entries), with every 'check' entry that names it in entries, so a check and its own entries are one point,
// never two. A 'check' entry whose check is not in checks (deleted, or not read yet) is left out: the check no longer
// counts (as in the visit's latest values). An entry point: one entry from Digital Me, an edit, an undo or an import,
// with only its own value: answers { [question]: value } or pains [{ area, kind, level }]. A cleared rating has level
// null (a point with no reading). source is the entry's source, or 'check'. A point has one rating per area (v0.9):
// a check's older separate ratings are folded (foldPains), and kind is the band of the level.
//
// The double point (Dinis, 14 Dec 2026: "A rating tapped and then saved in a check shows twice in Over time, once as
// the Entry and once as the Visit"). While the person fills in a check, each rating they tap and each answer they give
// is saved at once as an entry; the check saved a moment later carries the same values. Drawn as they are, each value
// would be two points a few minutes apart. The rule: for each value a check carries (an answer, or an area and its
// level), take the most recent entry for that same thing (made in Digital Me, an edit or an undo, not an import) that
// is before the check, or at most a minute after it (clocks). If its value is the check's value, and it was made in this
// session (at or after since) or within the same minute as the check (minuteMs either side), and no other check that
// carries this thing lies between them, the entry is folded into the check: one point, the check, and the entry is
// listed in that point's folded. An entry folds into one check at most. A value that differs, an entry from an earlier
// session (since) more than a minute away, or an imported value stays its own point. Only the charts fold: the change
// log (entry-view.mjs changeRows) lists every entry, always.
export const FOLD_SOURCES = Object.freeze(['digital-me', 'edit', 'undo']);
export function timeline(entries = [], checks = [], { pains = {}, since = null, minuteMs = 60000 } = {}) {
  const time = v => Date.parse(v);
  const session = since == null ? null : time(since instanceof Date ? since.toISOString() : since);
  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const order = (list, at) => list.map((x, i) => [x, i]).filter(([x]) => Number.isFinite(time(at(x))))
    .sort(([a, i], [b, j]) => time(at(a)) - time(at(b)) || i - j).map(([x]) => x);
  const logged = order(entries.filter(Boolean), observedAt);
  const points = order(checks.filter(c => c && validId(c.id)), c => c.savedAt).map(c => {
    const own = logged.filter(e => e.source === 'check' && e.checkId === c.id);
    const rated = Array.isArray(pains?.[c.id]) ? pains[c.id] :
      own.filter(e => e.kind === 'pain').map(e => ({ area: e.target, kind: e.symptom, level: e.value }));
    return { id: c.id, kind: 'check', at: c.savedAt, savedAt: c.savedAt, checkId: c.id, source: 'check',
      answers: c.answers || {}, locked: c.locked || [], pains: foldPains(rated), measures: [], entries: own, folded: [] };
  });
  // What each check carries, by entry key (entryKey): an answer given, or a rating.
  const carried = points.map(p => new Map([
    ...Object.entries(p.answers).filter(([id, v]) => present(v) && !p.locked.includes(id)).map(([id, v]) => ['answer:' + id, v]),
    ...p.pains.map(r => ['pain:' + r.area, r.level])]));
  const loose = logged.filter(e => e.source !== 'check');
  const folded = new Set();
  points.forEach((p, n) => {
    const at = time(p.at);
    for (const [key, value] of carried[n]) {
      // The previous check that carries this thing: an entry before it belongs to that check's time, not this one.
      const before = carried.slice(0, n).findLastIndex(m => m.has(key));
      const after = before < 0 ? -Infinity : time(points[before].at);
      const e = loose.findLast(x => x.kind !== 'measure' && entryKey(x) === key && time(x.savedAt) <= at + minuteMs);
      if (!e || folded.has(e) || !FOLD_SOURCES.includes(e.source) || !same(e.value, value)) continue;
      const t = time(e.savedAt);
      if (t <= after) continue;
      const inSession = session !== null && Number.isFinite(session) && t >= session;
      if (!inSession && Math.abs(at - t) >= minuteMs) continue;
      folded.add(e);
      p.folded.push(e);
    }
  });
  const single = loose.filter(e => !folded.has(e)).map(e => ({
    id: e.id, kind: 'entry', at: observedAt(e), savedAt: e.savedAt, checkId: null, source: e.source,
    answers: e.kind === 'answer' ? { [e.target]: e.value ?? null } : {}, locked: [],
    pains: e.kind === 'pain' ? [{ area: e.target, kind: bandFor(e.value) ?? e.symptom, level: e.value ?? null }] : [],
    measures: e.kind === 'measure' ? [{ measure: e.target, value: e.value ?? null }] : [], entries: [e], folded: [] }));
  // Oldest first; at the same moment, a check before an entry.
  const rank = p => (p.kind === 'check' ? 0 : 1);
  return [...points, ...single].map((p, i) => [p, i])
    .sort(([a, i], [b, j]) => time(a.at) - time(b.at) || rank(a) - rank(b) || i - j).map(([p]) => p);
}

// An entry as a row of the sheet (drive-store sheet().append), and back. A measure's value cell holds
// { value, observedAt } (v0.4), so the sheet keeps the columns it had; every other value cell holds the value.
// text (v0.8): the entry answers a text question, so its value and previous cells, an empty one too, are padded as a
// note is (store.mjs toRow longCells; crypto.mjs LONG_CELL), and their size does not show the note's length (review
// HC74-1). Every other entry's cells keep their size.
const packed = v => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 2 && 'value' in v && typeof v.observedAt === 'string';
export const TEXT_CELLS = Object.freeze(['value', 'previous']);
export function toItem(entry, { text = false } = {}) {
  const value = entry.kind === 'measure' ? { value: entry.value ?? null, observedAt: observedAt(entry) } : entry.value ?? null;
  return { id: entry.id, savedAt: entry.savedAt, label: entry.label, answers: {
    kind: entry.kind, target: entry.target, symptom: entry.symptom ?? null, value,
    previous: entry.previous ?? null, source: entry.source, check_id: entry.checkId ?? null }, ...(text ? { longCells: [...TEXT_CELLS] } : {}) };
}
// Whether an entry answers a text question (v0.8), for toItem: by the question's type when it is known (questions, then
// history); an answer to a question of the person's own whose definition is not known here, when a value is a string.
export function textEntry(entry, questions = []) {
  if (entry?.kind !== 'answer') return false;
  const q = questions.find(x => x?.id === entry.target);
  if (q) return q.type === 'text';
  return OWN_ID.test(String(entry.target)) && [entry.value, entry.previous].some(v => typeof v === 'string');
}
// A row read back as an entry (fromItem), checked again (review HC54-5): an id, a time, and an entry validateEntry
// accepts against the questions and the body map as far as they are known (an empty questions list, or no map yet,
// leaves those targets unchecked). Throws EntryLogError (invalid_entry) otherwise.
// A measure (v0.4) is always checked in full against the catalogue, with its observedAt; any other entry's observedAt
// must be its savedAt.
export function checkStoredEntry(e, { questions = [], map = null, measures = MEASURES } = {}) {
  if (!validId(e?.id) || typeof e.savedAt !== 'string' || !Number.isFinite(Date.parse(e.savedAt))) fail('An entry needs an id and a saved time.');
  if (!ENTRY_KINDS.includes(e.kind)) fail(`An entry's kind must be one of ${ENTRY_KINDS.join(', ')}.`);
  if (e.kind === 'measure') {
    if (!present(e.observedAt)) fail('A measurement needs its date.');
    const checked = validateEntry(e, { measures });
    if (checked.observedAt !== e.observedAt) fail('A measurement\'s date must be a valid date from 1900 on.');
    return e;
  }
  if (present(e.observedAt) && e.observedAt !== e.savedAt) fail('Only a measurement has a date of its own.');
  // An answer to a question of the person's own that the questions given do not hold (their questions file could not
  // be read just now, or an older version wrote over it): read leniently, by its kind only, so it is still shown, as
  // "your own question" with its value as given, never dropped (review HC62-2). Read again once the questions load.
  if (e.kind === 'answer' && questions.length && typeof e.target === 'string' && e.target.length <= 48 && OWN_ID.test(e.target) && !questions.some(q => q.id === e.target)) {
    return validateEntry(e, { questions: [{ id: e.target, type: 'any', recorded: true }] });
  }
  if (e.kind === 'answer' && questions.length) return validateEntry(e, { questions, map });
  // A rating read back (v0.9): a known area, as when it was made; its symptom and levels are checked below as they
  // were saved, not against the area's range now, so an older pain, stiffness or weakness rating still reads.
  if (e.kind === 'pain' && map && !map.areas?.some(a => a.id === e.target)) fail(`No body area has the id ${e.target}.`);
  if (!ENTRY_SOURCES.includes(e.source)) fail(`An entry's source must be one of ${ENTRY_SOURCES.join(', ')}.`);
  if (e.checkId !== null && !validId(e.checkId)) fail('A check id is letters, digits, _ or -.');
  if (typeof e.target !== 'string' || !e.target) fail('An entry needs a target.');
  if (e.kind === 'pain' && (!SYMPTOMS.includes(e.symptom) || [e.value, e.previous].some(v => v !== null && !level(v)))) fail('A rating is a whole number from 0 to 10.');
  return e;
}
// observedAt: a measure's own date from its value cell; for every other row (and every row written before v0.4) the
// row's saved_at. A measure row whose value cell is not { value, observedAt } keeps no date, and checkStoredEntry
// leaves it out.
export function fromItem(item) {
  const a = item.answers || {};
  const measure = a.kind === 'measure', inner = measure && packed(a.value);
  return Object.freeze({ id: item.id, savedAt: item.savedAt, label: item.label ?? '', kind: a.kind, target: a.target,
    symptom: a.symptom ?? null, value: (inner ? a.value.value : measure ? undefined : a.value) ?? null, previous: a.previous ?? null,
    source: a.source, checkId: a.check_id ?? null, observedAt: inner ? a.value.observedAt : measure ? null : item.savedAt });
}

// The rehearsal's sheet: the same append and list, in this page's memory only (gone on reload), after a short pause
// so the page shows its saving state as it would with Drive.
export function memorySheet({ delayMs = 150, timers = globalThis } = {}) {
  const rows = [];
  const wait = () => new Promise(resolve => timers.setTimeout(resolve, delayMs));
  return Object.freeze({
    name: ENTRY_SHEET, memory: true,
    append: async items => { await wait(); rows.push(...items.map(i => JSON.parse(JSON.stringify(i)))); return { created: items.length }; },
    list: async () => rows.map(i => JSON.parse(JSON.stringify(i))),
  });
}

// questions: the questionnaire, or a function that returns it (B10: the person's effective questions, which may change);
// a new entry is checked against it. history: what an entry read back is checked against (default: questions), for
// example question-overrides.mjs applyOverrides().history, so an answer to a question since hidden or changed still reads.
// map: the body map, or a function that returns it (it may load later).
// label: the clear label on each row (short, no health content; it must meet the drive store's label rule).
// now(): the clock; timers: { setTimeout, clearTimeout }; id(): a new entry id.
// The entry behind each row left out of a load as not valid (parse), for reparse().
const held = new WeakMap();
export function createEntryLog({ sheet = null, questions = [], history = null, map = null, now = () => new Date(), debounceMs = 800,
  label = ENTRY_LABEL, timers = globalThis, id = () => globalThis.crypto.randomUUID() } = {}) {
  if (typeof label !== 'string' || !label.trim() || label.length > 120) throw new EntryLogError('configuration', 'An entry label is 1 to 120 characters.');
  let sink = null, stored = [], queue = [], inflight = null, timer = null, again = false, busyTries = 0;
  // unsure: an append failed after it may have reached the sheet (a lost reply). The next append, to this sheet or to
  // one attached after a sign-out and a new sign-in, first reads what is there and sends only the entries missing
  // (review HC54-1). skipped: rows read back that are not valid entries, left out of list() (review HC54-5).
  let unsure = false, skipped = [];
  let status = { state: 'idle', at: null, pending: 0, error: null, memory: false, skipped: 0, moved: 0, unreadable: 0 };
  const listeners = new Set();
  const mapNow = () => (typeof map === 'function' ? map() : map);
  const questionsNow = () => (typeof questions === 'function' ? questions() : questions) || [];
  const historyNow = () => (history === null ? questionsNow() : (typeof history === 'function' ? history() : history) || []);
  // An entry as a row, an answer to a text question with its cells padded as a note's (toItem, textEntry).
  const asItem = e => toItem(e, { text: textEntry(e, [...questionsNow(), ...historyNow()]) });
  function emit(next) {
    status = Object.freeze({ ...status, ...next, pending: queue.length, memory: Boolean(sink?.memory) });
    for (const fn of listeners) { try { fn(status); } catch { /* a listener's fault is its own */ } }
  }
  function cancel() { if (timer !== null) { timers.clearTimeout(timer); timer = null; } }
  function schedule(delay = debounceMs) {
    cancel();
    if (!sink) return emit({ state: queue.length ? 'local' : 'idle', error: null });
    timer = timers.setTimeout(() => { timer = null; flush(); }, delay);
  }
  // Rows read back as entries: one per id (the same id with other content fails), each checked again; a row that
  // opens but is not a valid entry is left out and listed in bad.
  function parse(items) {
    const byId = new Map(), m = mapNow();
    // Rows the store left out as not sealed (review HC58-1): written before enc3 cells, or edited in Drive.
    const bad = (items.skipped || []).map((id) => Object.freeze({ id, message: 'Not sealed as this version writes entries (an older or edited row); left out.' }));
    for (const item of items) {
      const e = fromItem(item);
      const seen = byId.get(e.id);
      if (seen) {
        if (JSON.stringify(seen) !== JSON.stringify(e)) throw new EntryLogError('invalid_record', 'Two saved entries share an id with different content.');
        continue;
      }
      try { checkStoredEntry(e, { questions: historyNow(), map: m }); }
      catch (err) {
        if (!(err instanceof EntryLogError)) throw err;
        const left = Object.freeze({ id: e.id, message: err.message });
        held.set(left, e); // read again by reparse(), once the questions or the map it names are known
        bad.push(left);
        continue;
      }
      byId.set(e.id, e);
    }
    return { rows: [...byId.values()], bad };
  }
  // The usual append: only what is not there yet, when the last one may have reached the sheet.
  async function sendTo(target, batch) {
    let send = batch;
    if (unsure) {
      const have = new Set((await target.list()).map(item => item?.id));
      send = batch.filter(e => !have.has(e.id));
    }
    unsure = true;
    if (send.length) await target.append(send.map(asItem));
    unsure = false;
    return null;
  }
  // After sheet_changed (review HC56-2): follow the pointer and read the spreadsheet it names now. carry: the entries
  // it lacks (by id) from the spreadsheet used before (former()) and from what this log read or saved (in memory).
  async function follow(target) {
    await target.reopen();
    const there = parse(await target.list());
    const have = new Set([...there.rows.map(e => e.id), ...there.bad.map(e => e.id)]);
    let earlier = [], unreadable = 0;
    if (typeof target.former === 'function') {
      const f = await target.former();
      earlier = parse(f.items || []).rows;
      unreadable = f.unreadable || 0;
    }
    const carry = new Map();
    for (const e of [...earlier, ...stored]) if (!have.has(e.id) && !carry.has(e.id)) carry.set(e.id, e);
    return { there, have, carry: [...carry.values()], unreadable };
  }
  // The same in appends: the carried entries and the batch not there yet, MAX_APPEND rows an append.
  // If an append fails part way (review HC61-4), what was sent counts as saved there, and every carried entry not sent
  // yet is queued (first), so the next flush, or Retry, sends it to the new spreadsheet; the batch's own unsent
  // entries stay queued as they were. The error is thrown on, as before.
  async function moveTo(target, batch) {
    const { there, have, carry, unreadable } = await follow(target);
    const ids = new Set(carry.map(e => e.id));
    const send = [...carry, ...batch.filter(e => !have.has(e.id) && !ids.has(e.id))];
    unsure = true;
    let i = 0;
    try {
      for (; i < send.length; i += MAX_APPEND) await target.append(send.slice(i, i + MAX_APPEND).map(asItem));
    } catch (err) {
      if (target === sink) {
        const sent = send.slice(0, i), sentIds = new Set(sent.map(e => e.id));
        const queued = new Set(queue.map(e => e.id));
        const left = send.slice(i).filter(e => ids.has(e.id) && !queued.has(e.id));
        stored = [...there.rows, ...sent];
        skipped = there.bad;
        queue = [...left, ...queue.filter(e => !sentIds.has(e.id))];
        emit({ skipped: there.bad.length, moved: status.moved + carry.length, unreadable });
      }
      throw err;
    }
    unsure = false;
    return { rows: [...there.rows, ...carry], bad: there.bad, moved: carry.length, unreadable };
  }
  function flush() {
    if (inflight) { again = true; return inflight; }
    if (!sink || !queue.length) return Promise.resolve(status);
    // At most MAX_APPEND rows an append; the rest go straight after, one append at a time.
    const batch = queue.slice(0, MAX_APPEND), target = sink;
    emit({ state: 'saving', error: null });
    let more = false; // a full batch went and more is queued: the next append follows at once
    inflight = (async () => {
      let retryBusy = false;
      const wasUnsure = unsure;
      try {
        let moved = null;
        try { await sendTo(target, batch); }
        catch (err) {
          if (err?.code !== 'sheet_changed' || typeof target.reopen !== 'function') throw err;
          moved = await moveTo(target, batch);
        }
        busyTries = 0;
        if (target === sink) {
          if (moved) {
            stored = moved.rows;
            skipped = moved.bad;
          }
          const kept = new Set(stored.map(e => e.id));
          stored.push(...batch.filter(e => !kept.has(e.id)));
          queue = queue.filter(e => !batch.includes(e));
          more = queue.length > 0 && batch.length === MAX_APPEND;
          emit({ state: queue.length ? 'saving' : 'saved', at: now().toISOString(), error: null,
            ...(moved ? { skipped: moved.bad.length, moved: status.moved + moved.moved, unreadable: moved.unreadable } : {}) });
        }
      } catch (err) {
        // Another Google operation was running (the drive store does one at a time): try again after the pause, a few times.
        // A busy drive store sent nothing: no more doubt than before.
        if (err?.code === 'busy') unsure = wasUnsure;
        if (err?.code === 'busy' && busyTries < 10) { busyTries++; retryBusy = true; }
        else if (target === sink) emit({ state: 'error', error: { code: err?.code || 'request', message: err?.message || 'The change could not be saved.' } });
      } finally {
        inflight = null;
        if (retryBusy || (again && queue.length && status.state !== 'error')) schedule(more ? 0 : debounceMs);
        else if (more && queue.length && status.state !== 'error') schedule(0);
        more = false;
        again = false;
      }
      return status;
    })();
    return inflight;
  }
  return {
    // Validate, stamp (id, saved_at, label) and queue one entry; it is saved after the pause. -> the entry as stored.
    record(entry) {
      const checked = validateEntry(entry, { questions: questionsNow(), map: mapNow(), earlier: [...stored, ...queue] });
      const savedAt = now().toISOString();
      const e = Object.freeze({ id: id(), savedAt, label, ...checked, observedAt: checked.observedAt ?? savedAt });
      queue.push(e);
      if (sink) { emit({ state: 'saving', error: null }); schedule(); }
      else emit({ state: 'local', error: null });
      return e;
    },
    // Several entries at once, such as an import (v0.4): every one is checked first, and if any is refused none is
    // kept (EntryLogError names the first, with its place in the list as error.index). Each is stamped as record()
    // stamps one, with the same savedAt, and queued; they are saved after the pause, MAX_APPEND rows an append.
    // At most MAX_RECORD (5000) at a time: a longer import goes in several calls (import-view.mjs importEntries).
    // -> the entries as stored.
    recordMany(list) {
      if (!Array.isArray(list) || list.length > MAX_RECORD) throw new EntryLogError('invalid_entry', 'Record 0 to ' + MAX_RECORD + ' entries at a time.');
      const m = mapNow(), qs = questionsNow();
      const checked = list.map((entry, index) => {
        try { return validateEntry(entry, { questions: qs, map: m, earlier: [...stored, ...queue] }); }
        catch (err) { if (err instanceof EntryLogError) err.index = index; throw err; }
      });
      if (!checked.length) return [];
      const savedAt = now().toISOString();
      const made = checked.map(c => Object.freeze({ id: id(), savedAt, label, ...c, observedAt: c.observedAt ?? savedAt }));
      queue.push(...made);
      if (sink) { emit({ state: 'saving', error: null }); schedule(); }
      else emit({ state: 'local', error: null });
      return made;
    },
    // Save now: the person's retry, or a page that must not wait for the pause.
    retry() { cancel(); return flush(); },
    flush() { cancel(); return flush(); },
    // Resolves when no append is in flight.
    async settle() { while (inflight) await inflight; return status; },
    get flushing() { return Boolean(inflight); },
    // Where entries go: a sheet handle with append(items) and list(), and optionally reopen() and former() (the drive
    // store's sheet handle has them) to follow a spreadsheet set up again elsewhere. Entries already queued go on the
    // next pause.
    attach(next) {
      if (!next || typeof next.append !== 'function' || typeof next.list !== 'function') throw new EntryLogError('configuration', 'The entry sheet needs append and list.');
      sink = next;
      if (queue.length) { emit({ state: 'saving', error: null }); schedule(0); }
      else emit({ state: status.state === 'saved' ? 'saved' : 'idle', error: null });
    },
    // No sheet any more (signed out, Drive closed): what is queued stays in memory.
    detach() { cancel(); sink = null; stored = []; emit({ state: queue.length ? 'local' : 'idle', error: null }); },
    get attached() { return Boolean(sink); },
    // Read the entries already saved. An entry still queued that is already there (a reply that was lost) is dropped
    // from the queue.
    // A row saved twice (the same id and content) is kept once; the same id with other content fails the load, as
    // does a row that will not open (the drive store's checks). A row that opens but is not a valid entry is left out
    // and listed in skipped ({ id, message }), so one bad row does not hide the rest.
    async load() {
      if (!sink) return this.list();
      const target = sink;
      let items;
      try { items = await target.list(); }
      catch (err) {
        if (err?.code !== 'sheet_changed' || typeof target.reopen !== 'function') throw err;
        // Set up again elsewhere (review HC56-2): follow it; what it lacks is queued, to be saved there.
        while (inflight) await inflight;
        if (target !== sink) return this.list();
        const { there, carry, unreadable } = await follow(target);
        if (target !== sink) return this.list();
        const queued = new Set(queue.map(e => e.id));
        const add = carry.filter(e => !queued.has(e.id));
        stored = there.rows;
        skipped = there.bad;
        queue = [...add, ...queue];
        emit({ skipped: there.bad.length, moved: status.moved + add.length, unreadable });
        if (add.length) schedule(0);
        return this.list();
      }
      if (target !== sink) return this.list();
      const { rows, bad } = parse(items);
      skipped = bad;
      stored = rows;
      const have = new Set([...rows.map(e => e.id), ...bad.map(e => e.id)]);
      if (!inflight) queue = queue.filter(e => !have.has(e.id));
      emit({ skipped: bad.length });
      return this.list();
    },
    // Check the rows the last load() left out again, against the questions and the map as they are now (the person's
    // own questions loaded since, review HC62-2): each that is now valid is listed; the rest stay in skipped.
    reparse() {
      if (!skipped.length) return this.list();
      const m = mapNow(), have = new Set(stored.map(e => e.id)), still = [];
      for (const left of skipped) {
        const e = held.get(left);
        if (!e) { still.push(left); continue; }
        try { checkStoredEntry(e, { questions: historyNow(), map: m }); }
        catch (err) { if (!(err instanceof EntryLogError)) throw err; still.push(left); continue; }
        if (!have.has(e.id)) { stored.push(e); have.add(e.id); }
      }
      if (still.length !== skipped.length) { skipped = still; emit({ skipped: still.length }); }
      return this.list();
    },
    // Every entry, saved and still queued, oldest first.
    list() { return [...stored, ...queue].map((e, i) => [e, i]).sort(([a, i], [b, j]) => byTime(a, b) || i - j).map(([e]) => e); },
    get pending() { return queue.length; },
    // Rows the last load() left out: they opened but are not valid entries. [{ id, message }]
    get skipped() { return skipped; },
    get status() { return status; },
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Forget everything in memory (End session). Saved entries are untouched.
    reset() { cancel(); sink = null; stored = []; queue = []; skipped = []; again = false; busyTries = 0; unsure = false; emit({ state: 'idle', at: null, error: null, skipped: 0, moved: 0, unreadable: 0 }); },
  };
}
