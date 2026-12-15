// Digital Me admin (/admin/digital-me/): view the default body map (which questions feed which body areas, with what
// weight and direction), override parts of it, try the effect on sample answers, and keep the override in the person's
// own Google Drive app data folder (drive.appdata only) as digital-me-mapping.json, or in this browser.
// Dinis, 13 Dec 2026 ~09:50Z: "the admin section to view and map out all these digital me settings, is critical (with
// the ability to override some of the mappings, and store it on the user gdrive)".
// The pure part (merge, validate, edit, score) comes first and is tested with node --test; the page part runs only in
// a browser that has the page's #mapping element.
import { loadG17, loadStore, QUESTIONS_URL, BODY_MAP_URL } from './api.mjs';
import { loadGis } from './api.mjs';
import { liveOrigin, driveClientId } from './visit-config.mjs';
import { PROFILES, profileAnswers, CHOICE_ORDER } from './sample-profiles.mjs';
// The Google tier (G17 and store.mjs), on demand from api.mjs, which never imports it statically.
const [{ createSession, createAppData }, { assertApiUrl }] = await Promise.all([loadG17(), loadStore()]);

export const DRIVE_FILE = 'digital-me-mapping.json';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const MAPPING_KEY = 'health.mapping.v1';
const ID = /^[a-z][a-z0-9_]{0,63}$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const BETTER = ['high', 'low'];
const clone = (x) => JSON.parse(JSON.stringify(x));
const sameEntry = (a, b) => Boolean(a && b) && a.area === b.area && a.weight === b.weight && a.better === b.better;
const sameList = (a = [], b = []) => a.length === b.length && a.every((e, i) => sameEntry(e, b[i]));

export const emptyOverride = () => ({ version: 1, questions: {} });

// Check a mapping entry list; returns a cleaned copy or throws with a plain message.
function checkEntries(list, where, areaIds) {
  if (!Array.isArray(list)) throw new Error(`${where}: expected a list of areas.`);
  const seen = new Set();
  return list.map((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error(`${where}: each entry is an object.`);
    const extra = Object.keys(e).filter((k) => !['area', 'weight', 'better'].includes(k));
    if (extra.length) throw new Error(`${where}: unknown field ${extra[0]}.`);
    if (!areaIds.has(e.area)) throw new Error(`${where}: unknown area ${String(e.area).slice(0, 40)}.`);
    if (seen.has(e.area)) throw new Error(`${where}: area ${e.area} is listed twice.`);
    seen.add(e.area);
    if (typeof e.weight !== 'number' || !Number.isFinite(e.weight) || e.weight < 0 || e.weight > 1) throw new Error(`${where}: weight must be a number from 0 to 1.`);
    if (!BETTER.includes(e.better)) throw new Error(`${where}: better must be "high" or "low".`);
    return { area: e.area, weight: e.weight, better: e.better };
  });
}
function checkAreas(list) {
  if (!Array.isArray(list)) throw new Error('areas: expected a list.');
  const seen = new Set();
  return list.map((a) => {
    if (!a || typeof a !== 'object' || !ID.test(a.id) || seen.has(a.id)) throw new Error('areas: each area needs a new id of lower-case letters, digits and _.');
    seen.add(a.id);
    for (const k of ['label', 'group']) if (typeof a[k] !== 'string' || !a[k].trim() || a[k].length > 60) throw new Error(`areas: ${a.id} needs a ${k} of up to 60 characters.`);
    if (Object.keys(a).some((k) => !['id', 'label', 'group', 'kinds', 'range'].includes(k))) throw new Error(`areas: ${a.id} has an unknown field.`);
    // range (v0.9, B18): the numbers an area offers on the one 0 to 10 scale, [min, max]. kinds: from an older map, still read.
    if (a.range !== undefined && (!Array.isArray(a.range) || a.range.length !== 2 || !a.range.every(Number.isInteger) || a.range[0] < 0 || a.range[1] > 10 || a.range[0] > a.range[1])) throw new Error(`areas: ${a.id} has a range other than two whole numbers from 0 to 10, the lower first.`);
    if (a.kinds !== undefined && (!Array.isArray(a.kinds) || !a.kinds.length || a.kinds.some((k) => !['pain', 'stiff', 'weak'].includes(k)) || new Set(a.kinds).size !== a.kinds.length)) throw new Error(`areas: ${a.id} has kinds other than pain, stiff and weak.`);
    return { id: a.id, label: a.label, group: a.group };
  });
}
function checkLevels(list) {
  if (!Array.isArray(list) || !list.length || list.length > 10) throw new Error('levels: expected a list of 1 to 10 levels.');
  let last = 0;
  const out = list.map((l) => {
    if (!l || typeof l !== 'object' || typeof l.max !== 'number' || !(l.max > last) || l.max > 1) throw new Error('levels: each max is above the one before, up to 1.');
    last = l.max;
    if (!COLOUR.test(l.colour)) throw new Error('levels: each colour is #rrggbb.');
    if (typeof l.label !== 'string' || !l.label.trim() || l.label.length > 40) throw new Error('levels: each level needs a label.');
    if (Object.keys(l).some((k) => !['max', 'colour', 'label'].includes(k))) throw new Error('levels: unknown field.');
    return { max: l.max, colour: l.colour, label: l.label };
  });
  if (last !== 1) throw new Error('levels: the last level has max 1.');
  return out;
}

// Old area ids that read as other areas (body-map.json "aliases", B5: "knees" reads as left_knee and right_knee). Each
// key is not an area id of its own; each value is a list of one or more existing area ids, each once.
function checkAliases(aliases, areaIds) {
  if (!aliases || typeof aliases !== 'object' || Array.isArray(aliases)) throw new Error('aliases: expected an object.');
  const out = {};
  for (const [key, list] of Object.entries(aliases)) {
    const name = String(key).slice(0, 40);
    if (!ID.test(key)) throw new Error(`aliases: ${name} is not an id of lower-case letters, digits and _.`);
    if (areaIds.has(key)) throw new Error(`aliases: ${name} is an area of its own.`);
    if (!Array.isArray(list) || !list.length || list.some((id) => !areaIds.has(id)) || new Set(list).size !== list.length) {
      throw new Error(`aliases: ${name} needs a list of existing areas, each once.`);
    }
    out[key] = [...list];
  }
  return out;
}

// Check a default map (body-map.json) against the questions.
export function validateMap(map, questions) {
  if (!map || map.version !== 1) throw new Error('body map: version 1 expected.');
  const extra = Object.keys(map).filter((k) => !['version', 'areas', 'questions', 'levels', 'aliases'].includes(k));
  if (extra.length) throw new Error(`body map: unknown field ${extra[0].slice(0, 40)}.`);
  const areas = checkAreas(map.areas);
  const ids = new Set(areas.map((a) => a.id));
  const known = new Set(questions.map((q) => q.id));
  const out = { version: 1, areas, questions: {}, levels: checkLevels(map.levels) };
  if (map.aliases !== undefined) out.aliases = checkAliases(map.aliases, ids);
  for (const [qid, list] of Object.entries(map.questions || {})) {
    if (!known.has(qid)) throw new Error(`body map: unknown question ${qid}.`);
    out.questions[qid] = checkEntries(list, qid, ids);
  }
  return out;
}

// Check an override (from Drive, a file or this browser). Partial: questions, areas and levels are each optional.
// Returns a clean copy; throws a plain message on anything unexpected, so nothing unchecked reaches the page.
export function validateOverride(override, defaults, questions) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) throw new Error('The mapping file is not a JSON object.');
  if (override.version !== 1) throw new Error('The mapping file needs "version": 1.');
  const extra = Object.keys(override).filter((k) => !['version', 'questions', 'areas', 'levels', 'aliases'].includes(k));
  if (extra.length) throw new Error(`The mapping file has an unknown field: ${extra[0].slice(0, 40)}.`);
  const out = { version: 1, questions: {} };
  if (override.areas !== undefined) out.areas = checkAreas(override.areas);
  if (override.levels !== undefined) out.levels = checkLevels(override.levels);
  const ids = new Set([...defaults.areas, ...(out.areas || [])].map((a) => a.id));
  if (override.aliases !== undefined) out.aliases = checkAliases(override.aliases, ids);
  const known = new Set(questions.map((q) => q.id));
  const qs = override.questions ?? {};
  if (!qs || typeof qs !== 'object' || Array.isArray(qs)) throw new Error('"questions" must be an object.');
  for (const [qid, list] of Object.entries(qs)) {
    if (!known.has(qid)) throw new Error(`Unknown question: ${qid.slice(0, 40)}.`);
    out.questions[qid] = checkEntries(list, qid, ids);
  }
  if (!out.areas) delete out.areas;
  return out;
}

// Default + override -> the effective map. "questions" entries replace the default for that question id; "areas"
// replace by id (a new id is added at the end); "levels" replaces the whole list. Neither input is changed.
export function mergeMapping(defaults, override = {}) {
  const areas = defaults.areas.map((a) => ({ ...a }));
  for (const a of override.areas || []) {
    const i = areas.findIndex((x) => x.id === a.id);
    if (i >= 0) areas[i] = { ...a }; else areas.push({ ...a });
  }
  const questions = {};
  for (const [qid, list] of Object.entries(defaults.questions)) questions[qid] = list.map((e) => ({ ...e }));
  for (const [qid, list] of Object.entries(override.questions || {})) questions[qid] = list.map((e) => ({ ...e }));
  const levels = (override.levels || defaults.levels).map((l) => ({ ...l }));
  const aliases = { ...clone(defaults.aliases || {}), ...clone(override.aliases || {}) };
  return { version: 1, areas, questions, levels, ...(Object.keys(aliases).length ? { aliases } : {}) };
}

// Drop override entries that say the same as the default, so the saved file holds only real changes.
export function tidyOverride(override, defaults) {
  const out = { version: 1, questions: {} };
  for (const [qid, list] of Object.entries(override.questions || {})) {
    if (!sameList(list, defaults.questions[qid] || [])) out.questions[qid] = list.map((e) => ({ ...e }));
  }
  const areas = (override.areas || []).filter((a) => {
    const d = defaults.areas.find((x) => x.id === a.id);
    return !d || d.label !== a.label || d.group !== a.group;
  });
  if (areas.length) out.areas = areas.map((a) => ({ ...a }));
  if (override.levels && JSON.stringify(override.levels) !== JSON.stringify(defaults.levels)) out.levels = clone(override.levels);
  const aliases = Object.entries(override.aliases || {}).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(defaults.aliases?.[k]));
  if (aliases.length) out.aliases = Object.fromEntries(aliases.map(([k, v]) => [k, [...v]]));
  return out;
}

// One cell's state: the default entry, the effective entry, and whether the override changed it.
// What the override changes, in words: "1 question overridden", "2 questions overridden, areas changed" (R9-08).
export function overrideWords(override) {
  const k = Object.keys(override.questions).length;
  const parts = [k ? `${k} question${k === 1 ? '' : 's'} overridden` : '', override.areas ? 'areas changed' : '', override.levels ? 'levels changed' : '', override.aliases ? 'aliases changed' : ''].filter(Boolean);
  return parts.length ? parts.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : 'No override: the default map is in use.';
}

export function cellState(defaults, override, qid, area) {
  const def = (defaults.questions[qid] || []).find((e) => e.area === area) || null;
  const list = override.questions?.[qid];
  const eff = list ? list.find((e) => e.area === area) || null : def;
  const changed = Boolean(list) && !(def === null ? eff === null : sameEntry(def, eff));
  return { def, eff, changed };
}

// Set (or add) one cell: { weight, better }. Returns a new, tidied override.
export function setCell(override, defaults, qid, area, { weight, better }) {
  const next = clone(override);
  const list = (next.questions[qid] ?? clone(defaults.questions[qid] || []));
  const entry = { area, weight: Math.round(Number(weight) * 100) / 100, better };
  checkEntries([entry], qid, new Set(mergeMapping(defaults, next).areas.map((a) => a.id)));
  const i = list.findIndex((e) => e.area === area);
  if (i >= 0) list[i] = entry; else list.push(entry);
  next.questions[qid] = list;
  return tidyOverride(next, defaults);
}
// Remove one cell (the question no longer feeds that area).
export function removeCell(override, defaults, qid, area) {
  const next = clone(override);
  next.questions[qid] = (next.questions[qid] ?? clone(defaults.questions[qid] || [])).filter((e) => e.area !== area);
  return tidyOverride(next, defaults);
}
// Put one cell back to its default (present with its default values, or absent).
export function resetCell(override, defaults, qid, area) {
  if (!override.questions?.[qid]) return tidyOverride(override, defaults);
  const def = (defaults.questions[qid] || []).find((e) => e.area === area);
  const next = clone(override);
  const list = next.questions[qid].filter((e) => e.area !== area);
  if (def) {
    const at = defaults.questions[qid].indexOf(def);
    list.splice(Math.min(at, list.length), 0, { ...def });
  }
  next.questions[qid] = list;
  return tidyOverride(next, defaults);
}

// An answer as 0 (fine) to 1 (furthest from fine), for one direction. Numbers and scales use the question's typical
// range when it has one (inside it counts as fine), else its whole range. Yes counts as high; a choice is high when it
// is the most favourable option (sample-profiles' CHOICE_ORDER, else the first option listed).
export function concern(q, value, better) {
  if (value === undefined || value === null || value === '') return null;
  let x;
  if (q.type === 'boolean') x = value === true || value === 'yes' ? 1 : 0;
  else if (q.type === 'choice') {
    const order = CHOICE_ORDER[q.id] || (q.options || []).map((o) => o.value).reverse();
    const i = order.indexOf(value);
    if (i < 0 || order.length < 2) return null;
    x = i / (order.length - 1);
  } else {
    const v = Number(value), lo = Number(q.min), hi = Number(q.max);
    if (!Number.isFinite(v) || !(hi > lo)) return null;
    const t = q.typical;
    if (t && better === 'high' && t.min > lo) return Math.min(1, Math.max(0, (t.min - v) / (t.min - lo)));
    if (t && better === 'low' && t.max < hi) return Math.min(1, Math.max(0, (v - t.max) / (hi - t.max)));
    x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  }
  return better === 'high' ? 1 - x : x;
}

// Per-area scores (0 fine to 1 problem): the weighted mean of each feeding question's concern. Areas no answered
// question feeds have no score (null).
export function areaScores(map, questions, answers) {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const sum = {}, weight = {};
  for (const [qid, list] of Object.entries(map.questions)) {
    const q = byId.get(qid);
    if (!q) continue;
    for (const e of list) {
      const c = concern(q, answers[qid], e.better);
      if (c === null || !(e.weight > 0)) continue;
      sum[e.area] = (sum[e.area] || 0) + c * e.weight;
      weight[e.area] = (weight[e.area] || 0) + e.weight;
    }
  }
  return Object.fromEntries(map.areas.map((a) => [a.id, weight[a.id] ? Math.round((sum[a.id] / weight[a.id]) * 1000) / 1000 : null]));
}
export const levelFor = (levels, score) => (score === null ? null : levels.find((l) => score <= l.max) || levels[levels.length - 1]);

// A group id in words: "upper_body" -> "Upper body"; "organ" -> "Organs" (R8-06: headings read as words, not code).
const GROUP_NAMES = { head: 'Head', upper_body: 'Upper body', lower_body: 'Lower body', torso: 'Torso', organ: 'Organs' };
export const groupName = (g) => GROUP_NAMES[g] || (String(g).charAt(0).toUpperCase() + String(g).slice(1)).replace(/_/g, ' ');
// A question id in words for screen reader names: "sleep_hours" -> "Sleep hours".
export const questionName = (qid) => (String(qid).charAt(0).toUpperCase() + String(qid).slice(1)).replace(/_/g, ' ');
// A matrix cell's screen reader name: "Sleep hours to Brain, weight 0.6, higher is better", or "..., no link".
export function cellLabel(qid, areaLabel, entry, changed = false, def = null) {
  const base = `${questionName(qid)} to ${areaLabel}`;
  const what = entry ? `${base}, weight ${entry.weight}, ${entry.better === 'high' ? 'higher' : 'lower'} is better` : `${base}, no link`;
  return what + (changed ? (def ? (entry ? ', overridden' : ', removed by override') : ', added by override') : '');
}

// Columns in group order: each group's areas together, groups in the order they first appear.
export function groupedAreas(areas) {
  const groups = [];
  for (const a of areas) {
    let g = groups.find((x) => x.name === a.group);
    if (!g) groups.push(g = { name: a.group, areas: [] });
    g.areas.push(a);
  }
  return groups;
}

// ---------------------------------------------------------------------------------------------------------------
// Storage. This browser: one key, the override JSON only, every access guarded. Drive: the app data folder only.

export function readLocal(storage) {
  try { const s = storage?.getItem(MAPPING_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
export function writeLocal(storage, override) {
  try { storage?.setItem(MAPPING_KEY, JSON.stringify(override)); return true; } catch { return false; }
}

// A Drive app data helper with drive.appdata alone (no drive.file, no Sheets): G17's session and app data module,
// every address checked by the site first. grant() must run from a click.
export function createMappingDrive({ clientId = driveClientId, env = {} } = {}) {
  const session = createSession({ clientId, scopes: { appdata: DRIVE_SCOPE }, hosts: ['www.googleapis.com'], env });
  const data = createAppData({ has: (n) => session.has(n), fetch: (url, init) => { assertApiUrl(url); return session.fetch(url, init); } });
  return {
    session,
    async connect() { if (!session.has('appdata')) await session.grant(['appdata']); },
    save: (override) => data.write(DRIVE_FILE, override),
    load: () => data.read(DRIVE_FILE),
    signOut: () => session.signOut(),
  };
}

// One Drive action from a click (Save or Load). Safari opens Google's window only from the tap itself, so
// drive.connect() (G17 grant, then GIS requestAccessToken) is called before anything is awaited; GIS is loaded at page
// load. Returns a promise of true when the action finished. say() gets a plain message for each outcome.
export function driveAction(drive, fn, say) {
  const asked = drive.connect();
  say('Waiting for Google...');
  return asked.then(() => fn(drive)).then(() => true, (err) => {
    const m = String(err?.message || '');
    say(err?.reason === 'popup_blocked' ? 'Google\'s window was blocked. Tap the same button again to open it. Your override is still kept in this browser.'
      : err?.reason === 'popup_closed' || err?.reason === 'cancelled' ? 'Google sign-in was cancelled. Your override is still kept in this browser.'
        : /Identity Services is not loaded/.test(m) ? 'Google sign-in has not loaded. Check the connection, then tap again. Your override is still kept in this browser.'
          : `Google Drive: ${m ? m.slice(0, 200) : 'the request did not complete'}. Your override is still kept in this browser.`);
    return false;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The page.

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'className') e.className = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
  return e;
}
const fmt = (n) => (n === null ? 'no data' : n.toFixed(2));
const arrow = (better) => (better === 'high' ? '↑' : '↓');

async function start(root) {
  const $ = (id) => document.getElementById(id);
  const status = $('map-status');
  const say = (msg) => { status.textContent = msg; };
  const [questionsDoc, mapDoc] = await Promise.all([
    fetch(QUESTIONS_URL).then((r) => r.json()),
    fetch(BODY_MAP_URL).then((r) => r.json()),
  ]);
  const questions = questionsDoc.questions;
  const defaults = validateMap(mapDoc, questions);
  const byQ = new Map(questions.map((q) => [q.id, q]));
  const live = location.origin === liveOrigin && !new URLSearchParams(location.search).has('rehearsal');
  let storage = null;
  try { storage = globalThis.localStorage; } catch { storage = null; }
  let override = emptyOverride();
  let selected = null; // { qid, area }
  let drive = null;

  const saved = readLocal(storage);
  if (saved) {
    try { override = tidyOverride(validateOverride(saved, defaults, questions), defaults); }
    catch (err) { say(`The override kept in this browser could not be used (${err.message}) and was ignored.`); }
  }

  function commit(next, msg) {
    override = next;
    const kept = writeLocal(storage, override);
    render();
    if (msg) say(msg + (kept ? ' Kept in this browser.' : ' This browser could not keep it; download the JSON to keep it.'));
  }

  // The matrix: questions down, areas across, grouped. A grid with one Tab stop (roving tabindex): the arrow keys move
  // between cells, Home and End go to the row's ends (with Ctrl, the grid's), Enter or Space opens the cell's editor.
  // Empty cells are cells, not buttons, so a keyboard user tabs past the grid in one step (R8-07).
  let active = { r: 0, c: 0 };
  function renderMatrix() {
    const eff = mergeMapping(defaults, override);
    const groups = groupedAreas(eff.areas);
    const cols = groups.flatMap((g) => g.areas);
    active = { r: Math.min(active.r, questions.length - 1), c: Math.min(active.c, cols.length - 1) };
    const head1 = el('tr', {}, el('td', { className: 'corner' }), groups.map((g) => el('th', { scope: 'colgroup', colspan: g.areas.length, className: 'group', text: groupName(g.name) })));
    const head2 = el('tr', {}, el('th', { scope: 'col', className: 'qcol', text: 'Question' }), cols.map((a) => el('th', { scope: 'col', id: `col-${a.id}`, text: a.label })));
    const rows = questions.map((q, r) => el('tr', {},
      el('th', { scope: 'row', className: 'qcol' }, el('span', { className: 'qtext', text: q.text }), el('code', { text: q.id })),
      cols.map((a, c) => {
        const { def, eff: e, changed } = cellState(defaults, override, q.id, a.id);
        const isSel = selected && selected.qid === q.id && selected.area === a.id;
        return el('td', {
          className: ['cell', e ? '' : 'empty', changed ? 'ov' : '', isSel ? 'sel' : ''].filter(Boolean).join(' '),
          tabindex: r === active.r && c === active.c ? '0' : '-1',
          'aria-label': cellLabel(q.id, a.label, e, changed, def),
          'aria-selected': isSel ? 'true' : 'false',
          'data-r': r, 'data-c': c,
        }, e ? `${e.weight}${arrow(e.better)}` : (changed && def ? 'off' : ''));
      })));
    $('matrix').replaceChildren(el('thead', {}, head1, head2), el('tbody', {}, rows));
  }
  const cellAt = (r, c) => $('matrix').querySelector(`td[data-r="${r}"][data-c="${c}"]`);
  function moveTo(r, c) {
    const to = cellAt(r, c);
    if (!to) return;
    cellAt(active.r, active.c)?.setAttribute('tabindex', '-1');
    active = { r, c };
    to.setAttribute('tabindex', '0');
    to.focus();
  }
  function openCell(td) {
    const r = Number(td.dataset.r), c = Number(td.dataset.c);
    const cols = groupedAreas(mergeMapping(defaults, override).areas).flatMap((g) => g.areas);
    active = { r, c };
    select(questions[r].id, cols[c].id);
  }
  $('matrix').addEventListener('click', (ev) => { const td = ev.target.closest('td[data-r]'); if (td) openCell(td); });
  $('matrix').addEventListener('focusin', (ev) => {
    const td = ev.target.closest('td[data-r]');
    if (td && (Number(td.dataset.r) !== active.r || Number(td.dataset.c) !== active.c)) moveTo(Number(td.dataset.r), Number(td.dataset.c));
  });
  $('matrix').addEventListener('keydown', (ev) => {
    const td = ev.target.closest('td[data-r]');
    if (!td) return;
    const last = { r: questions.length - 1, c: mergeMapping(defaults, override).areas.length - 1 };
    const { r, c } = active;
    const to = {
      ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1],
      Home: ev.ctrlKey ? [0, 0] : [r, 0], End: ev.ctrlKey ? [last.r, last.c] : [r, last.c],
      PageUp: [Math.max(0, r - 5), c], PageDown: [Math.min(last.r, r + 5), c],
    }[ev.key];
    if (to) {
      ev.preventDefault();
      const [nr, nc] = to;
      if (nr >= 0 && nr <= last.r && nc >= 0 && nc <= last.c) moveTo(nr, nc);
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openCell(td);
    }
  });

  function renderAreas() {
    const eff = mergeMapping(defaults, override);
    $('by-area').replaceChildren(...groupedAreas(eff.areas).map((g) => el('section', { className: 'area-group' },
      el('h3', { text: groupName(g.name) }),
      ...g.areas.map((a) => {
        const feeds = questions.flatMap((q) => (eff.questions[q.id] || []).filter((e) => e.area === a.id).map((e) => ({ q, e })));
        return el('div', { className: 'area' }, el('h4', { text: a.label }),
          feeds.length ? el('ul', {}, feeds.map(({ q, e }) => el('li', { className: cellState(defaults, override, q.id, a.id).changed ? 'ov' : undefined },
            `${q.text} `, el('span', { className: 'w', text: `weight ${e.weight}, better ${e.better}` }))))
            : el('p', { className: 'hint', text: 'No question feeds this area.' }));
      }))));
  }

  function swatch(colour) { const s = el('span', { className: 'swatch', 'aria-hidden': 'true' }); s.style.backgroundColor = colour; return s; }
  function renderLevels() {
    const eff = mergeMapping(defaults, override);
    let lo = 0;
    $('levels').replaceChildren(el('caption', { text: override.levels ? 'Levels (overridden)' : 'Levels (default)' }),
      el('thead', {}, el('tr', {}, ['Level', 'Score from', 'Score up to', 'Colour'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, eff.levels.map((l) => { const r = el('tr', {}, el('th', { scope: 'row', text: l.label }), el('td', { text: lo.toFixed(2) }), el('td', { text: l.max.toFixed(2) }), el('td', {}, swatch(l.colour), ` ${l.colour}`)); lo = l.max; return r; })));
  }

  function renderTry() {
    const level = Number($('try-profile').value) || 4;
    const answers = profileAnswers(questions, level);
    const eff = mergeMapping(defaults, override);
    const before = areaScores(defaults, questions, answers), after = areaScores(eff, questions, answers);
    const cell = (levels, s) => { const l = levelFor(levels, s); return el('td', {}, l ? swatch(l.colour) : '', ` ${fmt(s)}${l ? ` ${l.label}` : ''}`); };
    $('try').replaceChildren(el('caption', { text: `Per-area scores for ${PROFILES[level - 1].label} (0 fine, 1 a problem)` }),
      el('thead', {}, el('tr', {}, ['Area', 'Default map', 'With your override', 'Change'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, eff.areas.map((a) => {
        const b = before[a.id] ?? null, f = after[a.id] ?? null;
        const d = b !== null && f !== null ? f - b : null;
        const moved = (b === null) !== (f === null) || (d !== null && Math.abs(d) >= 0.0005);
        return el('tr', { className: moved ? 'ov' : undefined }, el('th', { scope: 'row', text: a.label }),
          cell(defaults.levels, b), cell(eff.levels, f),
          el('td', { text: d === null ? (moved ? 'changed' : '') : (moved ? (d > 0 ? '+' : '') + d.toFixed(2) : 'same') }));
      })));
  }

  function renderEditor() {
    const ed = $('editor');
    if (!selected) { ed.hidden = true; return; }
    ed.hidden = false;
    const { qid, area } = selected;
    const eff = mergeMapping(defaults, override);
    const a = eff.areas.find((x) => x.id === area);
    const { def, eff: e, changed } = cellState(defaults, override, qid, area);
    $('ed-title').textContent = `${a ? a.label : area} from "${byQ.get(qid).text}"`;
    $('ed-default').textContent = def ? `Default: weight ${def.weight}, better ${def.better}.` : 'Default: not mapped.';
    $('ed-state').textContent = changed ? (e ? `Overridden: weight ${e.weight}, better ${e.better}.` : 'Overridden: removed.') : 'Using the default.';
    $('ed-weight').value = String((e || def)?.weight ?? 0.5);
    $('ed-better').value = (e || def)?.better ?? 'high';
    $('ed-remove').disabled = !e;
    $('ed-reset').disabled = !changed;
  }

  function renderDiff() {
    const n = Object.keys(override.questions).length + (override.areas ? 1 : 0) + (override.levels ? 1 : 0);
    $('diff').textContent = JSON.stringify(override, null, 2).replace(/\{\s+("area": [^,]+),\s+("weight": [^,]+),\s+("better": "\w+")\s+\}/g, '{ $1, $2, $3 }');
    $('diff-count').textContent = overrideWords(override);
    $('reset-all').disabled = !n;
  }

  let explorer;
  const effectiveMap = () => {
    const merged = mergeMapping(defaults,override);
    // The editor only accepts labels and groups. Restore each area's range on the 0 to 10 scale from the template (B18).
    merged.areas = merged.areas.map(a=>({...a,range:mapDoc.areas.find(x=>x.id===a.id)?.range}));
    return merged;
  };
  function render() { explorer?.update(effectiveMap()); renderMatrix(); renderAreas(); renderLevels(); renderTry(); renderEditor(); renderDiff(); }

  function select(qid, area) { selected = { qid, area }; render(); $('ed-said').textContent = ''; $('ed-weight').focus(); }
  // R9-08: after Apply, Remove or Reset the editor says what changed beside its buttons, in a status line that a
  // screen reader announces while focus stays on the button.
  function applied(msg) {
    const { eff } = cellState(defaults, override, selected.qid, selected.area);
    $('ed-said').textContent = `${msg} ${eff ? `Now weight ${eff.weight}, better ${eff.better}.` : 'Now not mapped.'} ${overrideWords(override)} Try it, below, shows the effect.`;
  }

  // Add an area to a question from the selects (the same as choosing an empty cell).
  $('add-q').replaceChildren(...questions.map((q) => el('option', { value: q.id, text: q.text })));
  const fillAreas = () => $('add-area').replaceChildren(...mergeMapping(defaults, override).areas.map((a) => el('option', { value: a.id, text: `${a.label} (${groupName(a.group)})` })));
  fillAreas();
  $('add-form').addEventListener('submit', (ev) => { ev.preventDefault(); select($('add-q').value, $('add-area').value); });
  $('try-profile').replaceChildren(...PROFILES.map((p) => el('option', { value: p.level, text: p.label, selected: p.level === 2 })));
  $('try-profile').addEventListener('change', renderTry);

  $('editor').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const w = Number($('ed-weight').value);
    if (!(w >= 0 && w <= 1)) { say('Weight must be a number from 0 to 1.'); return; }
    try { commit(setCell(override, defaults, selected.qid, selected.area, { weight: w, better: $('ed-better').value }), 'Cell updated.'); applied('Applied.'); }
    catch (err) { say(err.message); }
  });
  $('ed-remove').addEventListener('click', () => { commit(removeCell(override, defaults, selected.qid, selected.area), 'Cell removed.'); applied('Removed from this area.'); });
  $('ed-reset').addEventListener('click', () => { commit(resetCell(override, defaults, selected.qid, selected.area), 'Cell reset to default.'); applied('Reset to default.'); });
  function closeEditor() {
    const s = selected;
    selected = null;
    const cols = groupedAreas(mergeMapping(defaults, override).areas).flatMap((g) => g.areas);
    const r = questions.findIndex((q) => q.id === s?.qid), c = cols.findIndex((a) => a.id === s?.area);
    if (r >= 0 && c >= 0) active = { r, c };
    render();
    cellAt(active.r, active.c)?.focus();
  }
  $('ed-close').addEventListener('click', closeEditor);
  $('editor').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); closeEditor(); } });
  $('reset-all').addEventListener('click', () => { if (confirm('Reset every cell to the default map?')) commit(emptyOverride(), 'Everything reset to the default map.'); });

  // Files.
  $('download').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(override, null, 2) + '\n'], { type: 'application/json' }));
    const a = el('a', { href: url, download: DRIVE_FILE });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Downloaded ${DRIVE_FILE} (the override only).`);
  });
  $('import').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > 200000) { say('That file is too large for a mapping override.'); return; }
    try { const next = validateOverride(JSON.parse(await file.text()), defaults, questions); commit(tidyOverride(next, defaults), `Imported ${file.name}.`); fillAreas(); }
    catch (err) { say(`Not imported: ${err.message}`); }
  });

  // Google Drive, app data folder only.
  const where = $('drive-where');
  if (!live) {
    for (const id of ['drive-save', 'drive-load']) $(id).disabled = true;
    where.textContent = 'This is a rehearsal (not the live site), so nothing is sent to Google: your override is kept in this browser only (local storage). Download the JSON to keep a copy.';
  } else {
    where.textContent = `Saved to your own Google Drive, in this app's hidden app data folder, as ${DRIVE_FILE} (Google access: drive.appdata only). Until you save, your override is kept in this browser only.`;
  }
  // GIS is loaded now, at page load on the live site, so a click can ask for the token at once (Safari).
  if (live) loadGis().catch(() => { /* a click says Google sign-in has not loaded, and loads it again */ });
  function withDrive(fn) {
    drive ??= createMappingDrive();
    return driveAction(drive, fn, say).then((done) => {
      if (done) $('drive-out').disabled = false;
      else if (!globalThis.google?.accounts?.oauth2) loadGis().catch(() => {});
    });
  }
  $('drive-save').addEventListener('click', () => withDrive(async (d) => { await d.save(override); say(`Saved ${DRIVE_FILE} to your Google Drive app data folder (the override only).`); }));
  $('drive-load').addEventListener('click', () => withDrive(async (d) => {
    const got = await d.load();
    if (!got) { say(`No ${DRIVE_FILE} in your Google Drive app data folder yet.`); return; }
    try { commit(tidyOverride(validateOverride(got, defaults, questions), defaults), `Loaded ${DRIVE_FILE} from your Google Drive.`); fillAreas(); }
    catch (err) { say(`The file in Drive was not used: ${err.message}`); }
  }));
  $('drive-out').addEventListener('click', async () => { try { await drive?.signOut(); } catch { /* already gone */ } drive = null; $('drive-out').disabled = true; say('Signed out of Google on this page.'); });

  render();
  root.dataset.ready = 'true';
  // The editor remains usable even when the optional 3D view is unavailable.
  const host = $('twin-admin');
  if (host) import('./observatory.mjs').then(({mountObservatory})=>{
    explorer=mountObservatory(host,questions,effectiveMap(),select);
  }).catch(()=>{host.textContent='The graph could not open. The mapping table is available below.';});
  if (!status.textContent) say(saved ? 'Loaded your override from this browser.' : 'Showing the default map. Choose a cell to change it.');
}

if (typeof document !== 'undefined') {
  const root = document.getElementById('mapping');
  if (root) start(root).catch((err) => { const s = document.getElementById('map-status'); if (s) s.textContent = `The mapping could not be loaded: ${err.message}`; });
}
