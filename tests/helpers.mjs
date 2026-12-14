// Shared test helpers: the questions, read from disk (no network).
import { readFileSync } from 'node:fs';
export const root = new URL('../', import.meta.url);
export const readJSON = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
export const questionsDoc = readJSON('site/api/latest/data/questions.json');
export const questions = questionsDoc.questions;

// A minimal in-memory stand-in for the browser storage that site/api/latest/device.mjs uses (Node has neither):
// localStorage, and indexedDB.open / deleteDatabase with one object store, get, put and delete. Also sessionStorage
// (`tab`), where G17 v0.9.0 keeps the sealed sign-in of this tab (config.staySignedIn); a new visit() in the same test
// is a reload in the same tab.
export function installDeviceStorage(t) {
  const databases = new Map(), items = new Map(), tab = new Map(), state = { failLocal: false, failDelete: false };
  const later = fn => setTimeout(fn, 0);
  const localStorage = {
    getItem(k) { if (state.failLocal) throw Error('SecurityError'); return items.has(k) ? items.get(k) : null; },
    setItem(k, v) { if (state.failLocal) throw Error('SecurityError'); items.set(k, String(v)); },
    removeItem(k) { if (state.failLocal) throw Error('SecurityError'); items.delete(k); },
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
              get: id => ({ result: entries.get(id) }),
              put: (value, id) => write(() => (entries.set(id, value), { result: id })),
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
