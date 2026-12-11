// Where a person's answers live. One interface, two back ends:
//
//   signIn()            -> { email, name }
//   signOut()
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

import { encryptField, decryptField, isEncrypted } from './crypto.mjs';

export const SCOPES = Object.freeze([
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file',
]);
export const NOT_CONFIGURED = "not configured: needs the site's own OAuth client";
export const KEY_FILE = 'health-check-key.json';
export const CONFIG_FILE = 'health-check-config.json';
export const SHEET_TAB = 'responses';
export const FIXED_COLUMNS = Object.freeze(['response_id', 'saved_at', 'label']);

export const headerRow = (questions) => [...FIXED_COLUMNS, ...questions.map((q) => q.id)];

// One response to one sheet row. Confidential answers become ciphertext cells; the rest stay clear.
export async function toRow(questions, resp, key) {
  const cells = [resp.id, resp.savedAt, resp.label || ''];
  for (const q of questions) {
    const v = resp.answers?.[q.id];
    if (v === undefined || v === null || v === '') { cells.push(''); continue; }
    if (q.confidential) {
      if (!key) throw new Error('confidential answers need the user key: unlock or create it first');
      cells.push(await encryptField(key, q.id, v));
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
export async function fromRow(questions, header, row, key) {
  const at = (name) => row[header.indexOf(name)];
  const resp = { id: at('response_id'), savedAt: at('saved_at'), label: at('label') || '', answers: {}, locked: [] };
  for (const q of questions) {
    const i = header.indexOf(q.id);
    const cell = i < 0 ? '' : row[i];
    if (q.confidential && isEncrypted(cell)) {
      if (key) resp.answers[q.id] = await decryptField(key, q.id, cell);
      else { resp.answers[q.id] = null; resp.locked.push(q.id); }
    } else resp.answers[q.id] = clearValue(q, cell);
  }
  return resp;
}

export class DemoStore {
  constructor({ questions } = {}) {
    if (!Array.isArray(questions)) throw new Error('DemoStore needs the questions');
    this.mode = 'demo';
    this.questions = questions;
    this.user = null;
    this.key = null;
    this.sheet = { title: 'Health check responses (demo twin)', tab: SHEET_TAB, values: [] };
    this.appData = new Map(); // file name -> JSON text, as in the Drive app data folder
  }
  #needUser() { if (!this.user) throw new Error('sign in first'); }
  async signIn() {
    this.user = { email: 'synthetic.user@example.invalid', name: 'Demo user (synthetic)', synthetic: true };
    if (this.sheet.values.length === 0) this.sheet.values.push(headerRow(this.questions));
    return { ...this.user };
  }
  async signOut() { this.user = null; this.key = null; }
  useKey(key) { this.key = key; }
  async saveResponse(resp) {
    this.#needUser();
    const row = await toRow(this.questions, resp, this.key);
    this.sheet.values.push(row);
    return { updatedRange: `${SHEET_TAB}!A${this.sheet.values.length}` };
  }
  async listResponses() {
    this.#needUser();
    const [header, ...rows] = this.sheet.values;
    const out = [];
    for (const row of rows) out.push(await fromRow(this.questions, header, row, this.key));
    return out;
  }
  async saveKey(blob) {
    this.#needUser();
    if (!blob || !blob.wrappedKey) throw new Error('only a wrapped key may be saved');
    this.appData.set(KEY_FILE, JSON.stringify(blob));
  }
  async loadKey() {
    this.#needUser();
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
// 1. Sign in with Google Identity Services, token model: google.accounts.oauth2.initTokenClient({ client_id,
//    scope: SCOPES.join(' '), callback }) then requestAccessToken(). The access token is kept in this object's
//    memory only and revoked on sign out (google.accounts.oauth2.revoke). GIS is loaded by the page from
//    https://accounts.google.com/gsi/client, which then needs adding to the page's script-src.
// 2. Who is signed in: GET https://www.googleapis.com/oauth2/v3/userinfo (openid email profile).
// 3. App data folder (drive.appdata, private to this app, hidden from the person's Drive view):
//    list   GET   https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='<file>'&fields=files(id,name)
//    read   GET   https://www.googleapis.com/drive/v3/files/<id>?alt=media
//    create POST  https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart  (parents: ['appDataFolder'])
//    update PATCH https://www.googleapis.com/upload/drive/v3/files/<id>?uploadType=media
//    Two files: health-check-key.json (the wrapped key) and health-check-config.json (the spreadsheet id).
// 4. The spreadsheet (drive.file: only files this app creates or the person opens with it):
//    create POST https://sheets.googleapis.com/v4/spreadsheets  (title, one tab "responses", then the header row)
//    append POST https://sheets.googleapis.com/v4/spreadsheets/<id>/values/responses!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS
//    read   GET  https://sheets.googleapis.com/v4/spreadsheets/<id>/values/responses!A1:ZZ
export class GoogleStore {
  static SCOPES = SCOPES;
  constructor(config = {}, { questions } = {}) {
    this.mode = 'google';
    this.config = { ...config };
    this.questions = questions || [];
    this.token = null; // in memory only
    this.user = null;
    this.key = null;
    this.spreadsheetId = null;
  }
  get scopes() { return [...SCOPES]; }
  #ready() { if (!this.config.clientId) throw new Error(NOT_CONFIGURED); }
  #needToken() { this.#ready(); if (!this.token) throw new Error('sign in first'); }

  async #api(url, init = {}) {
    this.#needToken();
    const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${this.token}`, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`Google answered ${r.status} for ${new URL(url).pathname}`);
    const type = r.headers.get('content-type') || '';
    return type.includes('json') ? r.json() : r.text();
  }

  async signIn() {
    this.#ready();
    const oauth2 = globalThis.google?.accounts?.oauth2;
    if (!oauth2) throw new Error('Google Identity Services is not loaded on this page');
    this.token = await new Promise((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: this.config.clientId,
        scope: SCOPES.join(' '),
        callback: (t) => (t && t.access_token ? resolve(t.access_token) : reject(new Error('no access token'))),
        error_callback: (e) => reject(new Error(e?.message || 'sign-in was cancelled')),
      });
      client.requestAccessToken();
    });
    const me = await this.#api('https://www.googleapis.com/oauth2/v3/userinfo');
    this.user = { email: me.email, name: me.name || me.email };
    await this.#ensureSpreadsheet();
    return { ...this.user };
  }

  async signOut() {
    const oauth2 = globalThis.google?.accounts?.oauth2;
    if (this.token && oauth2?.revoke) oauth2.revoke(this.token, () => {});
    this.token = null; this.user = null; this.key = null; this.spreadsheetId = null;
  }

  useKey(key) { this.key = key; }

  async #findAppFile(name) {
    const q = encodeURIComponent(`name='${name}'`);
    const list = await this.#api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name)`);
    return list.files?.[0] || null;
  }
  async #readAppFile(name) {
    const f = await this.#findAppFile(name);
    if (!f) return null;
    const body = await this.#api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`);
    return typeof body === 'string' ? JSON.parse(body) : body;
  }
  async #writeAppFile(name, obj) {
    const json = JSON.stringify(obj);
    const f = await this.#findAppFile(name);
    if (f) {
      return this.#api(`https://www.googleapis.com/upload/drive/v3/files/${f.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json });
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
    this.spreadsheetId = made.spreadsheetId;
    await this.#append([headerRow(this.questions)]);
    await this.#writeAppFile(CONFIG_FILE, { version: 1, spreadsheetId: this.spreadsheetId });
  }
  async #append(rows) {
    const range = encodeURIComponent(`${SHEET_TAB}!A1`);
    return this.#api(`https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows }),
    });
  }

  async saveResponse(resp) {
    this.#needToken();
    const r = await this.#append([await toRow(this.questions, resp, this.key)]);
    return { updatedRange: r.updates?.updatedRange };
  }
  async listResponses() {
    this.#needToken();
    const range = encodeURIComponent(`${SHEET_TAB}!A1:ZZ`);
    const got = await this.#api(`https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}/values/${range}`);
    const [header = [], ...rows] = got.values || [];
    const out = [];
    for (const row of rows) out.push(await fromRow(this.questions, header, row, this.key));
    return out;
  }
  async saveKey(blob) {
    this.#needToken();
    if (!blob || !blob.wrappedKey) throw new Error('only a wrapped key may be saved');
    await this.#writeAppFile(KEY_FILE, blob);
  }
  async loadKey() { this.#needToken(); return this.#readAppFile(KEY_FILE); }
}

// The store a page should use: Google only when the site's own OAuth client is set, the demo twin otherwise.
export function createStore(config, questions) {
  if (config?.mode === 'google' && config.clientId) return new GoogleStore(config, { questions });
  return new DemoStore({ questions });
}
