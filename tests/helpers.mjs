// Shared test helpers: the questions, read from disk (no network).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
export const root = new URL('../', import.meta.url);
export const readJSON = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
export const questionsDoc = readJSON('site/api/latest/data/questions.json');
export const questions = questionsDoc.questions;

// A minimal in-memory stand-in for the browser storage that site/api/latest/device.mjs uses (Node has neither):
// localStorage (`items`, where G17 v0.10.0 persist 'device' keeps the sealed sign-in of this browser,
// config.staySignedIn), and indexedDB.open / deleteDatabase with one object store, get, put, add and delete. Also
// sessionStorage (`tab`). A new visit() in the same test is a reload; clearing `tab` first is a new tab or a browser
// restart.
export function installDeviceStorage(t) {
  const databases = new Map(), items = new Map(), tab = new Map(), state = { failLocal: false, failDelete: false };
  const later = fn => setTimeout(fn, 0);
  const localStorage = {
    getItem(k) { if (state.failLocal) throw Error('SecurityError'); return items.has(k) ? items.get(k) : null; },
    setItem(k, v) { if (state.failLocal) throw Error('SecurityError'); items.set(k, String(v)); },
    removeItem(k) { if (state.failLocal) throw Error('SecurityError'); items.delete(k); },
    get length() { if (state.failLocal) throw Error('SecurityError'); return items.size; },
    key(i) { if (state.failLocal) throw Error('SecurityError'); return [...items.keys()][i] ?? null; },
  };
  const sessionStorage = {
    getItem: k => (tab.has(k) ? tab.get(k) : null),
    setItem(k, v) { tab.set(k, String(v)); },
    removeItem(k) { tab.delete(k); },
  };
  const indexedDB = {
    open(name) {
      const request = {};
      later(() => {
        const fresh = !databases.has(name);
        if (fresh) databases.set(name, new Map());
        const stores = databases.get(name);
        request.result = {
          createObjectStore(store) { stores.set(store, new Map()); },
          transaction(store, mode) {
            const entries = stores.get(store);
            if (!entries) throw Error('NotFoundError');
            const write = fn => { if (mode !== 'readwrite') throw Error('ReadOnlyError'); return fn(); };
            const tx = { objectStore: () => ({
              // A request's onsuccess runs before the transaction completes, as in IndexedDB (so a put made in it is
              // part of the same transaction).
              get: id => { const r = { result: entries.get(id) }; queueMicrotask(() => r.onsuccess?.()); return r; },
              put: (value, id) => write(() => (entries.set(id, value), { result: id })),
              // add: as put, but a key already there is an error (the transaction fails), as in IndexedDB.
              add: (value, id) => write(() => { if (entries.has(id)) throw Error('ConstraintError'); entries.set(id, value); return { result: id }; }),
              delete: id => write(() => (entries.delete(id), { result: undefined })),
            }) };
            later(() => tx.oncomplete?.());
            return tx;
          },
          close() {},
        };
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
    deleteDatabase(name) {
      if (state.failDelete) throw Error('SecurityError');
      const request = {};
      later(() => { databases.delete(name); request.onsuccess?.(); });
      return request;
    },
  };
  const prior = { localStorage: globalThis.localStorage, indexedDB: globalThis.indexedDB, sessionStorage: globalThis.sessionStorage };
  for (const [name, value] of Object.entries({ localStorage, indexedDB, sessionStorage })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  t.after(() => {
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete globalThis[name];
      else Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
  });
  // Everything left behind: the marker, this tab's items and each stored entry in every database.
  const leftovers = () => [...items.keys(), ...[...tab.keys()].map(k => 'tab/' + k), ...[...databases].flatMap(([db, stores]) =>
    [...stores].flatMap(([store, entries]) => [...entries.keys()].map(id => db + '/' + store + '/' + id)))];
  return { databases, items, tab, state, leftovers };
}

// The in-memory stand-in for Google that the store tests use (google.accounts.oauth2, Drive app data, Sheets).
// The stand-in. grant(scope) says what Google grants for a request; account(n) says which account answers the nth
// token request (1-based). prefix: the tokens' prefix (G17 keeps a token in a tab only if it has 10 characters or more,
// as Google's always do).
export function fakeGoogle({ grant = (scope) => scope, account = () => 'synthetic-sub-0001', prefix = 'token-' } = {}) {
  const log = { tokenRequests: [], fetches: [], revoked: [] };
  const tokens = new Map(); // token -> account sub
  const files = new Map(); // app data: id -> { name, content }
  const sheets = new Map(); // spreadsheet id -> rows
  const titles = new Map(); // spreadsheet id -> title
  let n = 0, ids = 0, writes = 0;
  // Drive's modifiedTime: a new one on each create and each replace of an app data file (review HC62-1).
  const modified = () => new Date(Date.UTC(2026, 11, 14, 10, 0, 0, ++writes)).toISOString();
  const gis = {
    initTokenClient(cfg) {
      return { requestAccessToken() {
        log.tokenRequests.push({ scope: cfg.scope, include_granted_scopes: cfg.include_granted_scopes, client_id: cfg.client_id });
        const t = `${prefix}${++n}`;
        tokens.set(t, account(n));
        cfg.callback({ access_token: t, expires_in: 3599, scope: grant(cfg.scope), token_type: 'Bearer' });
      } };
    },
    revoke(t, done) { log.revoked.push(t); tokens.delete(t); done?.(); },
  };
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const auth = new Headers(init.headers).get('Authorization') || '';
    const method = init.method || 'GET';
    log.fetches.push({ url, method, auth, body: init.body });
    const who = tokens.get(auth.replace(/^Bearer /, ''));
    if (!who) return json({ error: { code: 401, message: 'invalid token' } }, 401);
    const path = decodeURIComponent(u.pathname);
    if (path === '/oauth2/v3/userinfo') return json({ sub: log.userinfoSub ?? who, email: `${log.userinfoSub ?? who}@example.invalid`, name: 'Test Person 01' });
    // G17's account check (account: 'verified', used with persist 'device'), at Google's OpenID userinfo address.
    if (u.hostname === 'openidconnect.googleapis.com' && path === '/v1/userinfo') return json({ sub: who, email: `${who}@example.invalid`, email_verified: true });
    if (path === '/drive/v3/files' && method === 'GET') {
      assert.equal(u.searchParams.get('spaces'), 'appDataFolder');
      const name = /^name = '([^']+)' and trashed = false$/.exec(u.searchParams.get('q'))[1];
      // Drive's order is not promised: the stand-in lists newest first, so a store that took files[0] would be wrong.
      return json({ files: [...files].filter(([, f]) => f.name === name).reverse().map(([id, f]) => ({ id, name: f.name, ...(f.createdTime ? { createdTime: f.createdTime } : {}),
        ...(f.modifiedTime ? { modifiedTime: f.modifiedTime } : {}) })) });
    }
    if (path.startsWith('/drive/v3/files/') && u.searchParams.get('alt') === 'media') return json(JSON.parse(files.get(path.split('/').pop()).content));
    if (path === '/upload/drive/v3/files' && method === 'POST') {
      const boundary = /boundary=(.+)$/.exec(new Headers(init.headers).get('Content-Type'))[1];
      const parts = init.body.split(`--${boundary}`).slice(1, 3).map((p) => p.split('\r\n\r\n')[1].replace(/\r\n$/, ''));
      const meta = JSON.parse(parts[0]);
      const id = `file-${++ids}`;
      files.set(id, { name: meta.name, parents: meta.parents, content: parts[1], createdTime: new Date(Date.UTC(2026, 11, 14, 9, 0, 0, ids)).toISOString(), modifiedTime: modified() });
      return json({ id, name: meta.name });
    }
    if (path.startsWith('/drive/v3/files/') && method === 'DELETE') { files.delete(path.split('/').pop()); return new Response(null, { status: 204 }); }
    if (path.startsWith('/upload/drive/v3/files/') && method === 'PATCH') {
      const f = files.get(path.split('/').pop());
      f.content = init.body;
      f.modifiedTime = modified();
      return json({ id: path.split('/').pop() });
    }
    if (path === '/v4/spreadsheets' && method === 'POST') {
      const id = `synthetic-sheet-${++ids}`;
      sheets.set(id, []);
      titles.set(id, JSON.parse(init.body || '{}')?.properties?.title);
      return json({ spreadsheetId: id, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}` });
    }
    const meta = /^\/v4\/spreadsheets\/([^/:]+)$/.exec(path);
    if (meta && method === 'GET' && sheets.has(meta[1]) && u.searchParams.get('fields') === 'properties.title') return json({ properties: { title: titles.get(meta[1]) } });
    const m = /^\/v4\/spreadsheets\/([^/]+)\/values\/(.+)$/.exec(path);
    if (m) {
      const rows = sheets.get(m[1]);
      if (m[2].endsWith(':append')) {
        assert.equal(u.searchParams.get('valueInputOption'), 'RAW');
        rows.push(...JSON.parse(init.body).values);
        return json({ updates: { updatedRows: 1 } });
      }
      if (m[2] === 'data!1:1') return json({ values: rows.slice(0, 1) });
      assert.equal(u.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE');
      return json({ values: rows });
    }
    return json({ error: { code: 404, message: 'not found here' } }, 404);
  };
  return { log, env: { gis, fetch }, files, sheets, titles };
}
