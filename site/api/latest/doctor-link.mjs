// The doctor view's link (Dinis's demo, step 6: "The doctor opens the same Digital Me and explores the history").
// The shared report's last line is https://health-check.template.sovereignweb.site/doctor/#d=<payload>. The payload is
// the answers the patient ticked, from that check and, by default, every earlier saved check (the same questions only),
// with each check's ratings for where it hurts (Dinis, 14 Dec 2026: "yes select all should include the saved checks
// since it is important for the doctor to have the history"). The link holds at most MAX_CHECKS checks and MAX_CHARS
// characters: when the history is longer, the most recent earlier checks that fit go with it (fitPayload says how many). It sits after #, which a browser never sends to any server. Pure functions, no DOM.
//
// Payload (compact JSON, short keys): { v: 1, c: [ { t: 'YYYY-MM-DD', a: { questionId: value }, p: [[area, level, kind]] } ] }
// oldest check first. From v0.9 (B18) p holds one rating per body area, and its kind is the band of the level
// (body-score.mjs bandFor: weak 0 to 2, stiff 3 to 6, pain 7 to 10), so a reader from before v0.9 still opens the link;
// a link made before v0.9 with several kinds for one area is read as one (foldPains: the highest
// level, the last on equal levels), its level as it was. Encoded as base64url in chunks of 16 joined by '.', so no run of 32 letters and digits reaches
// the report (shareSnapshot refuses anything that looks like a recovery phrase or key).

import { getConfig } from './site-config.mjs';
import { siteOrigin } from './site-origin.mjs';
import { PAIR_LABELS, bandFor, bandWord, foldPains } from './body-score.mjs';
import { textAnswerError, normaliseText } from './questionnaire.mjs';

// The site's own doctor view (config.origin, read when called, so configure() reaches it). Replaces v0.1's DOCTOR_URL
// constant, which was fixed at import to the template's origin.
export function doctorUrl() { return `${siteOrigin(getConfig())}/doctor/`; }
export const KINDS = ['pain', 'stiff', 'weak'];
// v0.6 raised the limits from 5 checks and 6000 characters, so a year of weekly checks fits in one link (about 500
// characters for a check with all 18 answers). A browser keeps a link this long; a link made by v0.5 still decodes.
export const MAX_CHECKS = 60, MAX_PAINS = 40, MAX_CHARS = 32000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toB64url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : '');
  }
  return out;
}
function fromB64url(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw Error('bad encoding');
  const bytes = [];
  for (let i = 0; i < s.length; i += 4) {
    const c = [0, 1, 2, 3].map(k => (i + k < s.length ? B64.indexOf(s[i + k]) : -1));
    const n = (c[0] << 18) | (c[1] << 12) | (Math.max(c[2], 0) << 6) | Math.max(c[3], 0);
    bytes.push((n >> 16) & 255);
    if (c[2] >= 0) bytes.push((n >> 8) & 255);
    if (c[3] >= 0) bytes.push(n & 255);
  }
  return new Uint8Array(bytes);
}

const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype;
const day = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };

function validValue(q, v) {
  if (q.type === 'boolean') return typeof v === 'boolean';
  // A text answer (v0.8): a tidied, non-empty string the question accepts. The doctor view shows it as text only.
  if (q.type === 'text') return typeof v === 'string' && v !== '' && normaliseText(v) === v && textAnswerError(q, v) === null;
  if (q.type === 'choice') return typeof v === 'string' && q.options.some(o => o.value === v);
  return typeof v === 'number' && Number.isFinite(v) && v >= q.min && v <= q.max;
}

// The payload, strictly: version 1, 1 to MAX_CHECKS checks with a real date, known question ids with in-range values,
// pains on known areas, level 0 to 10, kind pain, stiff or weak. Throws on anything else; returns a fresh copy, with
// each check's pains folded to one per area (foldPains) and each kind the band of its level (v0.9).
// An old pair code (map.aliases: knees, hips, ...) from a link made before left and right still decodes, unchanged:
// it says "Knees (both)" in words and colours both sides, as the patient rated it then.
export function validatePayload(data, questions, map) {
  const bad = why => { throw Error('Not a valid doctor link: ' + why + '.'); };
  if (!plain(data) || Object.keys(data).some(k => k !== 'v' && k !== 'c')) bad('shape');
  if (data.v !== 1) bad('version');
  if (!Array.isArray(data.c) || data.c.length < 1 || data.c.length > MAX_CHECKS) bad('number of checks');
  const byId = new Map(questions.map(q => [q.id, q]));
  const areas = new Set([...map.areas.map(a => a.id), ...Object.keys(map.aliases ?? {})]);
  return {
    v: 1,
    c: data.c.map(c => {
      if (!plain(c) || Object.keys(c).some(k => !['t', 'a', 'p'].includes(k))) bad('check shape');
      if (typeof c.t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(c.t) || day(c.t + 'T00:00:00Z') !== c.t) bad('date');
      if (!plain(c.a) || Object.keys(c.a).length > questions.length) bad('answers');
      const a = {};
      for (const [id, v] of Object.entries(c.a)) {
        const q = byId.get(id);
        if (!q) bad('unknown question');
        if (!validValue(q, v)) bad('value out of range');
        a[id] = v;
      }
      const p = c.p ?? [];
      if (!Array.isArray(p) || p.length > MAX_PAINS) bad('pains');
      for (const e of p) {
        if (!Array.isArray(e) || e.length !== 3 || !areas.has(e[0]) || !Number.isInteger(e[1]) || e[1] < 0 || e[1] > 10 ||
          !KINDS.includes(e[2])) bad('pain entry');
      }
      return { t: c.t, a, p: foldPains(p.map(([area, level, kind]) => ({ area, level, kind }))).map(e => [e.area, e.level, e.kind]) };
    }),
  };
}

// fitPayload(questions, rows, current, selected, painsById, { earlier, pains }): the selected check and the earlier
// ones (all of them, by default), oldest first, each with only the selected question ids and its own ratings for where
// it hurts. The patient can leave out the earlier checks (earlier: false) or where it hurts (pains: false).
// When the history does not fit in one link, the oldest earlier checks are left out until it does.
// A text answer (v0.8) goes only when its question is in selected, as any answer: the visit never ticks one for the
// person (Select all leaves text answers out). It goes in full, and counts towards MAX_CHARS as encoded.
// Returns { data, included, available, limited }: how many earlier checks the link holds, how many there were.
export function fitPayload(questions, rows, current, selected, painsById = {}, include = {}) {
  const withEarlier = include.earlier !== false, withPains = include.pains !== false;
  const ids = questions.filter(q => selected.has(q.id)).map(q => q.id);
  const at = rows.findIndex(r => r === current || (r.id && r.id === current.id));
  const pick = r => Object.fromEntries(ids.filter(id => r.answers?.[id] !== undefined && r.answers[id] !== null && r.answers[id] !== '')
    .map(id => [id, r.answers[id]]));
  // One rating per area (v0.9): older separate ratings folded (foldPains), the kind sent the band of the level.
  const painsOf = r => foldPains((withPains && r.id ? painsById[r.id] ?? [] : []).filter(e => e && (e.kind === undefined || KINDS.includes(e.kind))))
    .map(e => [e.area, e.level, bandFor(e.level)]).slice(0, MAX_PAINS);
  const entry = (r, t) => { const p = painsOf(r); return { t, a: pick(r), ...(p.length ? { p } : {}) }; };
  const history = (at > 0 ? rows.slice(0, at) : []).map(r => entry(r, day(r.savedAt)))
    .filter(x => x.t && (Object.keys(x.a).length || x.p));
  const now = entry(current, day(current.savedAt) ?? new Date().toISOString().slice(0, 10));
  let c = withEarlier ? history.slice(-(MAX_CHECKS - 1)) : [];
  // The oldest earlier checks are left out, one at a time, until the whole link fits.
  while (c.length && encodePayload({ v: 1, c: [...c, now] }).length > MAX_CHARS) c = c.slice(1);
  const data = { v: 1, c: [...c, now] };
  return { data, included: c.length, available: history.length, limited: withEarlier && c.length < history.length };
}
// buildPayload: the payload alone (fitPayload's data).
export function buildPayload(questions, rows, current, selected, painsById = {}, include = {}) {
  return fitPayload(questions, rows, current, selected, painsById, include).data;
}

export function encodePayload(data) {
  const raw = toB64url(new TextEncoder().encode(JSON.stringify(data)));
  return raw.match(/.{1,16}/g).join('.');
}

export function decodePayload(text, questions, map) {
  if (typeof text !== 'string' || text.length > MAX_CHARS) throw Error('Not a valid doctor link: too long.');
  let data;
  try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromB64url(text.replace(/\./g, '')))); }
  catch { throw Error('Not a valid doctor link: unreadable.'); }
  return validatePayload(data, questions, map);
}

// The link for the report: the doctor page with the payload after #d=.
export function doctorLink(data, base = doctorUrl()) {
  const enc = encodePayload(data);
  if (enc.length > MAX_CHARS) throw Error('Too much to share in one link. Choose fewer answers.');
  return base + '#d=' + enc;
}

// The payload from a location hash ('#d=...'), or null when there is none.
export function fromHash(hash) {
  const m = /^#d=([A-Za-z0-9_.-]+)$/.exec(hash || '');
  return m ? m[1] : null;
}

// The body areas' labels, as in site/data/body-map.json (a test keeps them equal), so the visit can describe and
// check the link without a network request.
export const AREA_LABELS = {
  head: 'Head', brain: 'Brain', neck: 'Neck', left_shoulder: 'Left shoulder', right_shoulder: 'Right shoulder', chest: 'Chest',
  heart: 'Heart', lungs: 'Lungs', stomach: 'Stomach', liver: 'Liver', kidneys: 'Kidneys', upper_back: 'Upper back',
  lower_back: 'Lower back', left_arm: 'Left arm', right_arm: 'Right arm', left_elbow: 'Left elbow', right_elbow: 'Right elbow',
  left_wrist_hand: 'Left wrist and hand', right_wrist_hand: 'Right wrist and hand', left_hip: 'Left hip', right_hip: 'Right hip',
  left_knee: 'Left knee', right_knee: 'Right knee', left_ankle_foot: 'Left ankle and foot', right_ankle_foot: 'Right ankle and foot',
};
// The old pair codes, each standing for both sides (as body-map.json "aliases"; a test keeps them equal).
const PAIRS = {
  shoulders: ['left_shoulder', 'right_shoulder'], arms: ['left_arm', 'right_arm'], elbows: ['left_elbow', 'right_elbow'],
  wrists_hands: ['left_wrist_hand', 'right_wrist_hand'], hips: ['left_hip', 'right_hip'], knees: ['left_knee', 'right_knee'],
  ankles_feet: ['left_ankle_foot', 'right_ankle_foot'],
};
export const AREA_MAP = { areas: Object.keys(AREA_LABELS).map(id => ({ id, label: AREA_LABELS[id] })), aliases: PAIRS };
// A rating in words (v0.9): "Lower back 8 of 10 (pain)", the band named from the level.
export const ratingWords = (areaText, level) => areaText + ' ' + level + ' of 10 (' + bandWord(level, { lower: true }) + ')';
const longDate = t => new Date(t + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const plural = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');

const areaWords = labels => id => labels[id] ?? (id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' '));
const painList = (p, label) => p.map(([area, level]) => ratingWords(label(area), level)).join(', ');

// Each earlier check the payload carries (every check but the last, oldest first), for the review screen to list in
// full (review HC71-1): { t, date (long form), answers: [[questionId, value]], pains: ['Lower back 8 of 10 (pain)', ...] }, with
// the same area words as the current check. labels: area id to its label, as describePayload's.
export function earlierChecks(data, labels = { ...AREA_LABELS, ...PAIR_LABELS }) {
  const label = areaWords(labels);
  return data.c.slice(0, -1).map(c => ({ t: c.t, date: longDate(c.t), answers: Object.entries(c.a),
    pains: (c.p ?? []).map(([area, level]) => ratingWords(label(area), level)) }));
}

// What the "Open in Digital Me" link carries, in plain words, from the payload itself (the review screen and the
// rehearsal's reader copy show it, since the link's data is encoded). labels: area id to its label (body-map.json).
// Every earlier check is named with its date, how many answers it carries and each rating for where it hurts, with the
// same words as this check's (review HC71-1); the review screen lists each earlier check's answers too (earlierChecks).
export function describePayload(data, labels = { ...AREA_LABELS, ...PAIR_LABELS }) {
  const cur = data.c.at(-1), earlier = data.c.slice(0, -1);
  const label = areaWords(labels);
  const hurts = c => c.p?.length ? 'where it hurts: ' + painList(c.p, label) : 'nothing about where it hurts';
  const now = 'your ' + plural(Object.keys(cur.a).length, 'ticked answer') + ' from this check (' + longDate(cur.t) + ') and ' + hurts(cur);
  const past = earlier.length ? 'from your ' + plural(earlier.length, 'earlier check') + ', the same questions: ' +
    earlier.map(c => longDate(c.t) + ' (' + plural(Object.keys(c.a).length, 'answer') + '; ' + hurts(c) + ')').join('; ') : 'no earlier checks';
  return 'The "Open in Digital Me" link carries ' + now + '; ' + past + '. Nothing else.';
}
