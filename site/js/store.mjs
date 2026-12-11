// Where a person's answers live. One interface, two back ends:
//
//   signIn()            -> { email, name }   identity only (openid email profile), no Drive access yet
//   grantDrive()        asks for Drive access (drive.appdata and drive.file); call it from a user action, such as Save
//   signOut()
//   keyOwner            what the wrapped key is bound to: the Google account's sub, or "demo"
//   sheetId             what each encrypted cell is bound to: the spreadsheet id, or "demo"
//   useKey(cryptoKey)   the person's unwrapped user key, kept in memory only
//   saveResponse(resp)  resp = { id, savedAt, label, answers: { <question id>: value } }
//   listResponses()     -> [resp], confidential answers decrypted when the key is in memory
//   saveKey(blob)       the WRAPPED user key (from crypto.mjs), never the clear key
//   loadKey()           -> blob or null
//
// DemoStore is an in-memory twin of what GoogleStore will write: a spreadsheet (a header row, then one row per
// response) and the Drive app data folder (named files). It uses no browser storage of any kind: everything lives
// in this page's memory and is gone when the page is closed or reloaded.
//
// GoogleStore is a stub until the site has its own OAuth client. It documents the calls it will make and throws
// "not configured" while config.clientId is empty.
//
// Every error here is a StoreError with a short `code` (and, for an answer from Google, its HTTP `status`).

import { encryptField, decryptField, isEncrypted } from './crypto.mjs';

const DRIVE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
// The only five scopes this site may ever hold.
export const SCOPES = Object.freeze(['openid', 'email', 'profile', DRIVE_APPDATA, DRIVE_FILE]);
// Asked for at sign-in: who you are, nothing else.
export const SIGN_IN_SCOPES = Object.freeze(['openid', 'email', 'profile']);
// Asked for later, from a user action (Save): the app data folder and the files this app makes.
export const DRIVE_SCOPES = Object.freeze([DRIVE_APPDATA, DRIVE_FILE]);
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
export const KEY_FILE = 'health-check-key.json';
export const CONFIG_FILE = 'health-check-config.json';
export const SHEET_TAB = 'responses';
export const FIXED_COLUMNS = Object.freeze(['response_id', 'saved_at', 'label']);

export const headerRow = (questions) => [...FIXED_COLUMNS, ...questions.map((q) => q.id)];

// One response to one sheet row. Confidential answers become ciphertext cells, bound to the sheet, the response id
// and the question id; the rest stay clear.
export async function toRow(questions, resp, key, sheet) {
  const cells = [resp.id, resp.savedAt, resp.label || ''];
  for (const q of questions) {
    const v = resp.answers?.[q.id];
    if (v === undefined || v === null || v === '') { cells.push(''); continue; }
    if (q.confidential) {
      if (!key) throw new StoreError('confidential answers need the user key: unlock or create it first', { code: 'key_needed' });
      cells.push(await encryptField(key, { sheet, responseId: String(resp.id), fieldId: q.id }, v));
    } else if (q.type === 'boolean') cells.push(v ? 'yes' : 'no');
    else cells.push(v);
  }
  return cells;
}

const clearValue = (q, cell) => {
  if (cell === '' || cell === undefined || cell === null) return null;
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
    if (q.confidential && isEncrypted(cell)) {
      if (key) resp.answers[q.id] = await decryptField(key, { sheet, responseId: String(resp.id), fieldId: q.id }, cell);
      else { resp.answers[q.id] = null; resp.locked.push(q.id); }
    } else resp.answers[q.id] = clearValue(q, cell);
  }
  return resp;
}

export class DemoStore {
  constructor({ questions } = {}) {
    if (!Array.isArray(questions)) throw new StoreError('DemoStore needs the questions', { code: 'bad_setup' });
    this.mode = 'demo';
    this.questions = questions;
    this.user = null;
    this.key = null;
    this.sheet = { title: 'Health check responses (demo twin)', tab: SHEET_TAB, values: [] };
    this.appData = new Map(); // file name -> JSON text, as in the Drive app data folder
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
  // For the demo page: a copy of the twin sheet and app data, exactly as stored.
  snapshot() {
    const [header = [], ...rows] = this.sheet.values;
    return { header: [...header], rows: rows.map((r) => [...r]), appData: Object.fromEntries(this.appData) };
  }
}

// GoogleStore: the person's own Google account as the only store. What it will do once the site has its own
// OAuth client (an outline: it has not been run against Google yet):
//
// 1. Sign in with Google Identity Services, token model, identity only: google.accounts.oauth2.initTokenClient({
//    client_id, scope: 'openid email profile', include_granted_scopes: false, callback }) then requestAccessToken().
//    The token is kept in this object's memory only and revoked on sign out (google.accounts.oauth2.revoke). GIS is
//    loaded by the page from https://accounts.google.com/gsi/client, which then needs adding to the page's script-src.
// 2. Who is signed in: GET https://www.googleapis.com/oauth2/v3/userinfo (sub, email, name). The sub binds the key.
// 3. Later, from a user action (Save): a second token request for drive.appdata and drive.file only, again with
//    include_granted_scopes: false. After every token, the granted scopes are checked: a token holding any scope
//    beyond the five allowed is revoked and refused; one missing a scope asked for fails at once with a clear message.
// 4. App data folder (drive.appdata, private to this app, hidden from the person's Drive view):
//    list   GET   https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='<file>' and trashed = false&fields=files(id,name)
//    read   GET   https://www.googleapis.com/drive/v3/files/<id>?alt=media
//    create POST  https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart  (parents: ['appDataFolder'])
//    update PATCH https://www.googleapis.com/upload/drive/v3/files/<id>?uploadType=media
//    Two files: health-check-key.json (the wrapped key) and health-check-config.json (the spreadsheet id).
// 5. The spreadsheet (drive.file: only files this app creates or the person opens with it):
//    create POST https://sheets.googleapis.com/v4/spreadsheets  (title, one tab "responses", then the header row)
//    append POST https://sheets.googleapis.com/v4/spreadsheets/<id>/values/responses!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS
//    read   GET  https://sheets.googleapis.com/v4/spreadsheets/<id>/values/responses!A1:ZZ?valueRenderOption=UNFORMATTED_VALUE
// The token only ever goes to https://www.googleapis.com and https://sheets.googleapis.com (googleFetch).
export class GoogleStore {
  static SCOPES = SCOPES;
  constructor(config = {}, { questions } = {}) {
    this.mode = 'google';
    this.config = { ...config };
    this.questions = questions || [];
    this.token = null; // in memory only: the identity token, then the Drive token
    this.user = null;
    this.key = null;
    this.spreadsheetId = null;
    this.driveGranted = false;
  }
  get scopes() { return [...SCOPES]; }
  get sheetId() { if (!this.spreadsheetId) throw new StoreError('no spreadsheet yet: Drive access comes first', { code: 'drive_not_granted' }); return this.spreadsheetId; }
  get keyOwner() { if (!this.user?.sub) throw new StoreError('sign in first', { code: 'not_signed_in' }); return this.user.sub; }
  #ready() { if (!this.config.clientId) throw new StoreError(NOT_CONFIGURED, { code: 'not_configured' }); }
  #needToken() { this.#ready(); if (!this.token) throw new StoreError('sign in first', { code: 'not_signed_in' }); }
  #needDrive() {
    this.#needToken();
    if (!this.driveGranted) throw new StoreError('Drive access is needed first: it is asked for when you save', { code: 'drive_not_granted' });
  }

  #api(url, init = {}) { this.#needToken(); return googleFetch(this.token, url, init); }

  #oauth2() {
    const oauth2 = globalThis.google?.accounts?.oauth2;
    if (!oauth2) throw new StoreError('Google Identity Services is not loaded on this page', { code: 'gis_missing' });
    return oauth2;
  }
  // One token for exactly `scopes`, checked before it is kept. requestAccessToken runs straight away, inside the
  // user action that called this, so the browser lets Google's pop-up open.
  async #requestToken(scopes) {
    const oauth2 = this.#oauth2();
    const t = await new Promise((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: this.config.clientId,
        scope: scopes.join(' '),
        include_granted_scopes: false,
        callback: (r) => (r && r.access_token ? resolve(r) : reject(new StoreError(r?.error_description || r?.error || 'no access token', { code: 'no_token' }))),
        error_callback: (e) => reject(new StoreError(e?.message || 'sign-in was cancelled', { code: 'sign_in_cancelled' })),
      });
      client.requestAccessToken();
    });
    try {
      checkGrantedScopes(t.scope, scopes);
    } catch (err) {
      if (oauth2.revoke) oauth2.revoke(t.access_token, () => {});
      throw err;
    }
    return t.access_token;
  }

  async signIn() {
    this.#ready();
    this.token = await this.#requestToken([...SIGN_IN_SCOPES]);
    const me = await this.#api('https://www.googleapis.com/oauth2/v3/userinfo');
    if (!me?.sub) throw new StoreError('Google did not say who is signed in', { code: 'no_user' });
    this.user = { sub: me.sub, email: me.email, name: me.name || me.email };
    return { email: this.user.email, name: this.user.name };
  }

  // Ask for Drive access. Call it from a user action (the Save button), never at page load.
  async grantDrive() {
    this.#needToken();
    if (this.driveGranted) return [...DRIVE_SCOPES];
    // Ask for identity and Drive scopes together, and do not revoke the earlier token: Google's revoke removes the
    // app's whole grant, which would cancel the Drive access just given (cl-1.google.dev re-review R1, 746f565).
    this.token = await this.#requestToken([...SIGN_IN_SCOPES, ...DRIVE_SCOPES]);
    this.driveGranted = true;
    await this.#ensureSpreadsheet();
    return [...DRIVE_SCOPES];
  }

  async signOut() {
    const oauth2 = globalThis.google?.accounts?.oauth2;
    if (this.token && oauth2?.revoke) oauth2.revoke(this.token, () => {});
    this.token = null; this.user = null; this.key = null; this.spreadsheetId = null; this.driveGranted = false;
  }

  useKey(key) { this.key = key; }

  async #findAppFile(name) {
    const q = encodeURIComponent(`name='${name}' and trashed = false`);
    const list = await this.#api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name)`);
    return list.files?.[0] || null;
  }
  async #readAppFile(name) {
    const f = await this.#findAppFile(name);
    if (!f) return null;
    const body = await this.#api(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
    return typeof body === 'string' ? JSON.parse(body) : body;
  }
  async #writeAppFile(name, obj) {
    const json = JSON.stringify(obj);
    const f = await this.#findAppFile(name);
    if (f) {
      return this.#api(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(f.id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json });
    }
    const boundary = `hc${globalThis.crypto.randomUUID()}`;
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n`
      + `--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
    return this.#api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }

  async #ensureSpreadsheet() {
    const cfg = await this.#readAppFile(CONFIG_FILE);
    if (cfg?.spreadsheetId) { this.spreadsheetId = cfg.spreadsheetId; return; }
    const made = await this.#api('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ properties: { title: this.config.spreadsheetTitle || 'Health check responses' }, sheets: [{ properties: { title: SHEET_TAB } }] }),
    });
    if (!made?.spreadsheetId) throw new StoreError('Google did not return the new spreadsheet', { code: 'no_spreadsheet' });
    this.spreadsheetId = made.spreadsheetId;
    await this.#append([headerRow(this.questions)]);
    await this.#writeAppFile(CONFIG_FILE, { version: 1, spreadsheetId: this.spreadsheetId });
  }
  #sheetUrl(rest) { return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(this.sheetId)}/values/${rest}`; }
  async #append(rows) {
    const range = encodeURIComponent(`${SHEET_TAB}!A1`);
    return this.#api(this.#sheetUrl(`${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows }),
    });
  }

  async saveResponse(resp) {
    this.#needDrive();
    const r = await this.#append([await toRow(this.questions, resp, this.key, this.sheetId)]);
    return { updatedRange: r.updates?.updatedRange };
  }
  async listResponses() {
    this.#needToken();
    if (!this.driveGranted) return [];
    const range = encodeURIComponent(`${SHEET_TAB}!A1:ZZ`);
    const got = await this.#api(this.#sheetUrl(`${range}?valueRenderOption=UNFORMATTED_VALUE`));
    const [header = [], ...rows] = got.values || [];
    const out = [];
    for (const row of rows) out.push(await fromRow(this.questions, header, row, this.key, this.sheetId));
    return out;
  }
  async saveKey(blob) {
    this.#needDrive();
    if (!blob || !blob.wrappedKey) throw new StoreError('only a wrapped key may be saved', { code: 'key_not_wrapped' });
    await this.#writeAppFile(KEY_FILE, blob);
  }
  async loadKey() { this.#needDrive(); return this.#readAppFile(KEY_FILE); }
}

// The store a page should use: Google only when the site's own OAuth client is set, the demo twin otherwise.
export function createStore(config, questions) {
  if (config?.mode === 'google' && config.clientId) return new GoogleStore(config, { questions });
  return new DemoStore({ questions });
}
