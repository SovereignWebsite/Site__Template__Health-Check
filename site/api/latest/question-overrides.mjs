// Your own questions (plan item B10, decided by the owner, R8-01 and R1-05: "customisable questions"). The person
// hides, adds or changes questions (wording, range, body areas). The change is kept as one small override document in
// their Drive app data, as the Digital Me admin keeps its mapping overrides; the template's questions stay the
// default, and an empty override (or none) is the template exactly.
//
//   { version: 1,
//     hidden:  ['caffeine_drinks', 'my-knee-stairs'],            // template or added ids, not asked any more
//     changed: { sleep_hours: { text?, min?, max?, step?, unit?, areas?: [{ area, weight, better }] } },
//     added:   [{ id: 'my-knee-stairs', text, type: 'number' | 'choice' | 'scale', ...range or options, areas? }] }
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
//   At most MAX_ADDED added questions, texts at most MAX_TEXT characters, the document at most MAX_BYTES as JSON.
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
//   (onStatus) in the entry log's words: 'idle' | 'local' | 'saving' | 'saved' | 'error'.

export const OVERRIDE_VERSION = 1;
export const MAX_ADDED = 40;
export const MAX_TEXT = 200;
export const MAX_UNIT = 30;
export const MAX_AREAS = 12;
export const MAX_OPTIONS = 8;
export const MAX_BYTES = 64 * 1024;
export const ADDED_SECTION = 'Your own questions';
export const ADDED_TYPES = Object.freeze(['number', 'choice', 'scale']);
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
const nearInt = x => Math.abs(x - Math.round(x)) < 1e-9;
const num = v => typeof v === 'number' && Number.isFinite(v);
const short = v => String(v).slice(0, 40);

export const emptyOverrides = () => ({ version: OVERRIDE_VERSION, hidden: [], changed: {}, added: [] });

// A text the person wrote: a string, 1 to max characters once trimmed, with no control characters. -> the trimmed text.
function text(v, where, max = MAX_TEXT, allowEmpty = false) {
  if (typeof v !== 'string') fail(`${where} must be text.`);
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
  const allowed = ['text', 'areas', ...(ranged ? ['min', 'max', 'step'] : []), ...(q.type === 'number' ? ['unit'] : [])];
  const extra = Object.keys(change).filter(k => !allowed.includes(k));
  if (extra.length) fail(`${where}: ${short(extra[0])} cannot be changed for this question.`);
  const out = {};
  if (own(change, 'text')) { const t = text(change.text, `${where}: the wording`); if (t !== q.text) out.text = t; }
  if (own(change, 'unit')) { const u = text(change.unit, `${where}: the unit`, MAX_UNIT, true); if (u !== q.unit) out.unit = u; }
  if (ranged) {
    for (const k of ['min', 'max', 'step']) if (own(change, k) && !num(change[k])) fail(`${where}: ${k} must be a number.`);
    const min = change.min ?? q.min, max = change.max ?? q.max, step = change.step ?? q.step;
    if (min < q.min || max > q.max) fail(`${where}: the range can be narrowed, from ${q.min} to ${q.max} at most. For a wider range, add a question of your own.`);
    if (!(min < max)) fail(`${where}: the lowest value must be below the highest.`);
    if (!(step > 0) || !nearInt(step / q.step)) fail(`${where}: the step must be a whole multiple of ${q.step}.`);
    if (q.type === 'scale' && step !== 1) fail(`${where}: a rating goes up in ones.`);
    if (!nearInt((min - q.min) / q.step)) fail(`${where}: the lowest value must be one this question accepts (steps of ${q.step} from ${q.min}).`);
    if (!nearInt((max - min) / step)) fail(`${where}: the highest value must be reached in steps of ${step} from ${min}.`);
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
  const fields = { number: ['min', 'max', 'step', 'unit'], scale: ['min', 'max', 'labels'], choice: ['options'] }[a.type];
  const extra = Object.keys(a).filter(k => !['id', 'text', 'type', 'areas', ...fields].includes(k));
  if (extra.length) fail(`${where}: unknown field ${short(extra[0])}.`);
  const out = { id, text: text(a.text, `${where}: the wording`), type: a.type };
  if (a.type === 'number') {
    const { min, max, step } = a;
    if (![min, max, step].every(num)) fail(`${where}: the lowest value, highest value and step are numbers.`);
    if (Math.abs(min) > LIMIT || Math.abs(max) > LIMIT) fail(`${where}: values go from -${LIMIT} to ${LIMIT}.`);
    if (!(min < max)) fail(`${where}: the lowest value must be below the highest.`);
    if (step < MIN_STEP || step > max - min) fail(`${where}: the step is from ${MIN_STEP} to the size of the range.`);
    const points = (max - min) / step;
    if (!nearInt(points)) fail(`${where}: the highest value must be reached in steps of ${step} from ${min}.`);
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
  if (JSON.stringify(doc).length > MAX_BYTES) fail(`The questions file is at most ${MAX_BYTES / 1024} KB.`);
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
    ...added.map(q => Object.freeze({ id: q.id, type: q.type, recorded: true, section: q.section, text: q.text,
      ...(q.options ? { options: q.options } : {}) })),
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
// reload), after a short pause so the page shows its saving state as it would with Drive.
export function memoryOverrides({ delayMs = 150, timers = globalThis } = {}) {
  let text = null;
  const wait = () => new Promise(resolve => timers.setTimeout(resolve, delayMs));
  return Object.freeze({
    memory: true,
    read: async () => { await wait(); return text === null ? null : JSON.parse(text); },
    write: async (doc) => { await wait(); text = JSON.stringify(doc); return { saved: true }; },
  });
}

// The controller the page uses. questions: the template's; map: the body map, or a function that gives it (it may load
// later; until then a change that names body areas waits for it). backend: { read(), write(doc) } (attach()).
export function createQuestionOverrides({ questions = [], map = null, debounceMs = 300, timers = globalThis } = {}) {
  const mapNow = () => (typeof map === 'function' ? map() : map);
  let doc = emptyOverrides(), sink = null, timer = null, inflight = null, dirty = false, again = false, busyTries = 0;
  // unreadable: the saved file could not be read or is not valid; nothing is written over it until startOver().
  let unreadable = false;
  let status = Object.freeze({ state: 'idle', at: null, error: null, memory: false, pending: 0 });
  const listeners = new Set(), changes = new Set();
  function emit(next) {
    status = Object.freeze({ ...status, ...next, memory: Boolean(sink?.memory), pending: dirty ? 1 : 0 });
    for (const fn of listeners) { try { fn(status); } catch { /* a listener's fault is its own */ } }
  }
  function changed() { for (const fn of changes) { try { fn(api.effective()); } catch { /* as above */ } } }
  function cancel() { if (timer !== null) { timers.clearTimeout(timer); timer = null; } }
  function schedule(delay = debounceMs) {
    cancel();
    if (!sink) return emit({ state: dirty ? 'local' : 'idle', error: null });
    timer = timers.setTimeout(() => { timer = null; flush(); }, delay);
  }
  function flush() {
    if (inflight) { again = true; return inflight; }
    if (!sink || !dirty) return Promise.resolve(status);
    const target = sink, sent = doc;
    dirty = false;
    emit({ state: 'saving', error: null });
    inflight = (async () => {
      let retryBusy = false;
      try {
        await target.write(clone(sent));
        busyTries = 0;
        if (target === sink) emit({ state: dirty ? 'saving' : 'saved', at: new Date().toISOString(), error: null });
      } catch (err) {
        dirty = true; // what was sent, or a newer document, is still to be saved
        if (err?.code === 'busy' && busyTries < 10) { busyTries++; retryBusy = true; }
        else if (target === sink) emit({ state: 'error', error: { code: err?.code || 'request', message: err?.message || 'Your questions could not be saved.' } });
      } finally {
        inflight = null;
        if (retryBusy || (again && dirty && status.state !== 'error')) schedule(retryBusy ? 500 : 0);
        again = false;
      }
      return status;
    })();
    return inflight;
  }
  // Check the next document, keep it, tell the page, and save it after the pause.
  function put(next) {
    if (unreadable) throw new QuestionOverrideError('unreadable', 'Your saved questions could not be read, so nothing is written over them. Start again from the template to replace them.');
    doc = validateOverrides(next, { questions, map: mapNow() });
    dirty = true;
    changed();
    schedule();
    return doc;
  }
  const byId = id => questions.find(q => q.id === id);
  const api = {
    get document() { return clone(doc); },
    // The effective questions and map (applyOverrides), from the document as it is now.
    effective() { return applyOverrides(questions, mapNow(), doc); },
    get unreadable() { return unreadable; },
    // Where the document goes: { read(), write(doc) }; optionally memory: true (the rehearsal).
    attach(next) {
      if (!next || typeof next.read !== 'function' || typeof next.write !== 'function') throw new QuestionOverrideError('configuration', 'The questions store needs read and write.');
      sink = next;
      if (dirty) schedule(0); else emit({ state: status.state === 'saved' ? 'saved' : 'idle', error: null });
    },
    detach() { cancel(); sink = null; emit({ state: dirty ? 'local' : 'idle', error: null }); },
    get attached() { return Boolean(sink); },
    // Read the saved document. None: the template's questions. One that is not valid: the template's questions, and
    // unreadable stays true (nothing is written over it) until startOver(). A read that fails is thrown.
    async load() {
      if (!sink) return api.effective();
      const target = sink;
      const saved = await target.read();
      if (target !== sink) return api.effective();
      if (dirty) return api.effective(); // a change made while reading wins, and is saved next
      unreadable = false;
      if (saved === null || saved === undefined) doc = emptyOverrides();
      else {
        try { doc = validateOverrides(saved, { questions, map: mapNow() }); }
        catch (err) {
          if (!(err instanceof QuestionOverrideError)) throw err;
          unreadable = true;
          doc = emptyOverrides();
          emit({ state: 'error', error: { code: 'unreadable', message: 'Your saved questions are not in a form this version can read: ' + err.message } });
        }
      }
      changed();
      return api.effective();
    },
    // Replace an unreadable saved document with the template's questions (the person's choice).
    startOver() { unreadable = false; return put(emptyOverrides()); },
    hide(id) {
      const d = clone(doc);
      if (!d.hidden.includes(id)) d.hidden.push(id);
      return put(d);
    },
    show(id) { const d = clone(doc); d.hidden = d.hidden.filter(x => x !== id); return put(d); },
    // A template question's wording, range, unit or body areas. fields: only what changes; the rest stays.
    change(id, fields) {
      if (!byId(id)) throw new QuestionOverrideError('invalid_overrides', `No template question has the id ${short(id)}.`);
      const d = clone(doc);
      d.changed[id] = { ...(d.changed[id] ?? {}), ...clone(fields) };
      return put(d);
    },
    // Back to the template's own wording, range and areas.
    restore(id) { const d = clone(doc); delete d.changed[id]; return put(d); },
    // A question of your own: { text, type, ... } without an id (one is made from the wording). -> its id.
    add(question) {
      const d = clone(doc);
      if (d.added.length >= MAX_ADDED) throw new QuestionOverrideError('invalid_overrides', `At most ${MAX_ADDED} questions of your own. Hide one you no longer use, or change it.`);
      const id = addedId(question?.text ?? '', [...questions.map(q => q.id), ...d.added.map(a => a.id)]);
      d.added.push({ ...clone(question), id });
      put(d);
      return id;
    },
    // Change a question of your own. Its type stays.
    update(id, question) {
      const d = clone(doc);
      const i = d.added.findIndex(a => a.id === id);
      if (i < 0) throw new QuestionOverrideError('invalid_overrides', `None of your questions has the id ${short(id)}.`);
      if (question.type && question.type !== d.added[i].type) throw new QuestionOverrideError('invalid_overrides', 'A question keeps its type. Add a new question for another type.');
      d.added[i] = { ...clone(question), id, type: d.added[i].type };
      return put(d);
    },
    retry() { if (sink && (dirty || status.state === 'error')) { dirty = true; cancel(); return flush(); } return Promise.resolve(status); },
    flush() { cancel(); return flush(); },
    async settle() { while (inflight || timer !== null) { if (timer !== null) { cancel(); await flush(); } else await inflight; } return status; },
    get pending() { return dirty ? 1 : 0; },
    get status() { return status; },
    onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // fn(effective) after each change and each load.
    onChange(fn) { changes.add(fn); return () => changes.delete(fn); },
    // Forget everything in memory (End session). The saved document is untouched.
    reset() { cancel(); sink = null; doc = emptyOverrides(); dirty = false; unreadable = false; again = false; busyTries = 0; emit({ state: 'idle', at: null, error: null }); changed(); },
  };
  return api;
}
