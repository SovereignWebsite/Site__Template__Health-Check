// Where a person's answers live. One interface, two back ends:
//
//   signIn()            -> { email, name, picture }   one consent: who you are and Drive (openid email profile,
//                       drive.appdata, drive.file), so the first Save needs no second pop-up (Dinis, 13 Dec 2026)
//   grantDrive()        sets up Drive with the access sign-in granted; asks Google only when it is not held yet (after
//                       an automatic sign-in, or when Drive was declined); call it from a user action, such as Save
//   signOut()
//   keyOwner            what the wrapped key is bound to: the Google account's sub, or "demo"
//   sheetId             what each encrypted cell is bound to: the spreadsheet id, or "demo"
//   useKey(cryptoKey)   the person's unwrapped user key, kept in memory only
//   saveResponse(resp)  resp = { id, savedAt, label, answers: { <question id>: value } }
//   listResponses()     -> [resp], confidential answers decrypted when the key is in memory
//   inspectStorage()    the stored table and file names, without unlocking answers or returning key material
//   saveKey(blob)       the WRAPPED user key (from crypto.mjs), never the clear key (the original check and demo)
//   loadKey()           -> blob or null
//   GoogleStore only, for the Google visit (no passphrase): loadDataKey() -> non-extractable key or null,
//   saveDataKey(record) writes the data key record once, retireWrappedKey() removes the older wrapped key after migration
//   loadDataKeyBytes() -> the data key's 32 bytes, only for a grant to an agent (B6; config.agentAccess true only);
//   readGrants / writeGrants / grantsExist (B6; with agent access off the file is read and replaced, never made)
//   openSheet(name, questions, { title, typedScore })  a further encrypted spreadsheet beside the answers, under the same
//                       sign-in and the same key (B13; typedScore, v0.8: typed results, typed-score.mjs):
//                       -> { name, file, title, questions, typedScore, find(), save(resp), append([resp]),
//                       list(), remove(ids), reopen(), former() } (append: several rows in one request, B14;
//                       reopen and former: follow a pointer changed by another tab, review HC56-2)
//
// DemoStore is an in-memory twin of what GoogleStore will write: a spreadsheet (a header row, then one row per
// response) and the Drive app data folder (named files). It uses no browser storage of any kind: everything lives
// in this page's memory and is gone when the page is closed or reloaded.
//
// GoogleStore writes the same sheet and app data files to the person's own Google account, through the vendored G17
// library (below). It throws "not configured" while config.clientId is empty.
//
// Every error here is a StoreError with a short `code` (and, for an answer from Google, its HTTP `status`).

import { formatting } from './sheet-format.mjs';
import { validateAnswers, normaliseText, TEXT_MAX } from './questionnaire.mjs';
import { encryptField, sealField, decryptField, isEncrypted, importDataKey, fromBase64, SEALED_CELL_PREFIX, TYPED_CELL, LONG_CELL } from './crypto.mjs';
import { checkTypedScore, typedAnswersOk } from './typed-score.mjs';
import { checkPersonKeysRecord } from './person-keys.mjs';
import { createSession, createIdentity, createAppData, createSheets, GoogleApiError as G17Error, VERSION as G17_VERSION } from './g17/v0.11.0/index.mjs';

const DRIVE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
// The only five scopes this site may ever hold.
export const SCOPES = Object.freeze(['openid', 'email', 'profile', DRIVE_APPDATA, DRIVE_FILE]);
// Who you are.
export const IDENTITY_SCOPES = Object.freeze(['openid', 'email', 'profile']);
// The app data folder and the files this app makes.
export const DRIVE_SCOPES = Object.freeze([DRIVE_APPDATA, DRIVE_FILE]);
// Asked for at sign-in, in one consent (Dinis, 13 Dec 2026 ~10:44Z: "let's just ask what is needed once"): who you
// are and Drive, exactly the five scopes above and no other.
export const SIGN_IN_SCOPES = Object.freeze([...IDENTITY_SCOPES, ...DRIVE_SCOPES]);
// The only hosts the access token is ever sent to.
export const API_HOSTS = Object.freeze(['www.googleapis.com', 'sheets.googleapis.com']);
export const NOT_CONFIGURED = "not configured: needs the site's own OAuth client";

export class StoreError extends Error {
  constructor(message, { code = 'store_error', status } = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}
// An error answer from a Google API: keeps the HTTP status and Google's own message.
export class GoogleApiError extends StoreError {
  constructor(status, googleMessage, path) {
    super(`Google answered ${status} for ${path}${googleMessage ? `: ${googleMessage}` : ''}`, { code: 'google_api', status });
    this.name = 'GoogleApiError';
    this.googleMessage = googleMessage || '';
    this.path = path;
  }
}

// Google may name the email and profile scopes by their long form in a token response.
const SCOPE_ALIASES = Object.freeze({
  'https://www.googleapis.com/auth/userinfo.email': 'email',
  'https://www.googleapis.com/auth/userinfo.profile': 'profile',
});
const DRIVE_NAMES = Object.freeze({ [DRIVE_APPDATA]: 'the app data folder (drive.appdata)', [DRIVE_FILE]: 'files this app makes (drive.file)' });

// Check the scopes a token response says were granted. Refuses any scope beyond the five allowed, and any scope that
// was asked for but not granted. Returns the granted scopes, in their short names.
export function checkGrantedScopes(granted, needed) {
  const list = String(granted || '').split(/\s+/).filter(Boolean).map((x) => SCOPE_ALIASES[x] || x);
  const extra = list.filter((x) => !SCOPES.includes(x));
  if (extra.length) throw new StoreError(`Google granted more than this site may hold (${extra.join(', ')}); the token was refused`, { code: 'scope_refused' });
  const missing = needed.filter((x) => !list.includes(x));
  if (missing.length) {
    const named = missing.map((x) => DRIVE_NAMES[x] || x).join(' and ');
    throw new StoreError(`Google did not grant access to ${named}. Nothing was saved. Please try again and allow it on Google's consent screen.`, { code: 'scope_missing' });
  }
  return [...new Set(list)];
}

// Refuse any address the token must not go to: only https on the two Google API hosts, no port, no user info.
export function assertApiUrl(url) {
  let u;
  try { u = new URL(url); } catch { throw new StoreError('not a valid address for a Google API call', { code: 'host_refused' }); }
  if (u.protocol !== 'https:' || !API_HOSTS.includes(u.hostname) || u.port !== '' || u.username !== '' || u.password !== '') {
    throw new StoreError(`the access token is only sent to ${API_HOSTS.map((h) => `https://${h}`).join(' and ')}; refused ${u.origin}`, { code: 'host_refused' });
  }
  return u;
}

// The one place the access token is sent. fetchImpl is for tests.
export async function googleFetch(token, url, init = {}, fetchImpl = globalThis.fetch) {
  const u = assertApiUrl(url);
  if (!token) throw new StoreError('sign in first', { code: 'not_signed_in' });
  const r = await fetchImpl(u.href, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  const type = r.headers.get('content-type') || '';
  if (!r.ok) {
    let message = '';
    try { if (type.includes('json')) message = (await r.json())?.error?.message || ''; else message = (await r.text()).slice(0, 200); } catch { /* no body */ }
    throw new GoogleApiError(r.status, message, u.pathname);
  }
  return type.includes('json') ? r.json() : r.text();
}
// App data names, per site. Several sites may share one Google sign-in client, and so one Drive app data folder, each
// keeping its own data (Dinis, 13 Dec 2026: one Google sign-in across the health sites): config.storePrefix names a
// site's files. The default is the health check's, so its names are unchanged.
export const STORE_PREFIX = 'health-check';
export function storeFiles(prefix = STORE_PREFIX) {
  // A last segment "data" or "pains" would make one site's names another's: prefix P-data has the key file
  // P-data-key.json, which is site P's data key; P-pains has P-pains-config.json, site P's pains pointer (review M1).
  if (typeof prefix !== 'string' || prefix.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(prefix) || /(?:^|-)(?:data|pains)$/.test(prefix)) {
    throw new StoreError('the store prefix must be lower case letters, digits and single hyphens, at most 40, not ending in data or pains', { code: 'configuration' });
  }
  // questions (v0.4, B10): the person's own questions and changes (question-overrides.mjs), <prefix>.questions.json. A
  // prefix has no dot, so no other prefix's name, and no sheet pointer (<prefix>.sheet.<name>.json), can equal it.
  // personKeys and devices (v0.4, B2): the person's key pairs (person-keys.mjs), written once, and their device list
  // (device-key.mjs), replaced as the questions file is. Dotted like it, so no other prefix's name can equal them.
  return Object.freeze({ key: `${prefix}-key.json`, dataKey: `${prefix}-data-key.json`, config: `${prefix}-config.json`, painConfig: `${prefix}-pains-config.json`,
    questions: `${prefix}.questions.json`, personKeys: `${prefix}.person-keys.json`, devices: `${prefix}.devices.json`,
    // grants (v0.4, B6): the person's list of agents given the data key (agent-grants.mjs), replaced as the device list is.
    grants: `${prefix}.grants.json` });
}
const DEFAULT_FILES = storeFiles();
export const KEY_FILE = DEFAULT_FILES.key;
// The Google visit's data key record (crypto.mjs createDataKey): the clear key, kept only in Drive app data.
export const DATA_KEY_FILE = DEFAULT_FILES.dataKey;
export const CONFIG_FILE = DEFAULT_FILES.config;
export const SHEET_TAB = 'responses';
export const FIXED_COLUMNS = Object.freeze(['response_id', 'saved_at', 'label']);
// Where it hurts (Dinis, 13 Dec 2026: "Yes pain is saved on the sheet ... think of them as a distributed database"):
// a second spreadsheet made by this app, its pointer in app data, one row per entry. The answers sheet is unchanged.
// G17 makes one tab ("data") per spreadsheet, so the entries live in their own file rather than a second tab.
export const PAIN_CONFIG_FILE = DEFAULT_FILES.painConfig;
export const PAIN_TITLE = 'Health check pains';
export const ANSWERS_TITLE = 'Health check responses';
// The titles this store gives the spreadsheets it makes (v0.5; data/storage.json lists them, and a test holds the two
// together): the answers (config.spreadsheetTitle), the pains (config.painTitle) and a further sheet (sheetTitle).
export const answersTitle = (config) => config?.spreadsheetTitle || ANSWERS_TITLE;
export const painsTitle = (config) => config?.painTitle || PAIN_TITLE;
export const PAIN_COLUMNS = Object.freeze(['check_id', 'saved_at', 'entry', 'area', 'level', 'kind']);

export const headerRow = (questions) => [...FIXED_COLUMNS, ...questions.map((q) => q.id)];

// Further sheets (B13, openSheet(); asked for by the My Knee Score site, 14 Dec 2026): one sign-in, several
// spreadsheets. A site keeps, say, a profile (which knee, age, sex) beside its answers: the same session, the same scopes (drive.file makes
// the spreadsheet, drive.appdata holds its pointer), the same key, so no second consent. Columns: FIXED_COLUMNS, then
// the sheet's own question ids; every answer an enc3 cell (an empty one too, padded; crypto.mjs sealField) bound to that
// spreadsheet's id, the row id, the question id and the row's saved_at. Rows written as enc2 before still read.
// A name is a short lower-case slug. Its pointer in app data is "<prefix>.sheet.<name>.json": a prefix and a name hold
// no dot, and every other app data name has none before ".json", so no prefix and no name can make another site's
// file, or another sheet's (review M1's rule, kept by construction). The built-in names are refused all the same.
export const SHEET_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const RESERVED_SHEET_NAMES = Object.freeze(['responses', 'answers', 'pains', 'data', 'key', 'data-key', 'config', 'pains-config', 'sheet']);
const COLUMN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/; // G17's column rule, without spaces
export function checkSheetName(name) {
  if (typeof name !== 'string' || name.length > 32 || !SHEET_NAME.test(name) || RESERVED_SHEET_NAMES.includes(name)) {
    throw new StoreError(`a sheet name must be lower case letters, digits and single hyphens, at most 32, starting with a letter, and not one of ${RESERVED_SHEET_NAMES.join(', ')}`, { code: 'configuration' });
  }
  return name;
}
export function sheetFile(name, prefix = STORE_PREFIX) {
  storeFiles(prefix);
  return `${prefix}.sheet.${checkSheetName(name)}.json`;
}
// The sheet's questions, checked and copied: at least one, distinct ids G17 accepts as columns, none a fixed column.
export function sheetQuestions(questions) {
  const bad = (why) => { throw new StoreError(`the sheet's questions ${why}`, { code: 'configuration' }); };
  if (!Array.isArray(questions) || !questions.length || questions.length > 200) bad('must be a list of 1 to 200');
  const ids = new Set();
  for (const q of questions) {
    if (!q || typeof q.id !== 'string' || !COLUMN_ID.test(q.id) || typeof q.type !== 'string') bad('each need an id (letters, digits, _ or -) and a type');
    if (ids.has(q.id) || FIXED_COLUMNS.includes(q.id) || q.id === '_row') bad(`may not repeat or reuse a fixed column: ${q.id}`);
    // A text question (v0.8): maxLength, when given, a whole number from 1 to TEXT_MAX.
    if (q.type === 'text' && q.maxLength !== undefined && (!Number.isInteger(q.maxLength) || q.maxLength < 1 || q.maxLength > TEXT_MAX)) bad(`have a text question whose maxLength is not 1 to ${TEXT_MAX}: ${q.id}`);
    ids.add(q.id);
  }
  return Object.freeze(questions.map((q) => Object.freeze({ ...q })));
}
export function sheetTitle(name, title, config) {
  const t = title ?? `${config?.productName || 'Health check'} ${name}`;
  if (typeof t !== 'string' || !t.trim() || t.length > 100) throw new StoreError('a sheet title must be 1 to 100 characters', { code: 'configuration' });
  return t;
}
// A row for a further sheet, the one check store.mjs and drive-store.mjs (driveStore.sheet) share (review HC53-4): an
// id, an ISO time, a label of at most 120 characters that meets labelRule (null: any; drive-store passes its own),
// and an answer key for every one of the sheet's questions and no other. Each answer must be valid for its question
// (questionnaire.mjs validateAnswers); a question with optional: true may be left empty (null, undefined or '').
// typedScore (v0.8, typed-score.mjs, checked by checkTypedScore): the answers may instead be a typed score, sealed in
// the first question's cell, with every other answer empty; never both.
const emptyAnswer = (v) => v === undefined || v === null || v === '';
export function sheetRowOk(questions, item, labelRule = null, typedScore = null) {
  return Boolean(validId(item?.id) && typeof item.savedAt === 'string' && Number.isFinite(Date.parse(item.savedAt)) &&
    typeof item.label === 'string' && item.label.length <= 120 && (labelRule === null || labelRule.test(item.label)) &&
    item.answers && typeof item.answers === 'object' && !Array.isArray(item.answers) &&
    Object.keys(item.answers).length === questions.length && questions.every((q) => Object.hasOwn(item.answers, q.id)) &&
    (validateAnswers(questions.filter((q) => !q.optional || !emptyAnswer(item.answers[q.id])), item.answers).ok ||
      (typedScore !== null && typedAnswersOk(questions, typedScore, item.answers, item.savedAt))));
}
function checkSheetRow(questions, resp, typedScore = null) {
  if (!sheetRowOk(questions, resp, null, typedScore)) {
    throw new StoreError('a row needs an id, a saved time, a label of at most 120 characters and a valid answer to every one of this sheet\'s questions (an optional one may be empty)', { code: 'invalid_response' });
  }
}
// Several rows for one append: 1 to 500, distinct ids, each a valid row.
function checkSheetRows(questions, resps, typedScore = null) {
  if (!Array.isArray(resps) || !resps.length || resps.length > 500 || new Set(resps.map((r) => r?.id)).size !== resps.length) {
    throw new StoreError('an append takes 1 to 500 rows with distinct ids', { code: 'invalid_response' });
  }
  for (const resp of resps) checkSheetRow(questions, resp, typedScore);
}
// A sheet's typed score declaration (v0.8), checked, or null when the site gives none.
function sheetTypedScore(typedScore, questions) {
  if (typedScore === undefined || typedScore === null) return null;
  try { return checkTypedScore(typedScore, questions); }
  catch (err) { throw new StoreError(err.message, { code: 'configuration' }); }
}
// Every answer in a further sheet is encrypted; a clear cell is a changed record.
// A further sheet's row (review HC58-1): every question cell must be an enc3 cell, which binds saved_at and hides
// empty answers. A blank or an enc2 cell there is refused: it would carry no saved_at binding. The main sheet keeps
// enc2 (fromRow); only further sheets come here.
function sealedRow(questions, header, row) {
  if (!validId(String(row[header.indexOf('response_id')] ?? ''))) invalidRecord();
  for (const q of questions) {
    const cell = row[header.indexOf(q.id)];
    if (typeof cell !== 'string' || !cell.startsWith(SEALED_CELL_PREFIX)) invalidRecord();
  }
}
// Reading a further sheet: a row that is not sealed this way (written before enc3, or edited in Drive) is left out
// and its id listed in the result's skipped, so one such row does not hide the rest; a sealed row that fails to open
// still fails the read (tampering).
function readSealed(questions, header, rows, open) {
  const out = [], skipped = [];
  return (async () => {
    for (const cells of rows) {
      try { sealedRow(questions, header, cells); }
      catch { skipped.push(String(cells[header.indexOf('response_id')] ?? '')); continue; }
      out.push(await open(cells));
    }
    return Object.defineProperty(out, 'skipped', { value: skipped }); // not enumerable: the list reads as before
  })();
}

// One response to one sheet row. Confidential answers become ciphertext cells, bound to the sheet, the response id
// and the question id; the rest stay clear.
// sealed (a further sheet: openSheet, B13 and B14's entry log; review HC54-3 and HC54-4): every cell, an empty answer
// too, is an enc3 cell (crypto.mjs sealField), padded to a fixed bucket and bound to the row's saved_at as well.
// A text answer (v0.8, questionnaire.mjs type 'text') is never written in clear: in the main sheet it is always an enc2
// cell, padded (crypto.mjs padJson), an empty one too (as null), whatever q.confidential says; it is tidied first
// (normaliseText), so the cell holds exactly the string that reads back.
// carrier (v0.8, a further sheet that takes typed scores): the id of the question whose cell may hold a typed score;
// that cell is padded to TYPED_CELL bytes in every row (crypto.mjs sealField least), answered or typed alike, a text
// question there too. Every other text answer, an empty one too, is padded to exactly LONG_CELL bytes, enc2 or enc3
// (review HC74-1). resp.longCells (v0.8, a further sheet only): the ids of other cells of this row that hold a text
// value, padded the same way; the entry log names its value and previous cells so for an answer to a text question.
export async function toRow(questions, resp, key, sheet, { encryptAll = false, sealed = false, carrier = null } = {}) {
  const cells = [resp.id, resp.savedAt, resp.label || ''];
  if (sealed && !key) throw new StoreError('the data key is needed first', { code: 'key_needed' });
  const long = new Set(sealed && Array.isArray(resp.longCells) ? resp.longCells : []);
  for (const q of questions) {
    let v = resp.answers?.[q.id];
    if (q.type === 'text' && typeof v === 'string') v = normaliseText(v);
    if (q.type === 'text' && !sealed) {
      if (!key) throw new StoreError('a text answer needs the user key: unlock or create it first', { code: 'key_needed' });
      cells.push(await encryptField(key, { sheet, responseId: String(resp.id), fieldId: q.id }, v === undefined || v === '' ? null : v, { pad: true }));
      continue;
    }
    if (sealed) {
      const value = v === undefined || v === '' ? null : v;
      cells.push(await sealField(key, { sheet, responseId: String(resp.id), fieldId: q.id, savedAt: String(resp.savedAt) }, value,
        { least: q.id === carrier ? TYPED_CELL : q.type === 'text' || long.has(q.id) ? LONG_CELL : 0 }));
      continue;
    }
    if (v === undefined || v === null || v === '') { cells.push(''); continue; }
    if (encryptAll || q.confidential) {
      if (!key) throw new StoreError('confidential answers need the user key: unlock or create it first', { code: 'key_needed' });
      cells.push(await encryptField(key, { sheet, responseId: String(resp.id), fieldId: q.id }, v));
    } else if (q.type === 'boolean') cells.push(v ? 'yes' : 'no');
    else cells.push(v);
  }
  return cells;
}

const clearValue = (q, cell) => {
  if (cell === '' || cell === undefined || cell === null) return null;
  // A text answer is always encrypted (toRow): one in clear was not written by this site.
  if (q.type === 'text') invalidRecord();
  if (q.type === 'boolean') return cell === true || cell === 'yes' || cell === 'TRUE';
  if (q.type === 'number' || q.type === 'scale') return Number(cell);
  return String(cell);
};

// One sheet row back to a response. Without the key, confidential answers are listed in `locked`.
export async function fromRow(questions, header, row, key, sheet) {
  const at = (name) => row[header.indexOf(name)];
  const resp = { id: at('response_id'), savedAt: at('saved_at'), label: at('label') || '', answers: {}, locked: [] };
  for (const q of questions) {
    const i = header.indexOf(q.id);
    const cell = i < 0 ? '' : row[i];
    // A visit encrypts every answer. Older checks in this same sheet encrypt only flagged cells.
    if (isEncrypted(cell)) {
      // An enc3 cell is bound to its row's saved_at too: a row with none is a changed record.
      if (cell.startsWith(SEALED_CELL_PREFIX) && (typeof resp.savedAt !== 'string' || !resp.savedAt)) invalidRecord();
      if (key) resp.answers[q.id] = await decryptField(key, { sheet, responseId: String(resp.id), fieldId: q.id, savedAt: resp.savedAt }, cell);
      else { resp.answers[q.id] = null; resp.locked.push(q.id); }
    } else resp.answers[q.id] = clearValue(q, cell);
  }
  return resp;
}

// The questions file's content (B10): a JSON object of version 1, at most QUESTIONS_MAX_BYTES of UTF-8. The full check of what it
// holds is question-overrides.mjs validateOverrides, which needs the template's questions and the body map.
export const QUESTIONS_MAX_BYTES = 64 * 1024;
// A questions file written elsewhere since this page read it (review HC62-1): the caller reads it again and merges.
const questionsChanged = () => {
  throw new StoreError('Your questions file was changed in another tab or on another device since it was read.', { code: 'changed' });
};
function questionsText(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.version !== 1) throw new StoreError('the questions file must be a JSON object with version 1', { code: 'invalid_questions' });
  const text = JSON.stringify(doc);
  if (new TextEncoder().encode(text).length > QUESTIONS_MAX_BYTES) throw new StoreError('the questions file is too large', { code: 'invalid_questions' });
  return text;
}
// The person's keys file (B2): checked by shape on every read and write (person-keys.mjs checkPersonKeysRecord), at most
// KEYS_MAX_BYTES. The device list: a JSON object of version 1, at most KEYS_MAX_BYTES; device-key.mjs checkDevices does
// the full check.
export const KEYS_MAX_BYTES = 64 * 1024;
function keysRecord(record) {
  try { checkPersonKeysRecord(record); } catch { throw new StoreError('not a person keys record', { code: 'invalid_record' }); }
  return record;
}
function devicesText(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.version !== 1 || !Array.isArray(doc.devices)) throw new StoreError('the device list must be a JSON object with version 1', { code: 'invalid_record' });
  const text = JSON.stringify(doc);
  if (new TextEncoder().encode(text).length > KEYS_MAX_BYTES) throw new StoreError('the device list is too large', { code: 'invalid_record' });
  return text;
}
// The grants list (B6): the same limits; agent-grants.mjs checkGrants does the full check.
function grantsText(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.version !== 1 || !Array.isArray(doc.grants)) throw new StoreError('the grants list must be a JSON object with version 1', { code: 'invalid_record' });
  const text = JSON.stringify(doc);
  if (new TextEncoder().encode(text).length > KEYS_MAX_BYTES) throw new StoreError('the grants list is too large', { code: 'invalid_record' });
  return text;
}
const grantsChanged = () => {
  throw new StoreError('Your grants list was changed in another tab or on another device since it was read.', { code: 'changed' });
};
const devicesChanged = () => {
  throw new StoreError('Your device list was changed in another tab or on another device since it was read.', { code: 'changed' });
};

export class DemoStore {
  // storePrefix: the site's app data prefix (config.storePrefix), as GoogleStore takes it; it names a further sheet's
  // pointer (review HC53-3). The default is the health check's.
  constructor({ questions, storePrefix = STORE_PREFIX } = {}) {
    if (!Array.isArray(questions)) throw new StoreError('DemoStore needs the questions', { code: 'bad_setup' });
    this.mode = 'demo';
    storeFiles(storePrefix);
    this.storePrefix = storePrefix;
    this.questions = questions;
    this.user = null;
    this.key = null;
    this.sheet = { title: 'Health check responses (demo twin)', tab: SHEET_TAB, values: [] };
    this.appData = new Map(); // file name -> JSON text, as in the Drive app data folder
    this.extraSheets = new Map(); // openSheet(name): name -> { title, id, values }, the twin of a further spreadsheet
    this.driveGranted = false;
  }
  get sheetId() { return 'demo'; }
  get keyOwner() { return 'demo'; }
  #needUser() { if (!this.user) throw new StoreError('sign in first', { code: 'not_signed_in' }); }
  #needDrive() { this.#needUser(); if (!this.driveGranted) throw new StoreError('Drive access is needed first: it is asked for when you save', { code: 'drive_not_granted' }); }
  async signIn() {
    this.user = { email: 'synthetic.user@example.invalid', name: 'Demo user (synthetic)', synthetic: true };
    if (this.sheet.values.length === 0) this.sheet.values.push(headerRow(this.questions));
    return { ...this.user };
  }
  // The twin of the later Drive grant: nothing to ask in demo mode.
  async grantDrive() { this.#needUser(); this.driveGranted = true; return [...DRIVE_SCOPES]; }
  async signOut() { this.user = null; this.key = null; this.driveGranted = false; }
  useKey(key) { this.key = key; }
  async saveResponse(resp) {
    this.#needDrive();
    const row = await toRow(this.questions, resp, this.key, this.sheetId);
    this.sheet.values.push(row);
    return { updatedRange: `${SHEET_TAB}!A${this.sheet.values.length}` };
  }
  async listResponses() {
    this.#needUser();
    if (!this.driveGranted) return [];
    const [header, ...rows] = this.sheet.values;
    const out = [];
    for (const row of rows) out.push(await fromRow(this.questions, header, row, this.key, this.sheetId));
    return out;
  }
  async saveKey(blob) {
    this.#needDrive();
    if (!blob || !blob.wrappedKey) throw new StoreError('only a wrapped key may be saved', { code: 'key_not_wrapped' });
    this.appData.set(KEY_FILE, JSON.stringify(blob));
  }
  async loadKey() {
    this.#needDrive();
    const s = this.appData.get(KEY_FILE);
    return s ? JSON.parse(s) : null;
  }
  async inspectStorage() {
    this.#needDrive();
    return inspection(this.questions, this.sheetId, this.sheet.values, this.appData.has(KEY_FILE), true);
  }
  // The twin of GoogleStore.openSheet(): the same checks, cells and pointer file, in this page's memory.
  openSheet(name, questions, { title, typedScore } = {}) {
    this.#needUser();
    const qs = sheetQuestions(questions);
    const typed = sheetTypedScore(typedScore, qs);
    const carrier = typed ? qs[0].id : null;
    const file = sheetFile(name, this.storePrefix);
    const named = sheetTitle(name, title, null);
    const header = headerRow(qs);
    const table = () => {
      const t = this.extraSheets.get(name);
      if (t && JSON.stringify(t.values[0]) !== JSON.stringify(header)) invalidRecord();
      return t;
    };
    const rows = async (t, key) => {
      return readSealed(qs, header, t.values.slice(1), (row) => fromRow(qs, header, row, key, t.id));
    };
    return Object.freeze({
      name, file, title: named, questions: qs, typedScore: typed,
      find: async () => { this.#needDrive(); return table()?.id ?? null; },
      save: async (resp) => {
        this.#needDrive();
        checkSheetRow(qs, resp, typed);
        if (!this.key) throw new StoreError('the data key is needed first', { code: 'key_needed' });
        let t = table();
        if (!t) {
          t = { title: named, id: `demo-${name}`, values: [header] };
          this.extraSheets.set(name, t);
          this.appData.set(file, JSON.stringify({ version: 1, spreadsheetId: t.id, sheet: name }));
        }
        t.values.push(await toRow(qs, resp, this.key, t.id, { sealed: true, carrier }));
        return { sheetId: t.id, updatedRange: `${name}: one row appended` };
      },
      append: async (resps) => {
        this.#needDrive();
        checkSheetRows(qs, resps, typed);
        if (!this.key) throw new StoreError('the data key is needed first', { code: 'key_needed' });
        let t = table();
        if (!t) {
          t = { title: named, id: `demo-${name}`, values: [header] };
          this.extraSheets.set(name, t);
          this.appData.set(file, JSON.stringify({ version: 1, spreadsheetId: t.id, sheet: name }));
        }
        const rows = [];
        for (const resp of resps) rows.push(await toRow(qs, resp, this.key, t.id, { sealed: true, carrier }));
        t.values.push(...rows);
        return { sheetId: t.id, updatedRange: `${name}: ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} appended` };
      },
      list: async () => {
        this.#needUser();
        if (!this.driveGranted) return [];
        const t = table();
        return t ? rows(t, this.key) : [];
      },
      remove: async (ids) => {
        this.#needDrive();
        const t = table();
        if (!t || !this.key || !Array.isArray(ids) || !ids.length || ids.some((id) => !validId(id)) || new Set(ids).size !== ids.length) invalidRecord();
        await rows(t, this.key);
        const at = ids.map((id) => {
          const found = t.values.flatMap((row, i) => (i > 0 && row[0] === id ? [i] : []));
          if (found.length !== 1) invalidRecord();
          return found[0];
        });
        t.values = t.values.filter((_, i) => !at.includes(i));
        return at.length;
      },
      // One spreadsheet per name in memory: it never changes under a handle.
      reopen: async () => { this.#needDrive(); return { id: table()?.id ?? null, changed: false }; },
      former: async () => { this.#needDrive(); return []; },
    });
  }
  // The twin of GoogleStore's questions file (B10): the same name, size limit and version check, in this page's memory.
  #questionsVersion = null;
  #questionsWrites = 0;
  async readQuestionOverrides({ withVersion = false } = {}) {
    this.#needDrive();
    const s = this.appData.get(storeFiles(this.storePrefix).questions);
    const doc = s ? JSON.parse(s) : null;
    return withVersion ? { doc, version: s ? this.#questionsVersion : null } : doc;
  }
  async writeQuestionOverrides(doc, { expect } = {}) {
    this.#needDrive();
    const text = questionsText(doc);
    const file = storeFiles(this.storePrefix).questions;
    if (expect !== undefined && expect !== (this.appData.has(file) ? this.#questionsVersion : null)) questionsChanged();
    this.appData.set(file, text);
    this.#questionsVersion = `demo-${++this.#questionsWrites}`;
    return { saved: true };
  }
  // The twins of GoogleStore's person keys and device list (B2), in this page's memory.
  async readPersonKeys() {
    this.#needDrive();
    const s = this.appData.get(storeFiles(this.storePrefix).personKeys);
    return s ? keysRecord(JSON.parse(s)) : null;
  }
  async writePersonKeys(record) {
    this.#needDrive();
    keysRecord(record);
    const file = storeFiles(this.storePrefix).personKeys;
    if (!this.appData.has(file)) this.appData.set(file, JSON.stringify(record));
    return this.readPersonKeys();
  }
  #devicesVersion = null;
  #devicesWrites = 0;
  async readDevices({ withVersion = false } = {}) {
    this.#needDrive();
    const s = this.appData.get(storeFiles(this.storePrefix).devices);
    const doc = s ? JSON.parse(s) : null;
    return withVersion ? { doc, version: s ? this.#devicesVersion : null } : doc;
  }
  async writeDevices(doc, { expect } = {}) {
    this.#needDrive();
    const text = devicesText(doc);
    const file = storeFiles(this.storePrefix).devices;
    if (expect !== undefined && expect !== (this.appData.has(file) ? this.#devicesVersion : null)) devicesChanged();
    this.appData.set(file, text);
    this.#devicesVersion = `demo-${++this.#devicesWrites}`;
    return { saved: true };
  }
  #grantsVersion = null;
  #grantsWrites = 0;
  async readGrants({ withVersion = false } = {}) {
    this.#needDrive();
    const s = this.appData.get(storeFiles(this.storePrefix).grants);
    const doc = s ? JSON.parse(s) : null;
    return withVersion ? { doc, version: s ? this.#grantsVersion : null } : doc;
  }
  async writeGrants(doc, { expect } = {}) {
    this.#needDrive();
    const text = grantsText(doc);
    const file = storeFiles(this.storePrefix).grants;
    if (expect !== undefined && expect !== (this.appData.has(file) ? this.#grantsVersion : null)) grantsChanged();
    this.appData.set(file, text);
    this.#grantsVersion = `demo-${++this.#grantsWrites}`;
    return { saved: true };
  }
  // For the demo page: a copy of the twin sheet and app data, exactly as stored.
  snapshot() {
    const [header = [], ...rows] = this.sheet.values;
    return { header: [...header], rows: rows.map((r) => [...r]), appData: Object.fromEntries(this.appData) };
  }
}

// GoogleStore: the person's own Google account as the only store, built on the cell's shared library G17 v0.11.0
// (API v0.7; v0.3 to v0.6 keep v0.10.0), vendored byte for byte in ./g17/v0.11.0/ (tests/g17-pin.test.mjs checks its
// nine modules against the pinned release hashes and its manifest.json against site/vendor/g17/v0.11.0/'s; once this
// version is released, node tools/api-release.mjs check holds every file to this version's own manifest.json).
//
// What G17 does here:
// - token.mjs createSession: the GIS token model, the token inside G17's closure (never on this object), sign-in
//   through grant(['appdata','file']) with nothing held,
//   asking for identity and Drive together in one consent, include_granted_scopes false, a token holding more than was asked refused,
//   and the token sent only to https://www.googleapis.com and https://sheets.googleapis.com (with persist, G17 also
//   sends it to https://openidconnect.googleapis.com/v1/userinfo, Google's own account check, and nowhere else).
// - appdata.mjs createAppData: the Drive app data folder (hidden, private to this app): the visit's data key
//   (health-check-data-key.json), an older passphrase-wrapped key (health-check-key.json) and the spreadsheet pointer
//   (health-check-config.json).
// - sheets.mjs createSheets: the spreadsheet (drive.file: only files this app makes), tab "data", column A "_row",
//   values written RAW.
//
// Where the site keeps its own, stricter behaviour (G17 is not changed; this module wraps it):
// - Confidential answers are encrypted by the site's crypto.mjs (enc2: cells, AES-GCM, bound to the spreadsheet id,
//   the response id and the question id. The visit's key is a data key record in app data, imported non-extractable
//   (no passphrase: Google, and any sign-in of this site with app data access, can read it). The original check, and
//   accounts not yet migrated, use a passphrase-wrapped key bound to the Google account's sub; passphrase at least 12
//   characters; PBKDF2 600000 to 2000000). G17's own confidential columns (enc:v1:, bound to spreadsheet
//   id, column name and a random row id, keyed from an ECDH key pair) are not used: every column is declared clear to
//   G17 and the site hands it cells that are already ciphertext.
// - Every address the token goes to also passes assertApiUrl (no port, no user info), the same rule G17 applies
//   itself since v0.2.0, kept here as a second check.
// - A token holding any scope beyond the five is revoked at Google as well as refused (G17 also revokes it since
//   v0.2.0, so it may be revoked twice, which is harmless).
// - After the Drive grant, the account is checked again: if it is not the one that signed in, the token is revoked and
//   the session ends before any file is touched.
// - identity.mjs createIdentity (v0.6.0), on a return visit only: who is signed in, from Google's ID token without a
//   pop-up window (google.accounts.id, auto_select, FedCM; signature, issuer, audience, expiry and nonce checked by
//   G17). Identity only: no access token. Drive still comes from a click through grantDrive(), and the account that
//   grants it must have the same sub. The opt-in remember option (since v0.7.0) is not used.
// - token.mjs persist: 'device' (v0.10.0), for the live Google visit only (persist: true from createDriveStore) and
//   only while config.staySignedIn is true (Dinis, 13 Dec 2026: sign in once; a refresh needs no tap; 14 Dec 2026:
//   "Keep it in local storage, I think"). G17 keeps the token, its scopes, expiry and checked email in this browser's
//   local storage (g17.device.v1.<clientId>), sealed to a key pair made in this browser (ECDH P-256, private key
//   non-extractable, in the browser's own key database): it outlives closing the tab and the
//   browser, never the token's own hour. Anyone using the same browser profile within that hour is signed in.
//   It needs account: 'verified' (G17 checks the account's verified email with each new token and again at resume).
//   resume() takes it back at page load with no pop-up, then runs the same steps as signIn(). endSession() and
//   signOut() remove it (endSession() through G17's signOut() with its revoke skipped, even when no G17 session is
//   open yet). The check page, the rehearsal and the example never pass persist: nothing changes there.
// - G17 v0.11.0 (API v0.7): resume({ signal }) stops at once when the page's time limit aborts it, taking nothing back
//   and removing nothing; and every drop on a failure path (a failed resume, a 401, a refused grant, a signOut() of a
//   session that holds no token after it began a resume) removes the kept entry only while it is still the one that
//   session read or wrote (HC72-1), so the late failure of an abandoned resume no longer removes a newer sign-in. A
//   signOut() by a session that holds a token, or that never resumed (End session), still removes whatever is kept.

export { G17_VERSION };
export const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

// The account's profile photo from the same userinfo answer (the profile scope sign-in already asks for), shown after
// sign-in and held in page memory only. Only an https address on Google's photo host is kept, matching the one img-src
// the Google visit's CSP allows; anything else is dropped and no photo is shown.
export const PHOTO_HOST = 'lh3.googleusercontent.com';
export function profilePhoto(value) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === PHOTO_HOST && !u.port && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}

// A G17 error as a StoreError with the site's codes, so the page reads one kind of error.
// Matched without regard to case: since v0.2.0, Cancel at Google (access_denied) reads "Sign-in was cancelled, ...".
export function fromG17(err) {
  if (!(err instanceof G17Error)) return err;
  const m = err.message;
  // An answer from a Google API (G17's check()): keep its HTTP status and Google's own message.
  if (err.detail !== undefined || (err.status >= 100 && !/^(sign-in|token has|access not granted|not signed in)/i.test(m))) {
    return new GoogleApiError(err.status, err.detail?.error?.message || m, m.split(':')[0]);
  }
  const code = /more access than was asked|scope not allowed/.test(m) ? 'scope_refused'
    : /access not granted/.test(m) ? 'scope_missing'
      : /never sent to/.test(m) ? 'host_refused'
        : /not signed in/.test(m) ? 'not_signed_in'
          // G17 err.reason popup_blocked (GIS popup_failed_to_open): the browser blocked Google's window (Safari allows
          // it only from the tap itself). Not a cancellation: the page offers a fresh tap.
          : err.reason === 'popup_blocked' ? 'popup_blocked'
            // The person closed Google's window (popup_closed) or chose Cancel (access_denied: cancelled).
            : err.reason === 'popup_closed' || err.reason === 'cancelled' ? 'sign_in_cancelled'
                : /sign-in (refused|did not finish)/i.test(m) ? 'sign_in_refused'
                  : /Identity Services is not loaded/.test(m) ? 'gis_missing'
                    : /no client ID/.test(m) ? 'not_configured'
                      : 'store_error';
  return new StoreError(m, { code, ...(err.status ? { status: err.status } : {}) });
}

function invalidRecord() {
  throw new StoreError('The saved Health Check data is incomplete or has changed. Check Drive before trying again.', { code: 'invalid_record' });
}
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);

// Allow only the labels, identifiers, timestamp format and values written by the two
// questionnaires. Inspection validates the ciphertext envelope, never its plaintext.
const RESPONSE_LABEL = /^(?:Test Person [0-9]{2,6} \(synthetic\)|Test entry \(typed by hand\)|Synthetic test visit)$/;
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

// A text answer's cell is padded to exactly LONG_CELL bytes (crypto.mjs padJson, review HC74-1): 2752 base64 characters
// with its tag. Shorter ones, written while v0.8 was in progress, still pass.
const ENC2_CELL = /^enc2:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22,86}={0,2}$/;
const ENC2_TEXT_CELL = /^enc2:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22,2752}={0,2}$/;
function checkStoredAnswer(q, cell, encrypted) {
  if (q.type === 'text') encrypted = true; // never in clear, an empty one neither (toRow)
  if (encrypted) {
    if (!isEncrypted(cell) || !(q.type === 'text' ? ENC2_TEXT_CELL : ENC2_CELL).test(cell)) invalidRecord();
    const payload = cell.split(':')[2];
    try {
      if (btoa(atob(payload)) !== payload) invalidRecord();
    } catch { invalidRecord(); }
    return;
  }
  if (typeof cell !== 'string' && typeof cell !== 'number') invalidRecord();
  if (q.type === 'boolean' && cell !== 'yes' && cell !== 'no') invalidRecord();
  const value = clearValue(q, cell);
  if (typeof value === 'number' && String(value) !== String(cell)) invalidRecord();
  if (!validateAnswers([q], { [q.id]: value }).ok) invalidRecord();
}

function inspection(questions, sheetId, values, hasKey, demo = false, keyFile = KEY_FILE, configFile = CONFIG_FILE, label = RESPONSE_LABEL) {
  const [headers = [], ...rows] = values;
  const expected = demo ? headerRow(questions) : ['_row', ...headerRow(questions)];
  if (sheetId && JSON.stringify(headers) !== JSON.stringify(expected)) invalidRecord();
  const seen = new Set(), ids = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== headers.length) invalidRecord();
    if (!demo) {
      if (typeof row[0] !== 'string' || !UUID.test(row[0]) || seen.has(row[0])) invalidRecord();
      seen.add(row[0]);
    }
    const [id, timestamp, labelText, ...answers] = demo ? row : row.slice(1);
    if (typeof id !== 'string' || !(UUID.test(id) || /^synthetic-\d{2,6}-r\d+$/.test(id)) || ids.has(id)) invalidRecord();
    ids.add(id);
    if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) ||
        new Date(timestamp).toISOString() !== timestamp || typeof labelText !== 'string' || labelText.length > 120 || (label !== null && !label.test(labelText))) invalidRecord();
    // A text answer is encrypted whatever the check (toRow), so it does not say the whole row is.
    const full = questions.some((q, i) => !q.confidential && q.type !== 'text' && isEncrypted(answers[i]));
    questions.forEach((q, i) => checkStoredAnswer(q, answers[i], full || q.confidential));
  }
  return {
    sheetId, tab: demo ? SHEET_TAB : 'data', headers: [...headers], rows: rows.map(row => [...row]),
    configFile, keyFile, hasKey,
  };
}

// Refuse ambiguous app data and never replace a key or the spreadsheet pointer.
// G17 calls find again inside write, so the refusal must cover that call too. Only retireWrappedKey may delete.
// pointer(name): true for the pointer of a spreadsheet made on first use (the pains, a further sheet). Two first saves
// at once (two tabs or devices) can each write one, so several such files may share a name (review HC53-1): the list
// is then narrowed to the oldest (oldestFirst), so G17's find, read and write all use that one, never Google's files[0].
// Any other name (a key, the answers pointer) with more than one file is still refused.
// update: replace a file's content (PATCH). Only the person's questions file is ever replaced (B10), through its own
// instance of this guard (GoogleStore #questionsData), used with that one name; every other instance refuses it.
function guardedData(session, { remove = false, pointer = () => false, update = false } = {}) {
  return createAppData({
    has: session.has,
    async fetch(url, init = {}) {
      if ((init.method === 'PATCH' && !update) || (init.method === 'DELETE' && !remove)) invalidRecord();
      const u = new URL(url);
      const list = u.pathname === '/drive/v3/files';
      if (list) u.searchParams.set('fields', LIST_FIELDS);
      const res = await session.fetch(u.href, init);
      if (res.ok && !init.method) {
        const data = await res.clone().json();
        if (list) {
          const name = u.searchParams.get('q').split("'")[1];
          const files = listedFiles(data, name);
          if (files.length > 1) {
            if (!pointer(name)) invalidRecord();
            return new Response(JSON.stringify({ files: [oldestFirst(files)[0]] }), { status: 200, headers: { 'content-type': 'application/json' } });
          }
        } else if (!data || typeof data !== 'object' || Array.isArray(data)) invalidRecord();
      }
      return res;
    },
  });
}
// The app data list: Drive's createdTime and modifiedTime are metadata every app data file has, readable under
// drive.appdata. modifiedTime tells a questions file written elsewhere since it was read (review HC62-1).
const LIST_FIELDS = 'nextPageToken,incompleteSearch,files(id,name,createdTime,modifiedTime)';
const timeOrNone = t => t === undefined || typeof t === 'string';
function listedFiles(data, name) {
  if (!Array.isArray(data?.files) || data.nextPageToken || data.incompleteSearch ||
      data.files.some(f => !validId(f?.id) || f.name !== name || !timeOrNone(f.createdTime) || !timeOrNone(f.modifiedTime))) invalidRecord();
  return data.files;
}
// Oldest first: by createdTime, then by id, so every tab and device picks the same file. A file without a readable
// createdTime sorts after those with one (Drive always gives it for the fields asked; the order by id is the fallback).
const created = f => { const t = Date.parse(f.createdTime); return Number.isFinite(t) ? t : Infinity; };
export function oldestFirst(files) {
  return [...files].sort((a, b) => (created(a) - created(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
const sheetChanged = () => {
  throw new StoreError('This sheet was set up again from another tab or device since this page opened it. Reload the page, then try again.', { code: 'sheet_changed' });
};

// Check G17's exact header read for both read() and append(). A changed column order
// or encryption flag is a schema change, never an instruction to change the write. columns: every column after G17's
// _row, for any of this app's spreadsheets (the answers, the pains, a further sheet).
function guardedSheets(session, questions, inspect) {
  return headedSheets(session, headerRow(questions), inspect);
}
function headedSheets(session, columns, inspect) {
  const header = JSON.stringify(['_row', ...columns]);
  return createSheets({
    has: session.has,
    async fetch(url, init = {}) {
      const res = await session.fetch(url, init);
      if (res.ok && !init.method) {
        const rows = (await res.clone().json()).values;
        if (!Array.isArray(rows) || JSON.stringify(rows[0]) !== header) invalidRecord();
        inspect?.(rows);
      }
      return res;
    },
  });
}

export class GoogleStore {
  static SCOPES = SCOPES;
  #session = null;
  #guarded = null;
  #appData = null;
  #sheets = null;
  #siteError = null; // a refusal from the site's own scope check, raised in place of G17's generic one
  #spreadsheetId = null;
  #wrappedKey = null;
  #dataKeyCreated = null;
  #identity = null; // G17 createIdentity, made once per store so signOut() can still turn automatic sign-in off
  #fromIdentity = false; // signed in by autoSignIn(): a person, and no token yet
  #quiet = false; // true only while endSession() clears G17's session: its sign-out then revokes nothing at Google

  // env (for tests): { gis: a stand-in for google.accounts.oauth2, id: one for google.accounts.id, fetch }. In the page both default to the real ones,
  // looked up at the moment they are used (the GIS script is added only when Google mode is chosen).
  // persist (the live Google visit only): keep the sign-in in this browser for the token's hour, across a reload or a
  // browser restart, if config.staySignedIn is true.
  // env.deviceStorage and env.tabKeys (for tests): G17's stand-ins for the browser's local storage and its key store.
  constructor(config = {}, { questions, env = {}, persist = false } = {}) {
    this.mode = 'google';
    this.config = { ...config };
    // Per-site names (storeFiles), the pains spreadsheet's title and the stored label rule; defaults: the health check's.
    this.files = storeFiles(config.storePrefix ?? STORE_PREFIX);
    this.painTitle = painsTitle(config);
    // responseLabel null: any label (a live site where people keep their own real data, Dinis 13 Dec 2026 ~18:46Z in
    // cl-1.health.conductor's session); the template, its tests and demos keep the synthetic-only default.
    this.responseLabel = config.responseLabel === undefined ? RESPONSE_LABEL : config.responseLabel;
    if (this.responseLabel !== null && (!(this.responseLabel instanceof RegExp) || this.responseLabel.global || this.responseLabel.sticky)) {
      throw new StoreError('responseLabel must be null or a regular expression without the g or y flag', { code: 'configuration' });
    }
    this.questions = questions || [];
    this.user = null;
    this.key = null;
    this.driveGranted = false;
    this.env = env;
    this.persist = persist === true && this.config.staySignedIn === true;
  }
  get scopes() { return [...SCOPES]; }
  get hasSheet() { return this.#spreadsheetId !== null; }
  get sheetId() { if (!this.#spreadsheetId) throw new StoreError('no spreadsheet yet: Drive access comes first', { code: 'drive_not_granted' }); return this.#spreadsheetId; }
  get keyOwner() { if (!this.user?.sub) throw new StoreError('sign in first', { code: 'not_signed_in' }); return this.user.sub; }
  #ready() { if (!this.config.clientId) throw new StoreError(NOT_CONFIGURED, { code: 'not_configured' }); }
  #needUser() { this.#ready(); if (!this.user || !this.#session?.isSignedIn()) throw new StoreError('sign in first', { code: 'not_signed_in' }); }
  #needDrive() {
    this.#needUser();
    if (!this.driveGranted) throw new StoreError('Drive access is needed first: it is asked for when you save', { code: 'drive_not_granted' });
  }

  // google.accounts.oauth2, looked up when a token is asked for, wrapped so the site's own scope check runs first:
  // a token with a scope beyond the five is revoked and refused; one missing a scope asked for fails with a plain
  // message. G17's own checks run after it.
  #gis() {
    const real = () => {
      const o = this.env.gis ?? globalThis.google?.accounts?.oauth2;
      if (!o) throw new G17Error(0, 'Google Identity Services is not loaded');
      return o;
    };
    return {
      initTokenClient: (cfg) => {
        const oauth2 = real();
        return oauth2.initTokenClient({
          ...cfg,
          ...(this.user?.sub ? { login_hint: this.user.sub } : {}),
          include_granted_scopes: false,
          callback: (r) => {
            if (r && !r.error) {
              if (!r.access_token || !Number.isFinite(Number(r.expires_in)) || Number(r.expires_in) <= 0) {
                return cfg.callback({ error: 'missing_grant' });
              }
              try { checkGrantedScopes(r.scope, cfg.scope.split(' ')); } catch (err) {
                this.#siteError = err;
                if (err.code === 'scope_refused' && r.access_token && oauth2.revoke) oauth2.revoke(r.access_token, () => {});
                return cfg.callback({ error: err.code });
              }
            }
            return cfg.callback(r);
          },
        });
      },
      revoke: (t, done) => {
        if (this.#quiet) return done?.(); // endSession(): forget locally, keep this person's grant at Google
        const o = this.env.gis ?? globalThis.google?.accounts?.oauth2; if (o?.revoke) o.revoke(t, done); else done?.();
      },
    };
  }
  #id() {
    this.#identity ??= createIdentity({ clientId: this.config.clientId, env: { id: this.env.id, fetch: this.env.fetch, now: this.env.now } });
    return this.#identity;
  }
  #start() {
    if (this.#session) return;
    const request = (url, init) => (this.env.fetch ?? globalThis.fetch)(url, { ...init, cache: 'no-store', redirect: 'error' });
    const env = { gis: this.#gis(), fetch: request, now: this.env.now, deviceStorage: this.env.deviceStorage, tabKeys: this.env.tabKeys };
    this.#session = createSession({ clientId: this.config.clientId, ...(this.persist ? { account: 'verified', persist: 'device' } : {}), env });
    const s = this.#session;
    // What G17's app data and Sheets modules get: the same session, with every address checked by the site first.
    this.#guarded = { has: (n) => s.has(n), fetch: (url, init) => { assertApiUrl(url); return s.fetch(url, init); } };
    this.#appData = guardedData(this.#guarded, { pointer: this.#isPointer });
    this.#sheets = guardedSheets(this.#guarded, this.questions);
  }
  // Run a G17 call; give back the site's error for a refusal the site made, a StoreError for any other.
  async #g17(fn) {
    this.#siteError = null;
    try { return await fn(); } catch (err) {
      const site = this.#siteError; this.#siteError = null;
      throw site || fromG17(err);
    }
  }
  async #whoAmI() {
    const res = await this.#g17(() => this.#guarded.fetch(USERINFO_URL));
    if (!res.ok) throw new GoogleApiError(res.status, '', new URL(USERINFO_URL).pathname);
    const me = await res.json();
    if (!me?.sub) throw new StoreError('Google did not say who is signed in', { code: 'no_user' });
    return me;
  }

  async formatSheet() {
    this.#needDrive();
    const snapshot = await this.inspectStorage();
    if (!snapshot.sheetId || snapshot.sheetId !== this.sheetId) invalidRecord();
    const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + this.sheetId;
    const session = this.#guarded;
    const meta = await session.fetch(base + '?fields=sheets(properties(sheetId,title))');
    if (!meta.ok) throw new GoogleApiError(meta.status, '', 'sheet metadata');
    const tab = (await meta.json()).sheets?.find(s => s.properties?.title === snapshot.tab)?.properties;
    if (!Number.isInteger(tab?.sheetId) || tab.sheetId < 0 || session !== this.#guarded) invalidRecord();
    const res = await session.fetch(base + ':batchUpdate', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: formatting(tab.sheetId, this.questions, this.config) }) });
    if (!res.ok) throw new GoogleApiError(res.status, '', 'sheet formatting');
  }

  // Sign in with who you are and Drive in one consent (SIGN_IN_SCOPES; Dinis, 13 Dec 2026: "I should not get another
  // oauth pop up here, let's just ask what is needed once"). Call it from a user action (a click), so Google's pop-up
  // may open. G17's grant with nothing held asks for openid email profile plus drive.appdata and drive.file in one
  // request. The Drive token is the sign-in token, so it is the same person by construction. If the person unticks
  // Drive on Google's screen, sign-in fails with scope_missing and the page offers "Grant Drive access".
  // If Google grants a token but the account cannot then be confirmed, the token is revoked, not only forgotten
  // (cl-1.google.dev's review, S2).
  // Safari opens Google's window only from the tap itself: everything up to session.grant(), and so GIS
  // requestAccessToken(), runs synchronously when signIn() is called. Await nothing before it.
  async signIn() {
    this.#ready();
    this.endSession();
    this.#start();
    await this.#g17(() => this.#session.grant(['appdata', 'file']));
    let me;
    try { me = await this.#whoAmI(); } catch (err) {
      await this.signOut().catch(() => {});
      throw err;
    }
    return this.#signedIn(me);
  }
  // What signIn() and resume() do once the token is held and userinfo has answered: the person, from memory only,
  // and whether Drive came with the token.
  #signedIn(me) {
    this.user = { sub: me.sub, email: me.email, name: me.name || me.email, picture: profilePhoto(me.picture) };
    this.driveGranted = this.#session.has('appdata') && this.#session.has('file');
    return { email: this.user.email, name: this.user.name, picture: this.user.picture };
  }

  // After a reload or a browser restart, with persist on (G17 session.resume(), since v0.10.0): take back the sign-in this
  // browser kept, with no pop-up and no click, so it can run at page load. G17 opens the sealed entry and checks it (unexpired with
  // over a minute left, only permissions on the list, the account's verified email again with userinfo); then the same
  // steps as signIn(): userinfo for who is signed in, which must be the account G17 checked. Resolves the person as
  // signIn() does, or null: nothing kept, persist off, or any check failed. Any failure leaves nobody signed in and
  // the entry removed; a different account behind the token is revoked as well.
  // signal (API v0.7, G17 v0.11.0): an AbortSignal, from the page's time limit (resume-within.mjs). Once it is aborted
  // resume() resolves null at once, whether G17 or the userinfo request is still running: it removes nothing, revokes
  // nothing and ends nothing, and only lets go of the session it opened (if that is still this store's), so the store
  // is free for the next step. A token G17 may have taken back just before goes with that session, in memory only.
  async resume({ signal } = {}) {
    this.#ready();
    if (!this.persist || signal?.aborted) return null;
    this.#reset(); // not endSession(): that would remove the entry resume() is about to read
    this.#start();
    const session = this.#session;
    const gone = () => Boolean(signal?.aborted) || this.#session !== session;
    const letGo = () => { if (this.#session === session) this.#reset(); return null; };
    const stopped = signal && new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
    let back = null;
    try { back = await session.resume(signal ? { signal } : undefined); } catch { back = null; }
    if (gone()) return letGo();
    if (!back?.email) { this.endSession(); return null; }
    let me;
    const asked = this.#whoAmI();
    asked.catch(() => {}); // after an abort its answer is not awaited
    try { me = await (stopped ? Promise.race([asked, stopped]) : asked); } catch { if (gone()) return letGo(); this.endSession(); return null; }
    if (gone()) return letGo();
    if (String(me.email || '').toLowerCase() !== back.email) {
      await this.signOut().catch(() => {});
      return null;
    }
    return this.#signedIn(me);
  }

  // A return visit, while the sign-in flag is present (Dinis, 13 Dec 2026 ~01:00Z: "Both: button now, silent later";
  // this is the silent part): who is signed in, without a pop-up window. Google may show its own One Tap card or the
  // browser's "Continue as" prompt on the page. Rejects when Google cannot sign the person in this way. No access token
  // is asked for or held: Drive still needs grantDrive() from a click.
  async autoSignIn() {
    this.#ready();
    this.endSession();
    let me;
    try { me = await this.#id().autoSignIn(); } catch (err) { throw fromG17(err); }
    this.user = { sub: me.sub, email: me.email, name: me.name || me.email, picture: profilePhoto(me.picture) };
    this.#fromIdentity = true;
    return { email: this.user.email, name: this.user.name, picture: this.user.picture };
  }
  // Turn Google's automatic sign-in off for this site (G17 identity signOut, disableAutoSelect): at End session and
  // at an account change. Never throws.
  forgetIdentity() {
    try { this.#id().signOut(); } catch { /* GIS not loaded: nothing to turn off */ }
  }

  // Set up Drive (the spreadsheet pointer in app data). After signIn() the access is already held and nothing is
  // asked of Google. Otherwise (an automatic sign-in holds no token yet) this asks for identity, drive.appdata and
  // drive.file in one request, nothing revoked, from a user action (the Save button), never at page load; its account
  // must be the same person. For an account that granted them before, Google's window closes by itself, no consent.
  async grantDrive({ create = true } = {}) {
    // After an automatic sign-in there is no token yet; a grant that was blocked or cancelled leaves a session with
    // none, and a fresh tap may ask again.
    if (this.#fromIdentity && this.user && !this.#session?.isSignedIn()) { this.#ready(); this.#start(); } else this.#needUser();
    if (!this.driveGranted) {
      await this.#g17(() => this.#session.grant(['appdata', 'file']));
      const me = await this.#whoAmI();
      if (me.sub !== this.user.sub) {
        await this.signOut().catch(() => {});
        throw new StoreError('Drive access was given by another Google account than the one signed in. Nothing was saved; please sign in again with one account.', { code: 'account_mismatch' });
      }
      this.driveGranted = true;
    }
    if (create) await this.ensureSpreadsheet();
    else await this.refreshSpreadsheet();
    return [...DRIVE_SCOPES];
  }

  // Revoke the token at Google and forget everything held in memory (G17's sign-out also removes what this browser kept).
  async signOut() {
    const current = this.#session;
    this.#reset();
    await current?.signOut();
  }

  // End the visit locally, without revoking this user's other project grants. With persist on, G17's own sign-out
  // also removes the sign-in this browser kept (g17.device.v1.<clientId>; its revoke is skipped while #quiet), so a
  // reload asks for a tap again. With no G17 session open (End session before resume() ran, or after one was ended),
  // one is made only to run that sign-out: it holds no token, so nothing is revoked either way.
  endSession() {
    if (this.persist && !this.#session && this.config.clientId) this.#start();
    const s = this.#session;
    if (s && this.persist) {
      this.#quiet = true;
      try { s.signOut().catch(() => {}); } finally { this.#quiet = false; }
    }
    this.#reset();
  }
  #reset() {
    this.#session = null; this.#guarded = null; this.#appData = null; this.#sheets = null;
    this.user = null; this.key = null; this.#spreadsheetId = null; this.#wrappedKey = null; this.driveGranted = false;
    this.#dataKeyCreated = null;
    this.#fromIdentity = false;
    this.#titled.clear();
  }

  useKey(key) { this.key = key; }

  async refreshSpreadsheet() {
    this.#needDrive();
    const cfg = await this.#g17(() => this.#appData.read(this.files.config));
    if (this.hasSheet && cfg?.spreadsheetId !== this.#spreadsheetId) invalidRecord();
    if (!cfg) return;
    if (cfg.version !== 1 || !validId(cfg.spreadsheetId)) invalidRecord();
    this.#spreadsheetId = cfg.spreadsheetId;
  }

  async ensureSpreadsheet() {
    this.#needDrive();
    await this.refreshSpreadsheet();
    if (this.hasSheet) return;
    if (await this.loadKey() || await this.#g17(() => this.#appData.find(this.files.dataKey))) invalidRecord();
    // Every column is clear to G17: confidential cells arrive already encrypted by the site (see the top of this part).
    const cols = headerRow(this.questions).map((name) => ({ name }));
    const made = await this.#g17(() => this.#sheets.create(answersTitle(this.config), cols));
    if (!validId(made?.id)) throw new StoreError('Google did not return the new spreadsheet', { code: 'no_spreadsheet' });
    await this.#g17(() => this.#appData.write(this.files.config, { version: 1, spreadsheetId: made.id, g17: G17_VERSION }));
    await this.refreshSpreadsheet();
    if (this.#spreadsheetId !== made.id) invalidRecord();
  }

  async saveResponse(resp, { encryptAll = false } = {}) {
    this.#needDrive();
    const header = headerRow(this.questions);
    const cells = await toRow(this.questions, resp, this.key, this.sheetId, { encryptAll });
    const row = Object.fromEntries(header.map((h, i) => [h, cells[i]]));
    await this.#g17(() => this.#sheets.append(this.sheetId, [row]));
    return { updatedRange: `${SHEET_TAB}: one row appended` };
  }
  // olderBefore (ms): only for an account that still has a passphrase-wrapped key (from before passphrases were
  // removed). A row the key in memory cannot open, saved before that time, is returned with every encrypted answer
  // locked and `older: true`. Any other row that will not open fails closed.
  async listResponses({ olderBefore = null } = {}) {
    this.#needUser();
    if (!this.driveGranted) return [];
    await this.refreshSpreadsheet();
    if (!this.hasSheet) return [];
    const header = headerRow(this.questions);
    const rows = await this.#g17(() => this.#sheets.read(this.sheetId));
    const out = [];
    for (const r of rows) {
      // Only the two supported layouts may be decrypted, never a partly downgraded visit.
      const full = this.questions.some(q => !q.confidential && isEncrypted(r[q.id]));
      if (this.questions.some(q => (full || q.confidential) && !isEncrypted(r[q.id]))) invalidRecord();
      const cells = header.map((h) => r[h] ?? '');
      try { out.push(await fromRow(this.questions, header, cells, this.key, this.sheetId)); }
      catch (err) {
        if (err.code !== 'cell_open_failed' || !(olderBefore > Date.parse(r.saved_at))) throw err;
        out.push({ ...(await fromRow(this.questions, header, cells, null, this.sheetId)), older: true });
      }
    }
    return out;
  }
  async inspectStorage() {
    this.#needDrive();
    const session = this.#guarded;
    try {
      await this.refreshSpreadsheet();
      if (session !== this.#guarded) invalidRecord();
      const sheetId = this.#spreadsheetId;
      const dataKey = Boolean(await this.#g17(() => this.#appData.find(this.files.dataKey)));
      const hasKey = dataKey || Boolean(await this.#g17(() => this.#appData.find(this.files.key)));
      const keyFile = dataKey ? this.files.dataKey : this.files.key;
      if (session !== this.#guarded) invalidRecord();
      if (!sheetId) return inspection(this.questions, null, [], hasKey, false, keyFile, this.files.config, this.responseLabel);
      // G17's public read() projects out _row and converts values to strings. Inspect
      // the validated response clone from this read alone, before that projection.
      let result;
      const reader = guardedSheets(session, this.questions, values => {
        result = inspection(this.questions, sheetId, values, hasKey, false, keyFile, this.files.config, this.responseLabel);
      });
      await this.#g17(() => reader.read(sheetId));
      if (!result || session !== this.#guarded) invalidRecord();
      return result;
    } catch (err) {
      if (err.code === 'invalid_record') invalidRecord();
      throw new StoreError('Could not inspect the stored check.', { code: 'inspection_failed', status: err.status });
    }
  }
  // The original check saves only a WRAPPED key, to the app data folder, and never beside a visit's data key.
  async saveKey(blob) {
    this.#needDrive();
    if (!blob || !blob.wrappedKey) throw new StoreError('only a wrapped key may be saved', { code: 'key_not_wrapped' });
    if (!this.hasSheet || this.#wrappedKey || (await this.listResponses()).length) invalidRecord();
    if (await this.#g17(() => this.#appData.find(this.files.dataKey))) invalidRecord();
    await this.#g17(() => this.#appData.write(this.files.key, blob));
    if ((await this.loadKey())?.wrappedKey !== blob.wrappedKey) invalidRecord();
  }
  async loadKey() {
    this.#needDrive();
    const blob = await this.#g17(() => this.#appData.read(this.files.key));
    if (this.#wrappedKey && this.#wrappedKey !== blob?.wrappedKey) invalidRecord();
    if (blob) {
      if (!this.hasSheet || blob.version !== 2 || !blob.wrappedKey || !blob.kdf || !blob.wrap) invalidRecord();
      this.#wrappedKey = blob.wrappedKey;
    }
    return blob;
  }
  // The visit's data key: read from app data and imported non-extractable, or null when there is none.
  async loadDataKey() {
    this.#needDrive();
    const record = await this.#g17(() => this.#appData.read(this.files.dataKey));
    this.#dataKeyCreated = null;
    if (!record) return null;
    if (!this.hasSheet) invalidRecord();
    let key;
    try { key = await importDataKey(record); } catch { invalidRecord(); }
    const created = typeof record.created === 'string' ? Date.parse(record.created) : NaN;
    if (Number.isFinite(created)) this.#dataKeyCreated = created;
    return key;
  }
  // When the data key last read was created (ms), from its record's `created`, or null when it has none.
  get dataKeyCreated() { return this.#dataKeyCreated; }
  // Write the data key record once (never replace one), then read it back.
  async saveDataKey(record) {
    this.#needDrive();
    if (!this.hasSheet || await this.#g17(() => this.#appData.find(this.files.dataKey))) invalidRecord();
    await this.#g17(() => this.#appData.write(this.files.dataKey, record));
    const stored = await this.#g17(() => this.#appData.read(this.files.dataKey));
    if (stored?.raw !== record.raw) invalidRecord();
  }
  // The person's own questions and changes (B10, question-overrides.mjs): one JSON file in app data, this.files.questions
  // (<prefix>.questions.json), plain JSON like the spreadsheet pointers and the Digital Me admin's mapping file: app data
  // is hidden, and only this site's sign-in can read it (the data key that opens the sheets is kept there too, so
  // encrypting this file with it would keep it from no one who could read it). It holds question wording, ranges and
  // body areas, never an answer; the wording the person writes can itself be health information (review HC62-3). Read: the object, or null when there is none. Write: create it, or replace its content
  // (the only app data file ever replaced); two first writes at once (two tabs) may make two, and the oldest is used.
  #questionsData() {
    const name = this.files.questions;
    return guardedData(this.#guarded, { update: true, pointer: (n) => n === name });
  }
  // withVersion: -> { doc, version }, version the file's Drive modifiedTime (null: no file; undefined: Drive gave none),
  // taken before the content is read, so a write in between makes the version older, never newer, than the content.
  async readQuestionOverrides({ withVersion = false } = {}) {
    this.#needDrive();
    const data = this.#questionsData();
    const version = withVersion ? await this.#questionsVersion(data) : undefined;
    const doc = await this.#g17(() => data.read(this.files.questions));
    if (doc !== null && (typeof doc !== 'object' || Array.isArray(doc))) invalidRecord();
    return withVersion ? { doc, version: doc === null ? null : version } : doc;
  }
  // expect: the version readQuestionOverrides({ withVersion }) gave. When it is given and the file's modifiedTime is not
  // that any more (or a file now exists where there was none), nothing is written: code 'changed' (review HC62-1). Drive
  // has no conditional write for app data, so the check is made just before G17's write; the moment between the two
  // remains, and every save merges with a fresh read in any case (question-overrides.mjs).
  async writeQuestionOverrides(doc, { expect } = {}) {
    this.#needDrive();
    const value = JSON.parse(questionsText(doc));
    const data = this.#questionsData();
    if (expect !== undefined) {
      const now = await this.#questionsVersion(data);
      if (now !== undefined && now !== expect) questionsChanged();
    }
    await this.#g17(() => data.write(this.files.questions, value));
    return { saved: true };
  }
  async #questionsVersion(data) {
    const file = await this.#g17(() => data.find(this.files.questions));
    if (!file) return null;
    return typeof file.modifiedTime === 'string' ? file.modifiedTime : undefined;
  }
  // The person's key pairs (B2, person-keys.mjs): one file in app data, this.files.personKeys (<prefix>.person-keys.json),
  // written once and never replaced: the public halves and fingerprints in clear, the private halves sealed (enc3) with
  // the data key. Two first writes at once (two tabs or devices) may make two files: every read, and so this write's
  // read-back, uses the oldest (as for the sheet pointers), so both tabs end up with the same keys.
  // readPersonKeys() -> the record or null; writePersonKeys(record) -> the record kept (the oldest), which may be
  // another tab's, not the one given: use what it returns.
  async readPersonKeys() {
    this.#needDrive();
    const record = await this.#g17(() => this.#appData.read(this.files.personKeys));
    return record === null ? null : keysRecord(record);
  }
  async writePersonKeys(record) {
    this.#needDrive();
    keysRecord(record);
    if (!await this.#g17(() => this.#appData.find(this.files.personKeys))) {
      await this.#g17(() => this.#appData.write(this.files.personKeys, record));
    }
    const kept = await this.readPersonKeys();
    if (!kept) invalidRecord();
    return kept;
  }
  // The person's device list (B2, device-key.mjs): one plain JSON file, this.files.devices (<prefix>.devices.json),
  // public keys only, replaced on each change with the same version check as the questions file (Drive's
  // modifiedTime; code 'changed'); the caller merges (device-key.mjs mergeDevices) and tries again.
  #devicesData() {
    const name = this.files.devices;
    return guardedData(this.#guarded, { update: true, pointer: (n) => n === name });
  }
  async readDevices({ withVersion = false } = {}) {
    this.#needDrive();
    const data = this.#devicesData();
    const file = withVersion ? await this.#g17(() => data.find(this.files.devices)) : undefined;
    const doc = await this.#g17(() => data.read(this.files.devices));
    if (doc !== null && (typeof doc !== 'object' || Array.isArray(doc))) invalidRecord();
    if (!withVersion) return doc;
    return { doc, version: doc === null || !file ? null : (typeof file.modifiedTime === 'string' ? file.modifiedTime : undefined) };
  }
  async writeDevices(doc, { expect } = {}) {
    this.#needDrive();
    const value = JSON.parse(devicesText(doc));
    const data = this.#devicesData();
    if (expect !== undefined) {
      const file = await this.#g17(() => data.find(this.files.devices));
      const now = file ? (typeof file.modifiedTime === 'string' ? file.modifiedTime : undefined) : null;
      if (now !== undefined && now !== expect) devicesChanged();
    }
    await this.#g17(() => data.write(this.files.devices, value));
    return { saved: true };
  }
  // The person's grants list (B6, agent-grants.mjs): one plain JSON file, this.files.grants (<prefix>.grants.json),
  // public keys and names only, replaced on each change with the device list's version check (code 'changed').
  // With config.agentAccess anything but true (v0.5, review HC68-1): the file is never made (writeGrants refuses, code
  // 'agent_access_off', when there is none), but one made while access was on is still read and may be replaced, so the
  // person can see and mark revoked a grant given before. drive-store.mjs checks first; this is the second check.
  #grantsData() {
    const name = this.files.grants;
    return guardedData(this.#guarded, { update: true, pointer: (n) => n === name });
  }
  // Whether the grants file exists: one search, nothing read.
  async grantsExist() {
    this.#needDrive();
    const data = this.#grantsData();
    return Boolean(await this.#g17(() => data.find(this.files.grants)));
  }
  async readGrants({ withVersion = false } = {}) {
    this.#needDrive();
    const data = this.#grantsData();
    const file = withVersion ? await this.#g17(() => data.find(this.files.grants)) : undefined;
    const doc = await this.#g17(() => data.read(this.files.grants));
    if (doc !== null && (typeof doc !== 'object' || Array.isArray(doc))) invalidRecord();
    if (!withVersion) return doc;
    return { doc, version: doc === null || !file ? null : (typeof file.modifiedTime === 'string' ? file.modifiedTime : undefined) };
  }
  async writeGrants(doc, { expect } = {}) {
    this.#needDrive();
    const value = JSON.parse(grantsText(doc));
    const data = this.#grantsData();
    const off = this.config.agentAccess !== true;
    if (expect !== undefined || off) {
      const file = await this.#g17(() => data.find(this.files.grants));
      if (off && !file) throw new StoreError('agent access is off on this site', { code: 'agent_access_off' });
      const now = file ? (typeof file.modifiedTime === 'string' ? file.modifiedTime : undefined) : null;
      if (expect !== undefined && now !== undefined && now !== expect) grantsChanged();
    }
    await this.#g17(() => data.write(this.files.grants, value));
    return { saved: true };
  }
  // The data key's 32 bytes, for a grant to an agent (B6) and nothing else: read from its record in app data (where it
  // is kept in clear), checked as loadDataKey checks it. Never kept by the store. Refused (code 'agent_access_off')
  // before any request unless config.agentAccess is true (review HC68-6): no new grant is made with access off.
  async loadDataKeyBytes() {
    if (this.config.agentAccess !== true) throw new StoreError('agent access is off on this site', { code: 'agent_access_off' });
    this.#needDrive();
    const record = await this.#g17(() => this.#appData.read(this.files.dataKey));
    if (!record) return null;
    try { await importDataKey(record); } catch { invalidRecord(); }
    const bytes = fromBase64(record.raw);
    if (bytes.length !== 32) invalidRecord();
    return bytes;
  }
  // After a verified migration only: delete the older passphrase-wrapped key, so no copy of it remains to unlock.
  async retireWrappedKey() {
    this.#needDrive();
    if (!await this.#g17(() => this.#appData.find(this.files.dataKey))) invalidRecord();
    await this.#g17(() => guardedData(this.#guarded, { remove: true, pointer: this.#isPointer }).remove(this.files.key));
    this.#wrappedKey = null;
  }
  // Remove older checks (Dinis, 13 Dec 2026: "Please remove those old checks with pass phrase"). With the data key in
  // memory, read the answers sheet and delete only the rows saved before the data key was created that it cannot open.
  // A row that opens is never deleted; a later row that will not open fails closed and nothing is deleted. Rows go in
  // one Sheets batchUpdate (deleteDimension, bottom up, so each index stays right), with each index taken from a read
  // made just before it; then the sheet is read back: the rows kept must be exactly as that read had them, byte for
  // byte. Returns how many rows were removed.
  async removeOlderRows() {
    this.#needDrive();
    const created = this.#dataKeyCreated;
    if (!this.key || !Number.isFinite(created)) invalidRecord();
    await this.refreshSpreadsheet();
    if (!this.hasSheet) return 0;
    const session = this.#guarded;
    const header = headerRow(this.questions);
    const readRaw = this.#rawReader(session, this.sheetId, header);
    const body = await readRaw();
    const remove = [];
    for (let i = 0; i < body.length; i++) {
      const r = Object.fromEntries(['_row', ...header].map((h, c) => [h, String(body[i]?.[c] ?? '')]));
      const full = this.questions.some(q => !q.confidential && isEncrypted(r[q.id]));
      if (this.questions.some(q => (full || q.confidential) && !isEncrypted(r[q.id]))) invalidRecord();
      try { await fromRow(this.questions, header, header.map(h => r[h]), this.key, this.sheetId); }
      catch (err) {
        if (err.code !== 'cell_open_failed' || !(created > Date.parse(r.saved_at))) invalidRecord();
        remove.push(i + 1); // the header is row 0
      }
    }
    if (!remove.length) return 0;
    await this.#deleteRows(session, this.sheetId, readRaw, remove.map(row => body[row - 1]));
    return remove.length;
  }
  // Delete rows from one of this app's spreadsheets (G17's tab "data"). targets: the raw rows as read (with G17's
  // _row id first). Scan HC25-1: another tab or device may have appended or changed rows since that read, so read
  // again just before the delete and take each index from this fresh read: a target found once by its _row id and
  // unchanged in every cell. A target missing, repeated or changed stops with nothing deleted. Afterwards the sheet
  // must read back as the fresh read without the targets.
  // A reader of one spreadsheet's raw rows (G17's _row first, header checked, header row dropped), bound to the session
  // it was made in: a sign-out or account change meanwhile stops it.
  #rawReader(session, sheetId, columns) {
    return async () => {
      let values;
      await this.#g17(() => headedSheets(session, columns, v => { values = v; }).read(sheetId));
      if (!Array.isArray(values) || session !== this.#guarded) invalidRecord();
      return values.slice(1);
    };
  }
  async #deleteRows(session, sheetId, readRaw, targets) {
    if (!targets.length) return;
    const texts = targets.map(row => JSON.stringify(row));
    const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + sheetId;
    const meta = await session.fetch(base + '?fields=sheets(properties(sheetId,title))');
    if (!meta.ok) throw new GoogleApiError(meta.status, '', 'sheet metadata');
    const tab = (await meta.json()).sheets?.find(x => x.properties?.title === 'data')?.properties; // G17's tab
    if (!Number.isInteger(tab?.sheetId) || tab.sheetId < 0 || session !== this.#guarded) invalidRecord();
    const fresh = await readRaw();
    const rowId = row => String(row?.[0] ?? '');
    const at = texts.map(text => {
      const id = rowId(JSON.parse(text));
      const found = fresh.flatMap((row, i) => (rowId(row) === id ? [i] : []));
      if (!id || found.length !== 1 || JSON.stringify(fresh[found[0]]) !== text) invalidRecord();
      return found[0] + 1; // the header is row 0
    });
    if (new Set(at).size !== at.length) invalidRecord();
    const keep = JSON.stringify(fresh.filter((_, i) => !at.includes(i + 1)));
    const requests = at.slice().sort((a, b) => b - a).map(row => ({
      deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row, endIndex: row + 1 } },
    }));
    const res = await session.fetch(base + ':batchUpdate', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests }) });
    if (!res.ok) throw new GoogleApiError(res.status, '', 'delete rows');
    if (JSON.stringify(await readRaw()) !== keep) invalidRecord();
  }
  // Delete whole checks the person chooses (Dinis, 13 Dec 2026: "should be able to delete entire entries ... I had some
  // test entries, but I already did a real entry"), and their entries for where it hurts. Each id must name exactly one
  // row that opens with this account's data key; anything else stops before a delete. Returns how many were removed.
  async removeChecks(ids) {
    this.#needDrive();
    if (!Array.isArray(ids) || !ids.length || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) invalidRecord();
    if (!this.key) invalidRecord();
    await this.refreshSpreadsheet();
    if (!this.hasSheet) invalidRecord();
    const session = this.#guarded;
    const header = headerRow(this.questions);
    const readRaw = this.#rawReader(session, this.sheetId, header);
    const body = await readRaw();
    const targets = ids.map(id => {
      const rows = body.filter(row => String(row?.[1] ?? '') === id); // response_id follows G17's _row
      if (rows.length !== 1) invalidRecord();
      return rows[0];
    });
    for (const row of targets) {
      const r = header.map((h, c) => String(row?.[c + 1] ?? ''));
      try { await fromRow(this.questions, header, r, this.key, this.sheetId); } catch { invalidRecord(); }
    }
    // Where it hurts for those checks first, so a check is never left without its own entries' owner.
    const painId = await this.painSheetId(false);
    if (painId) {
      const readPain = this.#rawReader(session, painId, PAIN_COLUMNS);
      const painRows = (await readPain()).filter(row => ids.includes(String(row?.[1] ?? ''))); // check_id follows _row
      await this.#deleteRows(session, painId, readPain, painRows);
    }
    await this.#deleteRows(session, this.sheetId, readRaw, targets);
    return targets.length;
  }
  // The older passphrase-wrapped key, once its rows are removed: delete it from app data, then read back that it is gone.
  async removeWrappedKey() {
    this.#needDrive();
    if (!await this.#g17(() => this.#appData.find(this.files.key))) return false;
    await this.retireWrappedKey();
    if (await this.#g17(() => this.#appData.find(this.files.key))) invalidRecord();
    return true;
  }
  // The pains spreadsheet (this.files.painConfig): its id, made on the first write only. Its header is checked on every
  // read, as the answers sheet's is. The pains sheet is older than the title check (review HC56-1): one whose title
  // differs (renamed by the person, or a site that changed config.painTitle) is still accepted when its header row is
  // exactly the pains columns; further sheets (openSheet) keep the strict title check.
  #painSheets(inspect) {
    return headedSheets(this.#guarded, PAIN_COLUMNS, inspect);
  }
  async painSheetId(create = false) {
    this.#needDrive();
    return this.#pointedSheet(this.files.painConfig, this.painTitle, PAIN_COLUMNS, create, {}, { checkTitle: true, orHeader: true });
  }
  // The pointers of spreadsheets made on first use: the pains and every further sheet of this site's prefix.
  // The person keys file too (B2): two first writes at once may make two, and the oldest is used.
  #isPointer = (name) => name === this.files.painConfig || name === this.files.personKeys || (name.startsWith(`${this.storePrefix}.sheet.`) && name.endsWith('.json'));
  get storePrefix() { return this.config.storePrefix ?? STORE_PREFIX; }
  // Spreadsheets this store made on a first save that another tab or device had already made: their pointers lost to
  // an older one, so nothing was written to them. Nothing is trashed: they are listed here, { file, spreadsheetId },
  // and in the result of the save that made them, for the person to remove in Drive (review HC53-1).
  unusedSheets = [];
  // Every pointer file of this name, oldest first (oldestFirst), each with its id and createdTime.
  async #pointerFiles(file) {
    const u = new URL('https://www.googleapis.com/drive/v3/files');
    u.searchParams.set('spaces', 'appDataFolder');
    u.searchParams.set('q', `name = '${file}' and trashed = false`);
    u.searchParams.set('fields', LIST_FIELDS);
    const res = await this.#g17(() => this.#guarded.fetch(u.href));
    if (!res.ok) throw new GoogleApiError(res.status, '', 'list app data');
    return oldestFirst(listedFiles(await res.json(), file));
  }
  // A pointer's spreadsheet must carry the title this store gives it (review HC53-2). G17's create goes through the
  // Sheets API, which sets no Drive appProperties, so the title is the only marker; checked once per session and id.
  // orHeader (the pains sheet only, review HC56-1): another title is accepted when the header row is exactly '_row'
  // and these columns.
  #titled = new Set();
  async #checkTitle(file, id, title, orHeader = null) {
    if (this.#titled.has(`${id}\n${title}`)) return;
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
    const res = await this.#g17(() => this.#guarded.fetch(`${base}?fields=properties.title`));
    if (!res.ok) throw new GoogleApiError(res.status, '', 'spreadsheet title');
    if ((await res.json())?.properties?.title !== title) {
      let headed = false;
      if (orHeader) {
        const head = await this.#g17(() => this.#guarded.fetch(`${base}/values/data!1:1`)); // G17's tab and header row
        if (!head.ok) throw new GoogleApiError(head.status, '', 'spreadsheet header');
        headed = JSON.stringify((await head.json())?.values?.[0]) === JSON.stringify(['_row', ...orHeader]);
      }
      if (!headed) throw new StoreError(`The spreadsheet that ${file} names is not titled "${title}". Check Drive before trying again.`, { code: 'wrong_sheet' });
    }
    this.#titled.add(`${id}\n${title}`);
  }
  // A spreadsheet of this app's found by its pointer in app data (file), made on the first write only: create it with
  // these columns, write the pointer, then list the pointers of that name again. Two first saves at once (two tabs or
  // devices) each make a spreadsheet and a pointer; both then adopt the oldest pointer's, so no row goes to a
  // spreadsheet the pointer does not name, and a spreadsheet made here and not adopted goes to unusedSheets. The pains
  // sheet and every further sheet (openSheet()) use it.
  // extra: more fields in the pointer (a further sheet's name), checked on every read. checkTitle: refuse a
  // spreadsheet titled otherwise than this store's title for it (the default, or the one the site gave). orHeader:
  // unless its header row is exactly these columns (the pains sheet, see painSheetId).
  // -> the spreadsheet id, or null; made: true when this call wrote a pointer; unused: a spreadsheet it made in vain.
  async #pointed(file, title, columns, create, extra = {}, { checkTitle = true, orHeader = false } = {}) {
    const session = this.#guarded;
    const valid = (cfg) => {
      if (cfg?.version !== 1 || !validId(cfg.spreadsheetId) || Object.entries(extra).some(([k, v]) => cfg[k] !== v)) invalidRecord();
      return cfg.spreadsheetId;
    };
    const cfg = await this.#g17(() => this.#appData.read(file));
    if (cfg) {
      const id = valid(cfg);
      if (checkTitle) await this.#checkTitle(file, id, title, orHeader ? columns : null);
      return { id };
    }
    if (!create) return { id: null };
    const made = await this.#g17(() => headedSheets(session, columns).create(title, columns.map(name => ({ name }))));
    if (!validId(made?.id)) throw new StoreError('Google did not return the new spreadsheet', { code: 'no_spreadsheet' });
    if (session !== this.#guarded) invalidRecord();
    await this.#g17(() => this.#appData.write(file, { version: 1, spreadsheetId: made.id, g17: G17_VERSION, ...extra }));
    // Our pointer must be listed; the oldest of that name (ours, or one another tab wrote first) is the one to use.
    const pointers = await this.#pointerFiles(file);
    if (!pointers.length) invalidRecord();
    const id = valid(await this.#g17(() => this.#appData.read(file)));
    if (id === made.id) {
      this.#titled.add(`${id}\n${title}`);
      return { id, made: true };
    }
    if (pointers.length < 2) invalidRecord(); // the read-back names another spreadsheet, yet ours is the only pointer
    if (checkTitle) await this.#checkTitle(file, id, title, orHeader ? columns : null);
    const unused = { file, spreadsheetId: made.id };
    this.unusedSheets.push(unused);
    return { id, made: true, unused };
  }
  async #pointedSheet(...args) { return (await this.#pointed(...args)).id; }

  // A further encrypted spreadsheet beside the answers (B13), under this sign-in and this key: no new scope, no second
  // consent. Its pointer is in app data (sheetFile: "<prefix>.sheet.<name>.json"); it is made on the first save. Its
  // header is checked on every read, as the answers sheet's is, and every answer is an enc3 cell made with the key in
  // memory (useKey: the visit's data key), bound to this spreadsheet's id, the row's id, the question id and saved_at.
  //   find()      -> its spreadsheet id, or null before the first save
  //   save(resp)  resp = { id, savedAt, label, answers: { <question id>: value } }; appends one row
  //   append([resp])  several rows in one append (B14's entry log), each checked as save() checks one
  //   list()      -> [resp]; without the key in memory, answers are null and listed in `locked`
  //   remove(ids) deletes those rows, each of which must open with the key; -> how many were removed
  //   reopen()    reads the pointer again and follows it (review HC56-2): -> { id, changed }. The spreadsheet the
  //               handle used before is remembered as a former one. A pointer gone is still sheet_changed.
  //   former()    -> [{ id, rows: [resp] }] read from each former spreadsheet, or { id, error } for one that cannot be
  //               read (gone, no access, a row that will not open), so a caller can copy its rows or say they are there
  // save and append also give unused: a spreadsheet this first save made, not used because another tab or device
  // had made one first (see #pointed). Refusals: sheet_changed, the pointer names another spreadsheet than when this
  // handle first read it (reopen(), or reload the page); wrong_sheet, the pointer names a spreadsheet not titled as
  // this one (the default title, or the one the site gave: both are checked, review HC53-2).
  openSheet(name, questions, { title, typedScore } = {}) {
    this.#ready();
    if (!this.user) throw new StoreError('sign in first', { code: 'not_signed_in' });
    const qs = sheetQuestions(questions);
    const typed = sheetTypedScore(typedScore, qs);
    const carrier = typed ? qs[0].id : null;
    const file = sheetFile(name, this.config.storePrefix ?? STORE_PREFIX);
    const named = sheetTitle(name, title, this.config);
    const header = headerRow(qs);
    // The spreadsheet this handle first found or made. The pointer is read again before every append and delete, and
    // one that names another spreadsheet since (set up again from another tab or device) is refused: reload the page.
    let known = null;
    const formerIds = [];
    const resolve = async (create) => {
      // A handle that has found its spreadsheet never makes another: a pointer gone since is a change too.
      const got = await this.#pointed(file, named, header, create && known === null, { sheet: name }, { checkTitle: true });
      if (known !== null && got.id !== known) sheetChanged();
      if (got.id) known = got.id;
      return got;
    };
    const find = async (create) => (await resolve(create)).id;
    const read = async (id, key) => {
      const rows = await this.#g17(() => headedSheets(this.#guarded, header).read(id));
      return readSealed(qs, header, rows.map((r) => header.map((h) => r[h] ?? '')), (cells) => fromRow(qs, header, cells, key, id));
    };
    return Object.freeze({
      name, file, title: named, questions: qs, typedScore: typed,
      find: async () => { this.#needDrive(); return find(false); },
      save: async (resp) => {
        this.#needDrive();
        checkSheetRow(qs, resp, typed);
        if (!this.key) throw new StoreError('the data key is needed first', { code: 'key_needed' });
        const { id, unused } = await resolve(true);
        const cells = await toRow(qs, resp, this.key, id, { sealed: true, carrier });
        const row = Object.fromEntries(header.map((h, i) => [h, cells[i]]));
        await this.#g17(() => headedSheets(this.#guarded, header).append(id, [row]));
        return { sheetId: id, updatedRange: `${name}: one row appended`, ...(unused ? { unused: unused.spreadsheetId } : {}) };
      },
      // Several rows in one append (B14: a burst of entries is one request): each checked as save() checks one.
      append: async (resps) => {
        this.#needDrive();
        checkSheetRows(qs, resps, typed);
        if (!this.key) throw new StoreError('the data key is needed first', { code: 'key_needed' });
        const { id, unused } = await resolve(true);
        const rows = [];
        for (const resp of resps) {
          const cells = await toRow(qs, resp, this.key, id, { sealed: true, carrier });
          rows.push(Object.fromEntries(header.map((h, i) => [h, cells[i]])));
        }
        await this.#g17(() => headedSheets(this.#guarded, header).append(id, rows));
        return { sheetId: id, updatedRange: `${name}: ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} appended`, ...(unused ? { unused: unused.spreadsheetId } : {}) };
      },
      list: async () => {
        this.#needUser();
        if (!this.driveGranted) return [];
        const id = await find(false);
        return id ? read(id, this.key) : [];
      },
      reopen: async () => {
        this.#needDrive();
        const got = await this.#pointed(file, named, header, false, { sheet: name }, { checkTitle: true });
        if (!got.id) sheetChanged();
        const changed = known !== null && got.id !== known;
        if (changed && !formerIds.includes(known)) formerIds.push(known);
        const at = formerIds.indexOf(got.id);
        if (at >= 0) formerIds.splice(at, 1); // pointed back to one used before: it is current again
        known = got.id;
        return { id: known, changed };
      },
      former: async () => {
        this.#needDrive();
        const out = [];
        for (const id of formerIds) {
          try { out.push({ id, rows: await read(id, this.key) }); }
          catch (err) {
            if (err?.status === 401 || err?.code === 'not_signed_in' || err?.code === 'account_mismatch') throw err;
            out.push({ id, error: err?.code || 'request' });
          }
        }
        return out;
      },
      remove: async (ids) => {
        this.#needDrive();
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length || !this.key) invalidRecord();
        const id = await find(false);
        if (!id) invalidRecord();
        const session = this.#guarded;
        const readRaw = this.#rawReader(session, id, header);
        const body = await readRaw();
        const targets = ids.map(rid => {
          const rows = body.filter(row => String(row?.[1] ?? '') === rid); // response_id follows G17's _row
          if (rows.length !== 1) invalidRecord();
          return rows[0];
        });
        for (const row of targets) {
          const cells = header.map((h, c) => String(row?.[c + 1] ?? ''));
          sealedRow(qs, header, cells);
          try { await fromRow(qs, header, cells, this.key, id); } catch { invalidRecord(); }
        }
        await this.#deleteRows(session, id, readRaw, targets);
        return targets.length;
      },
    });
  }
  // rows: [{ check_id, saved_at, entry, area, level, kind }], cells already encrypted by pain-store.mjs.
  // The pointer is read again first: a pains sheet set up again from another tab since id was read is refused.
  async appendPainRows(id, rows) {
    this.#needDrive();
    if (await this.painSheetId(false) !== id) sheetChanged();
    await this.#g17(() => this.#painSheets().append(id, rows));
  }
  async readPainRows(id) {
    this.#needDrive();
    return this.#g17(() => this.#painSheets().read(id));
  }
  // Report sharing (report-file.mjs) loads only when used; config.sharing false refuses it (a site without sharing).
  async shareSnapshot({ recipient, text }) {
    this.#needDrive();
    if (this.config.sharing === false) throw new StoreError('sharing is not offered on this site', { code: 'disabled' });
    const { shareSnapshot } = await import('./report-file.mjs');
    return shareSnapshot(this.#guarded, { recipient, text });
  }
  async revokeShare(share) {
    this.#needDrive();
    if (this.config.sharing === false) throw new StoreError('sharing is not offered on this site', { code: 'disabled' });
    const { revokeShare } = await import('./report-file.mjs');
    return revokeShare(this.#guarded, share);
  }
}

// The store a page should use: Google when asked for and the site's OAuth client is set, the demo twin otherwise.
export function createStore(config, questions, env) {
  if (config?.mode === 'google' && config.clientId) return new GoogleStore(config, { questions, env });
  return new DemoStore({ questions, storePrefix: config?.storePrefix ?? STORE_PREFIX });
}
