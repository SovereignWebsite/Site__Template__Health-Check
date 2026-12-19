// Where a person's data is kept: one contract for every place (API v0.10, Dinis, 19 Dec 2026: "natively across the
// board support the 2 modes, which is local storage and G drive [...] we could even have other storage that we can
// support"). Design: Site__Agent__Health site/factory/dinis-cruz/cl-8/health.template/designs/2026-12-19-storage-two-backends.md.
//
// A backend keeps two kinds of thing for one person on one site, and knows nothing of questions, scores or keys:
//   documents  small named JSON values (the store's config, the data key record, person keys, devices, questions,
//              grants), each with an opaque version so a write can refuse when another tab or device wrote first
//   tables     rows with fixed columns; the first column is the row id; every cell is a string the health store has
//              already encrypted where it must be (a backend never sees a clear confidential answer)
//
// The contract (checkBackend() holds a backend to it; tests/backend-contract.mjs runs the same tests on every one):
//   id                         'memory' | 'local' | 'gdrive' (others later)
//   label                      for people: where the data is, in a few words
//   needsSignIn                true when connect() asks the person to sign in somewhere
//   connect({ interactive })   opens the backend; interactive is true only inside a tap (a window may open)
//   disconnect()               ends the session; what is kept stays kept (a memory backend keeps it until the page closes)
//   connected                  true between connect() and disconnect()
//   where()                    -> { place, owner, detail }: words for the "where your data lives" line, never an id
//   readDoc(name, { signal })                -> { value, version } or null
//   writeDoc(name, value, { expect, signal }) -> { version }. expect undefined: no check; null: only if none exists;
//                                              a version: only if that is still the current one. Else code 'changed'.
//   removeDoc(name, { signal })               -> true if one was removed
//   table(name, columns)        -> a handle: { name, columns, find(), append(rows), list(), remove(ids), reopen() }
//       find({ signal })        -> the table's id, or null before its first append
//       append(rows, { signal }) rows: [{ <column>: string }], all checked before any is kept; -> { id, added }
//       list({ signal })        -> [{ <column>: string }], oldest first, copies
//       remove(ids, { signal }) each id must be there exactly once, else nothing is removed; -> how many
//       reopen({ signal })      -> { id, changed }: follows the table if another tab or device set it up again
//   inspect({ signal })        -> { backend, documents: [{ name, bytes }], tables: [{ name, id, columns, rows }] }:
//                                 names and sizes only, never contents or key material
//   erase({ signal })          removes everything this site keeps in this backend; the page asks the person first
//
// Every failure is a BackendError with a code from BACKEND_CODES. Every call takes an optional AbortSignal.
// Outcomes of a failure (review SC-R1, cl-8.programme.dev gen 3):
//   aborted before it started   'aborted', and nothing changed
//   aborted, 'timeout' or 'unavailable' once a request has left (a network backend)
//                               the outcome is unknown: the place may have applied the write. The caller reads again
//                               before retrying. writeDoc's expect and append's duplicate-row refusal make most
//                               retries safe: a write that did land is refused rather than made twice.
// Document values are plain JSON: objects, arrays, strings, finite numbers, booleans and null. Symbol keys are not
// kept (JSON drops them), so a value with one is refused rather than changed silently (review SC-R2).

export const BACKEND_CODES = Object.freeze([
  'aborted',        // the caller's signal was aborted
  'not_connected',  // connect() first
  'bad_name',       // a document or table name outside NAME
  'bad_columns',    // columns not distinct names matching COLUMN, or more than MAX_COLUMNS
  'bad_row',        // a row without exactly the table's columns, a cell not a string or too long, a bad or repeated id
  'bad_value',      // a document value that is not plain JSON, or larger than MAX_DOC_BYTES
  'duplicate_row',  // an appended row id that the table already holds
  'missing_row',    // remove(): an id not in the table exactly once
  'changed',        // writeDoc(): another tab or device wrote since `expect`
  'columns_differ', // table(): the table exists with other columns
  'timeout',        // a request took longer than the backend's time limit
  'quota',          // the place refused for space or rate
  'unavailable',    // the place could not be reached
  'refused',        // the person or the place refused access
]);

export class BackendError extends Error {
  constructor(code, message, { status } = {}) {
    super(message);
    this.name = 'BackendError';
    // An unknown code is a mistake in a backend, not a failure of the place: refused loudly (review SC-R3).
    if (!BACKEND_CODES.includes(code)) throw new TypeError(`Not a backend error code: ${code}`);
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}
const fail = (code, message) => { throw new BackendError(code, message); };

export const NAME = /^[a-z][a-z0-9]*(?:[-.][a-z0-9]+)*$/;
export const NAME_MAX = 64;
export const COLUMN = /^[a-z_][a-z0-9_]*$/;
export const MAX_COLUMNS = 200;
export const ROW_ID = /^[a-zA-Z0-9_-]{1,256}$/;
// Google Sheets' own limit for one cell; every backend keeps to it so data can move between them.
export const MAX_CELL = 50000;
export const MAX_DOC_BYTES = 256 * 1024;

export function checkName(name) {
  if (typeof name !== 'string' || name.length > NAME_MAX || !NAME.test(name)) fail('bad_name', 'A document or table name must be lower case letters, digits, dots and dashes.');
  return name;
}
export function checkColumns(columns) {
  if (!Array.isArray(columns) || !columns.length || columns.length > MAX_COLUMNS ||
      columns.some((c) => typeof c !== 'string' || !COLUMN.test(c)) || new Set(columns).size !== columns.length) {
    fail('bad_columns', 'Columns must be distinct lower case names, the first being the row id.');
  }
  return Object.freeze([...columns]);
}
// Rows for one append: each with exactly these columns, string cells, a valid id not repeated within the batch.
export function checkRows(columns, rows) {
  if (!Array.isArray(rows) || !rows.length) fail('bad_row', 'Append at least one row.');
  const ids = new Set();
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail('bad_row', 'A row must be an object of cells.');
    const keys = Object.keys(row);
    if (keys.length !== columns.length || columns.some((c) => !Object.hasOwn(row, c))) fail('bad_row', 'A row must have exactly the table\'s columns.');
    const out = {};
    for (const c of columns) {
      const v = row[c]; // read once: what is checked is what is kept
      if (typeof v !== 'string' || v.length > MAX_CELL) fail('bad_row', 'Every cell must be text of at most 50,000 characters.');
      out[c] = v;
    }
    const id = out[columns[0]];
    if (!ROW_ID.test(id) || ids.has(id)) fail('bad_row', 'Each row needs its own id.');
    ids.add(id);
    return out;
  });
}
const MAX_DEPTH = 32;
// Copies a value as plain JSON, reading each property once, with a budget of nodes so a value full of shared
// references cannot make the check run for ever (review SC-R2). -> the copy, or fail('bad_value').
function plainCopy(value) {
  let budget = MAX_DOC_BYTES; // every node costs at least one byte of JSON, so more nodes than bytes is too large
  const bad = () => fail('bad_value', 'A document must be plain JSON.');
  const walk = (v, depth) => {
    if (--budget < 0) fail('bad_value', 'A document is too large.');
    if (depth > MAX_DEPTH) bad();
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : bad();
    if (Array.isArray(v)) {
      const out = [];
      for (let i = 0; i < v.length; i++) out.push(walk(v[i], depth + 1));
      return out;
    }
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      if (Object.getOwnPropertySymbols(v).length) bad();
      const out = {};
      for (const k of Object.keys(v)) out[k] = walk(v[k], depth + 1);
      return out;
    }
    return bad();
  };
  return walk(value, 0);
}
// A document value as JSON text: plain JSON only, at most MAX_DOC_BYTES as UTF-8 text.
export function docText(value) {
  const text = JSON.stringify(plainCopy(value));
  if (new TextEncoder().encode(text).length > MAX_DOC_BYTES) fail('bad_value', 'A document is too large.');
  return text;
}
export function checkSignal(signal) {
  if (signal?.aborted) fail('aborted', 'Stopped before it started.');
}

const FIELDS = ['id', 'label', 'needsSignIn'];
const CALLS = ['connect', 'disconnect', 'where', 'readDoc', 'writeDoc', 'removeDoc', 'table', 'inspect', 'erase'];
// Holds an object to the contract's shape (not its behaviour: tests/backend-contract.mjs does that). -> the backend.
export function checkBackend(b) {
  if (!b || typeof b !== 'object') throw new TypeError('A backend must be an object.');
  if (typeof b.id !== 'string' || !NAME.test(b.id)) throw new TypeError('A backend needs an id.');
  if (typeof b.label !== 'string' || !b.label.trim()) throw new TypeError('A backend needs a label for people.');
  if (typeof b.needsSignIn !== 'boolean') throw new TypeError('A backend must say whether it needs a sign-in.');
  for (const f of CALLS) if (typeof b[f] !== 'function') throw new TypeError(`A backend needs ${f}().`);
  if (typeof b.connected !== 'boolean') throw new TypeError('A backend must say whether it is connected.');
  return b;
}
export const BACKEND_FIELDS = Object.freeze([...FIELDS, 'connected', ...CALLS]);

// This page's memory: the twin every other backend is tested against. Nothing is written to the browser; everything
// is gone when the page is closed or reloaded. id: 'memory' unless another is given (a test may name it).
export function memoryBackend({ id = 'memory', label = 'In this page only: gone when you close or reload it' } = {}) {
  const docs = new Map();   // name -> { text, version }
  const tables = new Map(); // name -> { id, columns, rows: [row] }
  let connected = false, writes = 0, made = 0;
  const version = () => `m${++writes}`;
  const ready = (signal) => {
    checkSignal(signal);
    if (!connected) fail('not_connected', 'Open this storage first.');
  };
  const sameColumns = (a, b) => a.length === b.length && a.every((c, i) => c === b[i]);

  const backend = {
    id, label, needsSignIn: false,
    get connected() { return connected; },
    async connect({ signal } = {}) { checkSignal(signal); connected = true; return { connected: true }; },
    async disconnect() { connected = false; },
    where() {
      return { place: 'memory', owner: null, detail: 'Kept in this page\'s memory only. Closing or reloading the page removes it.' };
    },
    async readDoc(name, { signal } = {}) {
      ready(signal);
      const d = docs.get(checkName(name));
      return d ? { value: JSON.parse(d.text), version: d.version } : null;
    },
    async writeDoc(name, value, { expect, signal } = {}) {
      ready(signal);
      checkName(name);
      const text = docText(value);
      const now = docs.get(name);
      if (expect !== undefined && expect !== (now ? now.version : null)) fail('changed', 'This was changed in another tab or on another device since it was read.');
      const v = version();
      docs.set(name, { text, version: v });
      return { version: v };
    },
    async removeDoc(name, { signal } = {}) {
      ready(signal);
      return docs.delete(checkName(name));
    },
    table(name, columns) {
      checkName(name);
      const cols = checkColumns(columns);
      const held = () => {
        const t = tables.get(name);
        if (t && !sameColumns(t.columns, cols)) fail('columns_differ', 'This table is kept with other columns.');
        return t;
      };
      return Object.freeze({
        name, columns: cols,
        async find({ signal } = {}) { ready(signal); return held()?.id ?? null; },
        async append(rows, { signal } = {}) {
          ready(signal);
          const clean = checkRows(cols, rows);
          let t = held();
          if (t) {
            const have = new Set(t.rows.map((r) => r[cols[0]]));
            if (clean.some((r) => have.has(r[cols[0]]))) fail('duplicate_row', 'A row with this id is already kept.');
          } else {
            t = { id: `${id}-${name}-${++made}`, columns: cols, rows: [] };
            tables.set(name, t);
          }
          t.rows.push(...clean);
          return { id: t.id, added: clean.length };
        },
        async list({ signal } = {}) {
          ready(signal);
          const t = held();
          return t ? t.rows.map((r) => ({ ...r })) : [];
        },
        async remove(ids, { signal } = {}) {
          ready(signal);
          const t = held();
          if (!Array.isArray(ids) || !ids.length || ids.some((i) => typeof i !== 'string' || !ROW_ID.test(i)) || new Set(ids).size !== ids.length) fail('bad_row', 'Name each row to remove once.');
          const rows = t ? t.rows : [];
          for (const i of ids) if (rows.filter((r) => r[cols[0]] === i).length !== 1) fail('missing_row', 'A row to remove is not there.');
          const gone = new Set(ids);
          t.rows = rows.filter((r) => !gone.has(r[cols[0]]));
          return ids.length;
        },
        // One table per name in memory: it never changes under a handle.
        async reopen({ signal } = {}) { ready(signal); return { id: held()?.id ?? null, changed: false }; },
      });
    },
    async inspect({ signal } = {}) {
      ready(signal);
      const enc = new TextEncoder();
      return {
        backend: id,
        documents: [...docs].map(([name, d]) => ({ name, bytes: enc.encode(d.text).length })).sort((a, b) => a.name.localeCompare(b.name)),
        tables: [...tables].map(([name, t]) => ({ name, id: t.id, columns: [...t.columns], rows: t.rows.length })).sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
    async erase({ signal } = {}) {
      ready(signal);
      docs.clear();
      tables.clear();
      return { erased: true };
    },
  };
  return checkBackend(backend);
}
