// Your own questions (plan item B10, decided by the owner, R8-01 and R1-05: "customisable questions"). The person
// hides, adds or changes questions (wording, range, body areas). The change is kept as one small override document in
// their Drive app data, as the Digital Me admin keeps its mapping overrides; the template's questions stay the
// default, and an empty override (or none) is the template exactly.
//
//   { version: 1,
//     hidden:  ['caffeine_drinks', 'my-knee-stairs'],            // template or added ids, not asked any more
//     changed: { sleep_hours: { text?, min?, max?, step?, unit?, areas?: [{ area, weight, better }] } },
//     added:   [{ id: 'my-knee-stairs', text, type: 'number' | 'choice' | 'scale' | 'text', ...range or options, areas? }] }
//   v0.8: type 'text', a free-text answer (questionnaire.mjs): { maxLength? 1 to 500 (default 500), placeholder?, hint? },
//   no body areas (a note gives no level to score). Its answers are entries as any other (encrypted, never in clear). A
//   version before v0.8 cannot read a file that holds one: it shows the template's questions and writes nothing over the
//   file (see notes/release.md).
//
// The rules, and why:
// - The main answers sheet's columns are fixed (FIXED_COLUMNS and the template's ids, checked on every read), so a
//   check keeps exactly the template's questions. An added question is never a column: each answer to it is an entry
//   in the change log (entry-log.mjs, kind 'answer', target = its id).
// - A template question's range can only be narrowed (min and max inside the template's, a step that is a whole
//   multiple of the template's, on its grid): every answer it then accepts still fits the check's column. For a wider
//   range, add a question of your own.
// - Nothing is deleted. A hidden question is only not asked: its answers, in checks and in the log, stay and are still
//   read and shown. An added question cannot be removed, only hidden, so the entries that name it stay readable.
// - Added ids start with "my-" (lower-case letters, digits and single hyphens) and never equal a template id.
//   At most MAX_ADDED added questions, texts at most MAX_TEXT characters
//   (no control, bidirectional or zero-width characters), the document at most MAX_BYTES as UTF-8 JSON.
//
//   applyOverrides(questions, map, overrides)
//     -> { questions, all, history, map, hidden }
//        questions: the questions to ask, in order: the template's not hidden (with their changes), then the added
//                   ones not hidden (section ADDED_SECTION, added: true)
//        all:       the same with the hidden ones too (hidden: true), for names and history
//        history:   what a stored entry is checked against (createEntryLog({ history })): the template's own questions
//                   (a narrowed range accepts less, never more), and each added question as "recorded" (any value
//                   of its kind), so an answer given before a range was changed still reads
//        map:       the body map with the changed and added links (map.questions[id])
//
//   createQuestionOverrides({ questions, map }) -> a controller: attach(backend) (the drive store's app data file, or
//   memoryOverrides() in the rehearsal), load(), hide(id), show(id), change(id, fields), restore(id), add(question),
//   update(id, question); each change is checked, applied at once and saved after a short pause, with a status
//   (onStatus) in the entry log's words: 'idle' | 'local' | 'saving' | 'saved' | 'error'. Each save reads the file
//   again and applies only this page's changes on top, so a change saved from another tab or device is kept (review
//   HC62-1; see createQuestionOverrides).

import { TEXT_MAX } from './questionnaire.mjs';

export const OVERRIDE_VERSION = 1;
export const MAX_ADDED = 40;
export const MAX_TEXT = 200;
export const MAX_UNIT = 30;
export const MAX_AREAS = 12;
export const MAX_OPTIONS = 8;
export const MAX_BYTES = 64 * 1024;
export const ADDED_SECTION = 'Your own questions';
export const ADDED_TYPES = Object.freeze(['number', 'choice', 'scale', 'text']);
export const MAX_HINT = 120;
export const ADDED_ID = /^my-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const OPTION_VALUE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const LIMIT = 1e6;           // the largest number an added question's range may reach, either side of 0
const MIN_STEP = 0.001;
const MAX_POINTS = 100000;   // the most values one number range may hold ((max - min) / step)
const BETTER = ['high', 'low'];

export class QuestionOverrideError extends Error {
  constructor(code, message) { super(message); this.name = 'QuestionOverrideError'; this.code = code; }
}
const fail = (message) => { throw new QuestionOverrideError('invalid_overrides', message); };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = x => JSON.parse(JSON.stringify(x));
const num = v => typeof v === 'number' && Number.isFinite(v);
// The UTF-8 size of a document as JSON: what Drive stores (review HC62-4).
export const jsonBytes = doc => new TextEncoder().encode(JSON.stringify(doc)).length;
// Exact grid arithmetic (review HC62-4: no tolerance). A number's decimal places, from its shortest written form; the
// person's numbers have at most MAX_DECIMALS. Every value of one check is scaled by the same power of ten to a whole
// number, so "a whole multiple" and "on the grid" are integer remainders, never a comparison with a small slack.
const MAX_DECIMALS = 6;
function decimals(x) {
  const [m, e = '0'] = String(Math.abs(x)).split('e');
  return Math.max(0, (m.split('.')[1] ?? '').length - Number(e));
}
const fewDecimals = (x, where) => { if (decimals(x) > MAX_DECIMALS) fail(`${where}: at most ${MAX_DECIMALS} decimal places.`); };
// -> a function giving each value as a whole number, all scaled alike (x * 10^d, d the most decimal places among them).
function scaler(...values) {
  const f = 10 ** Math.max(...values.map(decimals));
  return v => Math.round(v * f);
}
// Bidirectional controls and zero-width characters (review HC62-4): they can make a text read differently from what it
// holds, so a wording, unit, label or option never has them.
// Every format character (Unicode Cf: bidi controls, zero-width, soft hyphen, word joiners, U+061C, U+180E ...; review HC63-2).
const HIDDEN_CHARS = /[\p{Cf}\u180e]/u;
const short = v => String(v).slice(0, 40);

export const emptyOverrides = () => ({ version: OVERRIDE_VERSION, hidden: [], changed: {}, added: [] });

// A text the person wrote: a string, 1 to max characters once trimmed, with no control characters. -> the trimmed text.
function text(v, where, max = MAX_TEXT, allowEmpty = false) {
  if (typeof v !== 'string') fail(`${where} must be text.`);
  if (HIDDEN_CHARS.test(v)) fail(`${where} cannot hold invisible or direction-changing characters.`);
  const t = v.trim();
  if (!allowEmpty && !t) fail(`${where} cannot be empty.`);
  if (t.length > max) fail(`${where} is at most ${max} characters.`);
  if (/[\u0000-\u001f\u007f]/.test(t)) fail(`${where} cannot hold control characters.`);
  return t;
}
// A list of body areas: [{ area, weight 0..1, better 'high' | 'low' }], each area once and known to the map.
function areaLinks(list, where, map) {
  if (!Array.isArray(list)) fail(`${where}: the body areas are a list.`);
  if (list.length > MAX_AREAS) fail(`${where}: at most ${MAX_AREAS} body areas.`);
  // Without the map (not loaded yet), an area is checked by its form only, so a saved file is not refused for that.
  const known = Array.isArray(map?.areas) ? new Set(map.areas.map(a => a.id)) : null;
  const seen = new Set();
  return list.map((e) => {
    if (!isObject(e)) fail(`${where}: each body area is an object.`);
    const extra = Object.keys(e).filter(k => !['area', 'weight', 'better'].includes(k));
    if (extra.length) fail(`${where}: unknown field ${short(extra[0])}.`);
    if (known ? !known.has(e.area) : !(typeof e.area === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(e.area))) fail(`${where}: no body area has the id ${short(e.area)}.`);
    if (seen.has(e.area)) fail(`${where}: the area ${e.area} is listed twice.`);
    seen.add(e.area);
    if (!num(e.weight) || e.weight < 0 || e.weight > 1) fail(`${where}: a weight is a number from 0 to 1.`);
    if (!BETTER.includes(e.better)) fail(`${where}: better is "high" or "low".`);
    return { area: e.area, weight: e.weight, better: e.better };
  });
}

// A change to a template question. Its range only narrows (see the top of this file). -> a clean copy, or null when
// it changes nothing.
function checkChange(q, change, map) {
  const where = `The change to ${q.id}`;
  if (!isObject(change)) fail(`${where} must be an object.`);
  const ranged = q.type === 'number' || q.type === 'scale';
  const allowed = ['text', ...(q.type === 'text' ? [] : ['areas']), ...(ranged ? ['min', 'max', 'step'] : []), ...(q.type === 'number' ? ['unit'] : [])];
  const extra = Object.keys(change).filter(k => !allowed.includes(k));
  if (extra.length) fail(`${where}: ${short(extra[0])} cannot be changed for this question.`);
  const out = {};
  if (own(change, 'text')) { const t = text(change.text, `${where}: the wording`); if (t !== q.text) out.text = t; }
  if (own(change, 'unit')) { const u = text(change.unit, `${where}: the unit`, MAX_UNIT, true); if (u !== q.unit) out.unit = u; }
  if (ranged) {
    for (const k of ['min', 'max', 'step']) {
      if (!own(change, k)) continue;
      if (!num(change[k])) fail(`${where}: ${k} must be a number.`);
      fewDecimals(change[k], where);
    }
    const min = change.min ?? q.min, max = change.max ?? q.max, step = change.step ?? q.step;
    if (min < q.min || max > q.max) fail(`${where}: the range can be narrowed, from ${q.min} to ${q.max} at most. For a wider range, add a question of your own.`);
    if (!(min < max)) fail(`${where}: the lowest value must be below the highest.`);
    const n = scaler(min, max, step, q.min, q.step);
    if (!(step > 0) || n(step) % n(q.step) !== 0) fail(`${where}: the step must be a whole multiple of ${q.step}.`);
    if (q.type === 'scale' && step !== 1) fail(`${where}: a rating goes up in ones.`);
    if ((n(min) - n(q.min)) % n(q.step) !== 0) fail(`${where}: the lowest value must be one this question accepts (steps of ${q.step} from ${q.min}).`);
    if ((n(max) - n(min)) % n(step) !== 0) fail(`${where}: the highest value must be reached in steps of ${step} from ${min}.`);
    if (min !== q.min) out.min = min;
    if (max !== q.max) out.max = max;
    if (step !== q.step) out.step = step;
  }
  if (own(change, 'areas')) {
    const links = areaLinks(change.areas, where, map);
    if (JSON.stringify(links) !== JSON.stringify(map?.questions?.[q.id] ?? [])) out.areas = links;
  }
  return Object.keys(out).length ? out : null;
}

// One added question, checked whole. templateIds: the ids it must not take.
export function checkAdded(a, { map = null, templateIds = new Set() } = {}) {
  if (!isObject(a)) fail('An added question must be an object.');
  const id = a.id;
  if (typeof id !== 'string' || id.length > 48 || !ADDED_ID.test(id)) fail('An added question\'s id starts with "my-", then lower-case letters, digits and single hyphens, at most 48 characters.');
  if (templateIds.has(id)) fail(`The id ${id} belongs to a template question.`);
  const where = `The question ${id}`;
  if (!ADDED_TYPES.includes(a.type)) fail(`${where}: the type is one of ${ADDED_TYPES.join(', ')}.`);
  const fields = { number: ['min', 'max', 'step', 'unit'], scale: ['min', 'max', 'labels'], choice: ['options'], text: ['maxLength', 'placeholder', 'hint'] }[a.type];
  const extra = Object.keys(a).filter(k => !['id', 'text', 'type', 'areas', ...fields].includes(k));
  if (extra.length) fail(`${where}: unknown field ${short(extra[0])}.`);
  const out = { id, text: text(a.text, `${where}: the wording`), type: a.type };
  if (a.type === 'number') {
    const { min, max, step } = a;
    if (![min, max, step].every(num)) fail(`${where}: the lowest value, highest value and step are numbers.`);
    if (Math.abs(min) > LIMIT || Math.abs(max) > LIMIT) fail(`${where}: values go from -${LIMIT} to ${LIMIT}.`);
    for (const v of [min, max, step]) fewDecimals(v, where);
    if (!(min < max)) fail(`${where}: the lowest value must be below the highest.`);
    if (step < MIN_STEP || step > max - min) fail(`${where}: the step is from ${MIN_STEP} to the size of the range.`);
    const n = scaler(min, max, step);
    if ((n(max) - n(min)) % n(step) !== 0) fail(`${where}: the highest value must be reached in steps of ${step} from ${min}.`);
    const points = (n(max) - n(min)) / n(step);
    if (points > MAX_POINTS) fail(`${where}: at most ${MAX_POINTS} steps from the lowest value to the highest.`);
    out.min = min; out.max = max; out.step = step;
    out.unit = a.unit === undefined ? '' : text(a.unit, `${where}: the unit`, MAX_UNIT, true);
  } else if (a.type === 'scale') {
    if (!Number.isInteger(a.min) || !Number.isInteger(a.max) || ![0, 1].includes(a.min) || a.max > 10 || a.max - a.min < 2) fail(`${where}: a rating starts at 0 or 1 and ends at 3 to 10.`);
    out.min = a.min; out.max = a.max; out.step = 1;
    if (a.labels !== undefined) {
      if (!isObject(a.labels) || Object.keys(a.labels).some(k => !['min', 'max'].includes(k))) fail(`${where}: the labels are { min, max }.`);
      out.labels = { min: text(a.labels.min ?? '', `${where}: the label for ${a.min}`, 40, true), max: text(a.labels.max ?? '', `${where}: the label for ${a.max}`, 40, true) };
      if (!out.labels.min || !out.labels.max) fail(`${where}: give both labels, or none.`);
    }
  } else if (a.type === 'text') {
    if (a.maxLength !== undefined && (!Number.isInteger(a.maxLength) || a.maxLength < 1 || a.maxLength > TEXT_MAX)) fail(`${where}: the most characters is a whole number from 1 to ${TEXT_MAX}.`);
    if (a.maxLength !== undefined) out.maxLength = a.maxLength;
    for (const k of ['placeholder', 'hint']) {
      if (a[k] === undefined) continue;
      const t = text(a[k], `${where}: the ${k}`, MAX_HINT, true);
      if (t) out[k] = t;
    }
    if (a.areas !== undefined) fail(`${where}: a text answer has no body areas.`);
  } else {
    if (!Array.isArray(a.options) || a.options.length < 2 || a.options.length > MAX_OPTIONS) fail(`${where}: from 2 to ${MAX_OPTIONS} options.`);
    const seen = new Set();
    out.options = a.options.map((o, i) => {
      if (!isObject(o) || Object.keys(o).some(k => !['value', 'label'].includes(k))) fail(`${where}: each option is { value, label }.`);
      if (typeof o.value !== 'string' || o.value.length > 40 || !OPTION_VALUE.test(o.value)) fail(`${where}: option ${i + 1}'s value is lower-case letters, digits and _.`);
      if (seen.has(o.value)) fail(`${where}: two options share the value ${o.value}.`);
      seen.add(o.value);
      return { value: o.value, label: text(o.label, `${where}: option ${i + 1}`, 60) };
    });
  }
  if (a.areas !== undefined) out.areas = areaLinks(a.areas, where, map);
  return out;
}

// The whole document, checked against the template's questions and the body map. -> a clean copy (changes that change
// nothing are left out). Throws QuestionOverrideError (code 'invalid_overrides') with a plain message.
export function validateOverrides(doc, { questions = [], map = null } = {}) {
  if (!isObject(doc)) fail('The questions file is not a JSON object.');
  if (doc.version !== OVERRIDE_VERSION) fail(`The questions file needs "version": ${OVERRIDE_VERSION}.`);
  const extra = Object.keys(doc).filter(k => !['version', 'hidden', 'changed', 'added'].includes(k));
  if (extra.length) fail(`The questions file has an unknown field: ${short(extra[0])}.`);
  if (jsonBytes(doc) > MAX_BYTES) fail(`The questions file is at most ${MAX_BYTES / 1024} KB (as UTF-8 JSON).`);
  const byId = new Map(questions.map(q => [q.id, q]));
  const templateIds = new Set(byId.keys());
  const added = doc.added ?? [];
  if (!Array.isArray(added)) fail('added must be a list.');
  if (added.length > MAX_ADDED) fail(`At most ${MAX_ADDED} questions of your own.`);
  const addedIds = new Set();
  const cleanAdded = added.map((a) => {
    const c = checkAdded(a, { map, templateIds });
    if (addedIds.has(c.id)) fail(`Two added questions share the id ${c.id}.`);
    addedIds.add(c.id);
    return c;
  });
  const hidden = doc.hidden ?? [];
  if (!Array.isArray(hidden)) fail('hidden must be a list.');
  const seen = new Set();
  for (const id of hidden) {
    if (!templateIds.has(id) && !addedIds.has(id)) fail(`hidden: no question has the id ${short(id)}.`);
    if (seen.has(id)) fail(`hidden: ${id} is listed twice.`);
    seen.add(id);
  }
  const changed = doc.changed ?? {};
  if (!isObject(changed)) fail('changed must be an object.');
  const cleanChanged = {};
  for (const [id, change] of Object.entries(changed)) {
    if (addedIds.has(id)) fail(`changed: ${id} is your own question; change it in added.`);
    const q = byId.get(id);
    if (!q) fail(`changed: no template question has the id ${short(id)}.`);
    const c = checkChange(q, change, map);
    if (c) cleanChanged[id] = c;
  }
  const order = [...questions.map(q => q.id), ...cleanAdded.map(a => a.id)];
  return { version: OVERRIDE_VERSION, hidden: order.filter(id => seen.has(id)), changed: cleanChanged, added: cleanAdded };
}

// A question of the person's own as the change log reads it back: by its kind only (entry-log.mjs recordedOk).
const recordedQuestion = q => Object.freeze({ id: q.id, type: q.type, recorded: true, section: ADDED_SECTION, text: q.text,
  ...(q.options ? { options: clone(q.options) } : {}) });

// The person's effective questions and body map (see the top of this file). overrides: a document validateOverrides
// accepts, or null for the template as it is. The template's questions and the map are never changed.
export function applyOverrides(questions, map, overrides) {
  const doc = overrides ? validateOverrides(overrides, { questions, map }) : emptyOverrides();
  const hidden = new Set(doc.hidden);
  const links = { ...(map?.questions ?? {}) };
  const template = questions.map((q) => {
    const c = doc.changed[q.id];
    if (!c) return Object.freeze({ ...q, ...(hidden.has(q.id) ? { hidden: true } : {}) });
    const { areas, ...fields } = c;
    if (areas) links[q.id] = areas.map(e => ({ ...e }));
    const next = { ...q, ...fields, changed: true, ...(hidden.has(q.id) ? { hidden: true } : {}) };
    if (q.typical && (fields.min !== undefined || fields.max !== undefined)) {
      const lo = Math.max(next.min, Math.min(q.typical.min, next.max)), hi = Math.min(next.max, Math.max(q.typical.max, next.min));
      next.typical = { min: lo, max: hi };
    }
    return Object.freeze(next);
  });
  const added = doc.added.map((a) => {
    const { areas, ...fields } = a;
    if (areas) links[a.id] = areas.map(e => ({ ...e }));
    const q = { ...clone(fields), section: ADDED_SECTION, unit: fields.type === 'scale' ? `${fields.min} to ${fields.max}` : (fields.unit ?? ''),
      confidential: true, added: true, ...(hidden.has(a.id) ? { hidden: true } : {}) };
    return Object.freeze(q);
  });
  const all = Object.freeze([...template, ...added]);
  const history = Object.freeze([
    ...questions,
    ...added.map(recordedQuestion),
  ]);
  return {
    questions: Object.freeze(all.filter(q => !q.hidden)),
    all,
    history,
    map: map ? { ...map, questions: links } : map,
    hidden,
    overrides: doc,
  };
}

// An id for a new question from its wording: "my-" and a slug of it, made unique against the ids taken.
export function addedId(wording, taken = []) {
  // Whole words, up to 36 characters (a first word longer than that is cut).
  const words = String(wording).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  let slug = '';
  for (const w of words) { if ((slug ? slug.length + 1 : 0) + w.length > 36) break; slug += (slug ? '-' : '') + w; }
  if (!slug && words.length) slug = words[0].slice(0, 36);
  slug ||= 'question';
  const used = new Set(taken);
  let id = 'my-' + slug, n = 2;
  while (used.has(id)) id = 'my-' + slug + '-' + n++;
  return id;
}

// What an override changes, in words: "2 hidden, 1 changed, 3 of your own." or "The template's questions, as they are."
export function overridesWords(doc) {
  const d = doc ?? emptyOverrides();
  const parts = [d.hidden.length && `${d.hidden.length} hidden`, Object.keys(d.changed).length && `${Object.keys(d.changed).length} changed`,
    d.added.length && `${d.added.length} of your own`].filter(Boolean);
  return parts.length ? parts.join(', ').replace(/^./, c => c.toUpperCase()) + '.' : 'The template\'s questions, as they are.';
}

// The rehearsal's twin of the drive store's app data file: read and write, in this page's memory only (gone on
// reload), after a short pause so the page shows its saving state as it would with Drive. Each write gives the file a
// new version, as Drive gives it a new modifiedTime: readVersioned() -> { doc, version }, and write(doc, { expect }) is
// refused (code 'changed') when the file is no longer at the version expected (null: no file yet), as the drive
// store's is (review HC62-1).
export function memoryOverrides({ delayMs = 150, timers = globalThis } = {}) {
  let text = null, version = null, n = 0;
  const wait = () => new Promise(resolve => timers.setTimeout(resolve, delayMs));
  const readVersioned = async () => { await wait(); return { doc: text === null ? null : JSON.parse(text), version }; };
  return Object.freeze({
    memory: true,
    readVersioned,
    read: async () => (await readVersioned()).doc,
    write: async (doc, { expect } = {}) => {
      await wait();
      if (expect !== undefined && expect !== version) throw new QuestionOverrideError('changed', 'Your questions file changed since it was read.');
      text = JSON.stringify(doc);
      version = `v${++n}`;
      return { saved: true };
    },
  });
}

// The questions of the person's own that can still be read from a saved file that is not valid as a whole (review
// HC62-2): each one checkAdded accepts, once by id, so the entries that answer them still read.
function salvageAdded(saved, questions, map) {
  const out = [];
  if (!isObject(saved) || !Array.isArray(saved.added)) return out;
  const templateIds = new Set(questions.map(q => q.id)), seen = new Set();
  for (const a of saved.added.slice(0, MAX_ADDED * 2)) {
    let c;
    try { c = checkAdded(a, { map, templateIds }); } catch { continue; }
    if (!seen.has(c.id)) { seen.add(c.id); out.push(c); }
  }
  return out;
}

const CHANGED_ELSEWHERE = 'Your questions were changed in another tab or on another device, and this change no longer fits with that. Reload the page to see them, then make your change again.';
const conflict = () => { throw new QuestionOverrideError('changed_elsewhere', CHANGED_ELSEWHERE); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One change of the person's, as a delta (review HC62-1): applied to the document as this page has it at once, and
// again on top of a fresh read of the saved file at every save, so a change made in another tab or on another device
// since this page read the file is kept, never written over. d: a copy, changed in place and returned.
//   { op: 'hide' | 'show', id }, { op: 'change', id, fields }, { op: 'restore', id }, { op: 'add', question },
//   { op: 'update', id, was, question } (was: the question as this page had it before the change), { op: 'startOver' }
// Review HC63-1: does `present` (read back after a write) hold what this page wrote (`next`) for every question its
// changes touched? Compared per id, so another device's changes to other questions may sit beside them.
function carries(present, next, ops) {
  const ids = new Set(ops.flatMap(op => op.op === 'startOver' ? [...next.added.map(a => a.id), ...Object.keys(present.changed), ...Object.keys(next.changed)]
    : [op.id ?? op.question?.id].filter(Boolean)));
  const view = (d, id) => JSON.stringify([d.hidden.includes(id), d.changed[id] ?? null, d.added.find(a => a.id === id) ?? null]);
  return [...ids].every(id => view(present, id) === view(next, id));
}
function applyOp(d, op) {
  switch (op.op) {
    case 'hide': if (!d.hidden.includes(op.id)) d.hidden.push(op.id); break;
    case 'show': d.hidden = d.hidden.filter(x => x !== op.id); break;
    // Only the fields this change gives; a field changed elsewhere and not here stays as it was saved there.
    case 'change': d.changed[op.id] = { ...(d.changed[op.id] ?? {}), ...clone(op.fields) }; break;
    case 'restore': delete d.changed[op.id]; break;
    case 'add': {
      const there = d.added.find(a => a.id === op.question.id);
      if (!there) d.added.push(clone(op.question));
      else if (!same(there, op.question)) conflict(); // another device added a different question with this id
      break;
    }
    case 'update': {
      const i = d.added.findIndex(a => a.id === op.id);
      if (i < 0) d.added.push(clone(op.question));
      else if (same(d.added[i], op.was) || same(d.added[i], op.question)) d.added[i] = clone(op.question);
      else conflict(); // changed here and elsewhere since this page read it
      break;
    }
    // Back to the template's questions: nothing changed, and every question of the person's own kept, hidden, so the
    // entries that answer it still read (review HC62-2).
    case 'startOver': d.changed = {}; d.hidden = d.added.map(a => a.id); break;
    default: throw new QuestionOverrideError('configuration', 'Unknown change.');
  }
  return d;
}

// The controller the page uses. questions: the template's; map: the body map, or a function that gives it (it may load
// later; until then a change that names body areas waits for it). backend: { read(), write(doc, { expect }) } and
// optionally readVersioned() -> { doc, version } (attach()).
//
// Saving (review HC62-1): every save reads the file again first, then writes that fresh copy with this page's changes
// not yet saved applied on top (applyOp): hidden and changed per id, questions of your own joined by id. A question of
// your own this page knows is never dropped: one missing from the file (written over by an older version elsewhere) is
// put back. The same question of your own changed here and elsewhere, or a change that no longer fits the fresh copy,
// is refused with a plain message to reload (code 'changed_elsewhere'), and nothing is written. With readVersioned,
// the write is refused by the backend when the file changed between that read and the write (code 'changed'): the
// read, the merge and the write are tried once more.
export function createQuestionOverrides({ questions = [], map = null, debounceMs = 300, timers = globalThis } = {}) {
  const mapNow = () => (typeof map === 'function' ? map() : map);
  let doc = emptyOverrides(), sink = null, timer = null, inflight = null, again = false, busyTries = 0;
  // ops: the changes not saved yet, oldest first (applyOp).
  let ops = [];
  // known: every question of the person's own this page has seen (read, added, changed, or salvaged from a file that
  // could not be read), by id. Each stays in the history the change log reads with (review HC62-2).
  const known = new Map();
  const remember = list => { for (const a of list) known.set(a.id, clone(a)); };
  // unreadable: the saved file could not be read or is not valid; nothing is written over it until startOver().
  let unreadable = false;
  let status = Object.freeze({ state: 'idle', at: null, error: null, memory: false, pending: 0 });
  const listeners = new Set(), changes = new Set();
  const check = d => validateOverrides(d, { questions, map: mapNow() });
  function emit(next) {
    status = Object.freeze({ ...status, ...next, memory: Boolean(sink?.memory), pending: ops.length ? 1 : 0 });
    for (const fn of listeners) { try { fn(status); } catch { /* a listener's fault is its own */ } }
  }
  function changed() { for (const fn of changes) { try { fn(api.effective()); } catch { /* as above */ } } }
  function cancel() { if (timer !== null) { timers.clearTimeout(timer); timer = null; } }
  function schedule(delay = debounceMs) {
    cancel();
    if (!sink) return emit({ state: ops.length ? 'local' : 'idle', error: null });
    timer = timers.setTimeout(() => { timer = null; flush(); }, delay);
  }
  // The saved file as read now, checked. None: the template. One this version cannot read: refused (unreadable), unless
  // the changes start again from the template (the person's choice), which replace it.
  function freshDoc(raw, list) {
    if (raw === null || raw === undefined) return emptyOverrides();
    try { return check(raw); }
    catch (err) {
      if (!(err instanceof QuestionOverrideError)) throw err;
      remember(salvageAdded(raw, questions, mapNow()));
      if (list.some(op => op.op === 'startOver')) return emptyOverrides();
      unreadable = true;
      throw new QuestionOverrideError('unreadable', 'Your saved questions were changed elsewhere into a form this version cannot read, so nothing was written over them: ' + err.message);
    }
  }
  // The fresh copy with every known question of your own and then these changes. -> a checked document.
  function merged(fresh, list) {
    let d = clone(fresh);
    // A question these changes add or change is put in by its own change (applyOp), as it was then.
    const touched = new Set(list.map(op => op.op === 'add' ? op.question.id : op.op === 'update' ? op.id : null));
    for (const [id, a] of known) {
      if (touched.has(id) || d.added.some(x => x.id === id)) continue;
      d.added.push(clone(a));
      // Hidden if it is hidden here, or not even here (known only from before): kept so its entries read.
      if ((doc.hidden.includes(id) || !doc.added.some(x => x.id === id)) && !d.hidden.includes(id)) d.hidden.push(id);
    }
    for (const op of list) d = applyOp(d, op);
    try { return check(d); }
    catch (err) { if (err instanceof QuestionOverrideError) conflict(); throw err; }
  }
  async function readFrom(target) {
    if (typeof target.readVersioned === 'function') return target.readVersioned();
    return { doc: await target.read(), version: undefined };
  }
  // What was saved becomes the document here, with the changes made since on top.
  function accept(saved) {
    remember(saved.added);
    const before = JSON.stringify(doc);
    try { doc = ops.reduce((d, op) => applyOp(d, op), clone(saved)); doc = check(doc); }
    catch { /* a later change that no longer fits: kept as it is here, and refused at its own save */ }
    if (JSON.stringify(doc) !== before) changed();
  }
  function flush() {
    if (inflight) { again = true; return inflight; }
    if (!sink || !ops.length) return Promise.resolve(status);
    const target = sink, sent = ops.slice();
    emit({ state: 'saving', error: null });
    inflight = (async () => {
      let retryBusy = false;
      try {
        let saved = null;
        for (let attempt = 0; saved === null; attempt++) {
          const { doc: raw, version } = await readFrom(target);
          if (target !== sink) return status;
          const next = merged(freshDoc(raw, sent), sent);
          try { await target.write(clone(next), { expect: version }); }
          catch (err) { if (err?.code !== 'changed' || attempt >= 2) throw err; continue; }
          // Review HC63-1: the version check and the write are two steps, so two saves at the same instant can both
          // pass it (or two first writes make two files, and only the oldest is read). Read back: when this page's
          // changes are not all in what is now read, merge and write again (at most three tries in all).
          const { doc: back } = await readFrom(target);
          if (target !== sink) return status;
          const present = freshDoc(back, sent);
          if (carries(present, next, sent)) saved = present;
          else if (attempt >= 2) throw new QuestionOverrideError('changed', 'Your questions file changed while it was saved.');
        }
        busyTries = 0;
        if (target === sink) {
          ops = ops.slice(sent.length);
          accept(saved);
          emit({ state: ops.length ? 'saving' : 'saved', at: new Date().toISOString(), error: null });
        }
      } catch (err) {
        // What was not saved stays in ops, to be saved on Retry or with the next change.
        if (err?.code === 'busy' && busyTries < 10) { busyTries++; retryBusy = true; }
        else if (target === sink) {
          const message = err?.code === 'changed' ? CHANGED_ELSEWHERE : err?.message || 'Your questions could not be saved.';
          emit({ state: 'error', error: { code: err?.code === 'changed' ? 'changed_elsewhere' : err?.code || 'request', message } });
        }
      } finally {
        inflight = null;
        if (retryBusy || (again && ops.length && status.state !== 'error')) schedule(retryBusy ? 500 : 0);
        again = false;
      }
      return status;
    })();
    return inflight;
  }
  // Check a change against the document here, keep it, tell the page, and save it after the pause.
  function put(op) {
    if (unreadable && op.op !== 'startOver') throw new QuestionOverrideError('unreadable', 'Your saved questions could not be read, so nothing is written over them. Start again from the template to replace them.');
    const next = check(applyOp(clone(doc), op));
    if (op.op === 'add' || op.op === 'update') {
      op.question = clone(next.added.find(a => a.id === (op.id ?? op.question.id)));
      remember([op.question]);
    }
    doc = next;
    ops.push(op);
    changed();
    schedule();
    return doc;
  }
  const byId = id => questions.find(q => q.id === id);
  const api = {
    get document() { return clone(doc); },
    // The effective questions and map (applyOverrides), from the document as it is now. Its history also holds every
    // question of your own this page knows that the document does not (review HC62-2), read as recorded.
    effective() {
      const eff = applyOverrides(questions, mapNow(), doc);
      const extra = [...known.values()].filter(a => !eff.all.some(q => q.id === a.id));
      return extra.length ? { ...eff, history: Object.freeze([...eff.history, ...extra.map(recordedQuestion)]) } : eff;
    },
    get unreadable() { return unreadable; },
    // Where the document goes: { read(), write(doc, { expect }) }, optionally readVersioned() and memory: true.
    attach(next) {
      if (!next || typeof next.read !== 'function' || typeof next.write !== 'function') throw new QuestionOverrideError('configuration', 'The questions store needs read and write.');
      sink = next;
      if (ops.length) schedule(0); else emit({ state: status.state === 'saved' ? 'saved' : 'idle', error: null });
    },
    detach() { cancel(); sink = null; emit({ state: ops.length ? 'local' : 'idle', error: null }); },
    get attached() { return Boolean(sink); },
    // Read the saved document. None: the template's questions. One that is not valid: the template's questions, and
    // unreadable stays true (nothing is written over it) until startOver(); its questions of your own that still read
    // are kept in the history. A read that fails is thrown.
    async load() {
      if (!sink) return api.effective();
      const target = sink;
      const saved = await target.read();
      if (target !== sink) return api.effective();
      if (ops.length) return api.effective(); // changes made while reading are saved next, merged with the file then
      unreadable = false;
      if (saved === null || saved === undefined) doc = emptyOverrides();
      else {
        try { doc = check(saved); remember(doc.added); }
        catch (err) {
          if (!(err instanceof QuestionOverrideError)) throw err;
          unreadable = true;
          remember(salvageAdded(saved, questions, mapNow()));
          doc = emptyOverrides();
          emit({ state: 'error', error: { code: 'unreadable', message: 'Your saved questions are not in a form this version can read: ' + err.message } });
        }
      }
      changed();
      return api.effective();
    },
    // Replace the saved document with the template's questions (the person's choice; offered when it cannot be read).
    // Every question of your own known here is kept, hidden (review HC62-2). Changes not saved yet are replaced.
    startOver() { unreadable = false; ops = []; return put({ op: 'startOver' }); },
    hide(id) { return put({ op: 'hide', id }); },
    show(id) { return put({ op: 'show', id }); },
    // A template question's wording, range, unit or body areas. fields: only what changes; the rest stays.
    change(id, fields) {
      if (!byId(id)) throw new QuestionOverrideError('invalid_overrides', `No template question has the id ${short(id)}.`);
      return put({ op: 'change', id, fields: clone(fields ?? {}) });
    },
    // Back to the template's own wording, range and areas.
    restore(id) { return put({ op: 'restore', id }); },
    // A question of your own: { text, type, ... } without an id (one is made from the wording). -> its id.
    add(question) {
      if (doc.added.length >= MAX_ADDED) throw new QuestionOverrideError('invalid_overrides', `At most ${MAX_ADDED} questions of your own. Hide one you no longer use, or change it.`);
      const id = addedId(question?.text ?? '', [...questions.map(q => q.id), ...doc.added.map(a => a.id), ...known.keys()]);
      put({ op: 'add', question: { ...clone(question ?? {}), id } });
      return id;
    },
    // Change a question of your own. Its type stays.
    update(id, question) {
      const was = doc.added.find(a => a.id === id);
      if (!was) throw new QuestionOverrideError('invalid_overrides', `None of your questions has the id ${short(id)}.`);
      if (question.type && question.type !== was.type) throw new QuestionOverrideError('invalid_overrides', 'A question keeps its type. Add a new question for another type.');
      return put({ op: 'update', id, was: clone(was), question: { ...clone(question), id, type: was.type } });
    },
    retry() { if (sink && ops.length) { cancel(); return flush(); } return Promise.resolve(status); },
    flush() { cancel(); return flush(); },
    async settle() { while (inflight || timer !== null) { if (timer !== null) { cancel(); await flush(); } else await inflight; } return status; },
    get pending() { return ops.length ? 1 : 0; },
    get status() { return status; },
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // fn(effective) after each change and each load.
    onChange(fn) { changes.add(fn); return () => changes.delete(fn); },
    // Forget everything in memory (End session). The saved document is untouched.
    reset() { cancel(); sink = null; doc = emptyOverrides(); ops = []; known.clear(); unreadable = false; again = false; busyTries = 0; emit({ state: 'idle', at: null, error: null }); changed(); },
  };
  return api;
}
