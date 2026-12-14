// Where it hurts, saved to Drive (Dinis, 13 Dec 2026: "Yes pain is saved on the sheet (we can use multiple sheets in
// one file or multiple files) think of them as a distributed database"). One row per entry in the pains spreadsheet
// (store.mjs PAIN_COLUMNS): check_id, saved_at and entry stay clear, as response_id and saved_at do in the answers
// sheet; area, level and kind are enc2 cells made with the same data key and crypto.mjs encryptField the answers use,
// bound to the pains spreadsheet id, "<check_id>/<entry>" and the column name, so a cell moved to another row,
// column or file does not open. The answers sheet and its columns are not touched.
import { encryptField, decryptField, isEncrypted } from './crypto.mjs';

export const PAIN_KINDS = Object.freeze(['pain', 'stiff', 'weak']);
const FIELDS = ['area', 'level', 'kind'];
const ID = /^[a-zA-Z0-9_-]{1,256}$/;
// The seven old pair ids, from before each paired area became a left and a right one (B5, 14 Dec 2026). Entries saved
// under them stay readable (body-map.json "aliases" reads them as both sides); new entries are written with side ids
// only, since cleanPains is given the map's area ids. A test keeps this list equal to the map's aliases.
export const PAIR_IDS = Object.freeze(['shoulders', 'arms', 'elbows', 'wrists_hands', 'hips', 'knees', 'ankles_feet']);

// The entries a person can save: a known area, a whole level 0 to 10, a known kind; at most one per area and kind.
// kinds (optional, on save): { areaId: [kind, ...] } from body-map.json, so only the kinds that make sense for an area
// are written (R8-08, R10-07; review nit on 3bb2bb7). Entries read back are not held to it: older ones stay readable.
export function cleanPains(pains, areaIds, kinds = null) {
  const known = new Set(areaIds), out = [];
  for (const p of pains ?? []) {
    if (!known.has(p?.area) || !Number.isInteger(p.level) || p.level < 0 || p.level > 10 || !PAIN_KINDS.includes(p.kind) ||
        (kinds && Array.isArray(kinds[p.area]) && !kinds[p.area].includes(p.kind))) {
      throw Object.assign(Error('An entry for where it hurts is not valid.'), { code: 'invalid_pain' });
    }
    if (!out.some(o => o.area === p.area && o.kind === p.kind)) out.push({ area: p.area, level: p.level, kind: p.kind });
  }
  return out;
}

const ctx = (sheet, checkId, entry, field) => ({ sheet, responseId: checkId + '/' + entry, fieldId: 'pain_' + field });

export async function toPainRows(key, sheet, checkId, savedAt, pains) {
  if (!ID.test(checkId)) throw Object.assign(Error('check id'), { code: 'invalid_pain' });
  return Promise.all(pains.map(async (p, entry) => {
    const row = { check_id: checkId, saved_at: savedAt, entry: String(entry) };
    for (const f of FIELDS) row[f] = await encryptField(key, ctx(sheet, checkId, entry, f), p[f]);
    return row;
  }));
}

// Rows back to { checkId: [{ area, level, kind }] }, in entry order. Any clear or unopenable cell fails the read.
// Decrypted values are checked as cleanPains checks a new entry (a known area when areaIds is given, otherwise an
// area id's shape; a whole level 0 to 10; a known kind), so an unexpected value fails closed (review N1). An old pair
// id (PAIR_IDS) is accepted on read alongside the given area ids, so a sheet holding older entries still opens.
export async function fromPainRows(key, sheet, rows, areaIds) {
  const out = {}, known = areaIds && new Set([...areaIds, ...PAIR_IDS]);
  for (const r of rows) {
    const checkId = String(r.check_id ?? ''), entry = Number(r.entry);
    if (!ID.test(checkId) || !Number.isInteger(entry) || entry < 0) throw Object.assign(Error('pain row'), { code: 'invalid_record' });
    const p = { entry };
    for (const f of FIELDS) {
      if (!isEncrypted(r[f])) throw Object.assign(Error('pain cell'), { code: 'invalid_record' });
      p[f] = await decryptField(key, ctx(sheet, checkId, entry, f), r[f]);
    }
    if (typeof p.area !== 'string' || !(known ? known.has(p.area) : /^[a-z][a-z_]{0,39}$/.test(p.area)) ||
        !Number.isInteger(p.level) || p.level < 0 || p.level > 10 || !PAIN_KINDS.includes(p.kind)) {
      throw Object.assign(Error('pain value'), { code: 'invalid_record' });
    }
    (out[checkId] ||= []).push(p);
  }
  for (const id of Object.keys(out)) out[id] = out[id].sort((a, b) => a.entry - b.entry).map(({ area, level, kind }) => ({ area, level, kind }));
  return out;
}

const same = (a = [], b = []) => JSON.stringify(a) === JSON.stringify(b);

// Write a saved check's entries once, then read them back and check they match. A check with the same entries
// already saved writes nothing; one with different entries is a conflict, as for answers. No entries: nothing written.
export async function savePains(store, { checkId, savedAt, pains, areaIds, kinds = null }) {
  const clean = cleanPains(pains, areaIds, kinds);
  if (!store.key) throw Object.assign(Error('key'), { code: 'locked' });
  let sheet = await store.painSheetId(false);
  const before = sheet ? await fromPainRows(store.key, sheet, await store.readPainRows(sheet), areaIds) : {};
  if (before[checkId]) {
    if (!same(before[checkId], clean)) throw Object.assign(Error('conflict'), { code: 'conflict' });
    return { created: 0, pains: before[checkId] };
  }
  if (!clean.length) return { created: 0, pains: [] };
  sheet ||= await store.painSheetId(true);
  await store.appendPainRows(sheet, await toPainRows(store.key, sheet, checkId, savedAt, clean));
  const after = await fromPainRows(store.key, sheet, await store.readPainRows(sheet), areaIds);
  if (!same(after[checkId], clean)) throw Object.assign(Error('verify'), { code: 'invalid_record' });
  return { created: clean.length, pains: after[checkId] };
}

export async function listPains(store) {
  if (!store.key) return {};
  const sheet = await store.painSheetId(false);
  return sheet ? fromPainRows(store.key, sheet, await store.readPainRows(sheet)) : {};
}
