// The visit timeline (B20; Dinis, 14 Dec 2026: "I want the timeline, and I want to understand in detail every single
// request that is made and everything that we're loading ... because we need to benchmark it"). Started by the visit
// page (visit-page.mjs), it records what the page loads and when, for /admin/timeline/:
//   - every fetch() and XMLHttpRequest: the method, the host, the path without its query string and with any part that
//     names one thing (a Drive file or spreadsheet id, a user, a token, anything with an @) replaced by {id}, the
//     status, when it started (milliseconds since the page began to load), how long it took to answer, and its size
//     where known: content-length, or else the browser's resource timing for that address. The body is never read
//     (review HC73-2: no copy of the response, so a large Drive or Sheets read is not held twice);
//   - the navigation timing of the page and its resource timing entries (scripts, modules, styles, images);
//   - marks the page code adds with mark(name, detail), each with a short name and a short detail.
// Never a request or response body, a header, a token, an email address, an answer or any health value. Each event
// carries the visit's step (the page's #route) when it is a plain word.
// Kept in this browser only (localStorage, TIMELINE_KEY): the newest MAX_VISITS visits, MAX_EVENTS events each. Every
// read and write is guarded, so the visit works the same when storage is unavailable. Nothing is ever sent: this module
// makes no request of its own.
// Recording is on by default (Dinis asked for it). OFF_KEY set to '1' turns it off in this browser (review HC73-3): the
// person does that with Stop recording on /admin/timeline/, and start() then does nothing at all.
export const TIMELINE_KEY = 'health.timeline.v1';
export const OFF_KEY = 'health.timeline.off';
export const MAX_VISITS = 5;
export const MAX_EVENTS = 1000;
const MAX_RESOURCES = 300;

const round = n => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const int = n => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// Path parts that name one thing rather than a kind of thing are replaced by {id} (review HC73-1). Each part is judged
// on its own, decoded:
//   - the part right after one of AFTER_ID (files, spreadsheets, users, tokeninfo...) is always an id;
//   - a part with @ or ~, one that starts with ya29 (a Google token), or one longer than 40 characters is an id;
//   - a part with a dot stays only when it is a version (v0.6) or a plain file name with a known extension whose stem
//     has no run of 4 or more digits and is not an id by these rules;
//   - a part with a digit stays only when it is v1, a word and one digit (oauth2) or 1 to 3 digits;
//   - a part of 16 or more characters with no hyphen is an id;
//   - anything else stays (lower-case words and page slugs such as sovereign-health-check).
const AFTER_ID = new Set(['files', 'spreadsheets', 'users', 'messages', 'threads', 'values', 'sheets', 'documents', 'drives',
  'permissions', 'revisions', 'comments', 'tokeninfo']);
const FILE_TYPES = new Set(['mjs', 'js', 'css', 'json', 'html', 'htm', 'png', 'svg', 'webp', 'jpg', 'jpeg', 'woff', 'woff2', 'ico',
  'txt', 'md', 'xml', 'webmanifest']);
const decode = part => { try { return decodeURIComponent(part); } catch { return part; } };
// The rules every part and every file stem must pass.
const marked = s => /[@~]/.test(s) || /^ya29/i.test(s) || s.length > 40;
const long = s => s.length >= 16 && !s.includes('-');
function idLike(part) {
  const s = decode(part);
  if (!s) return false;
  if (marked(s)) return true;
  if (s.includes('.')) {
    if (/^v\d+(\.\d+)*$/.test(s)) return false;
    const dot = s.lastIndexOf('.');
    const stem = s.slice(0, dot), type = s.slice(dot + 1).toLowerCase();
    return !(FILE_TYPES.has(type) && /^[A-Za-z0-9_.-]+$/.test(stem) && !/\d{4,}/.test(stem) && !marked(stem) && !long(stem));
  }
  if (/\d/.test(s)) return !(/^v\d+$/.test(s) || /^[a-z]+\d$/.test(s) || /^\d{1,3}$/.test(s));
  return long(s);
}
export function cleanPath(pathname) {
  const parts = String(pathname).split('/');
  return parts.map((p, i) => (p && ((i > 0 && AFTER_ID.has(decode(parts[i - 1]))) || idLike(p)) ? '{id}' : p)).join('/');
}

// { host, path } for any URL a page can request: no query string, no fragment, no id. data: and blob: give only
// their scheme.
export function cleanUrl(raw, base) {
  let u;
  try { u = new URL(String(raw), base); } catch { return { host: '', path: '(unreadable address)' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { host: '', path: u.protocol.slice(0, 12) };
  const path = cleanPath(u.pathname);
  return { host: u.host, path: path.length > 160 ? path.slice(0, 157) + '...' : path };
}

// A mark's name or detail: a short plain word or phrase, or a finite number. Anything else is dropped.
export function safeText(v, max = 40) {
  if (typeof v === 'number') return Number.isFinite(v) ? round(v) : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && s.length <= max && /^[A-Za-z0-9 ._:/()-]+$/.test(s) && !/@/.test(s) ? s : null;
}

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const method = m => { const s = String(m || 'GET').toUpperCase(); return METHODS.has(s) ? s : 'OTHER'; };

function storageOf(g) {
  try { return g.localStorage ?? null; } catch { return null; }
}

// The visits kept in this browser, oldest first. [] when there are none or storage cannot be read.
export function readTimeline(storage = storageOf(globalThis)) {
  try {
    const doc = JSON.parse(storage?.getItem(TIMELINE_KEY) ?? 'null');
    return doc && doc.v === 1 && Array.isArray(doc.visits) ? doc.visits.filter(v => v && Array.isArray(v.events)) : [];
  } catch { return []; }
}

// Remove every visit kept in this browser. On a page that is recording (the visit page: End session, review HC88-1),
// what this page load recorded so far is forgotten too, so the next save does not write it back; recording goes on
// from now. The off switch (OFF_KEY) is a preference, not data: it stays.
export function clearTimeline(storage = storageOf(globalThis)) {
  try { current?.forget(); } catch { /* nothing recorded in memory */ }
  try { storage?.removeItem(TIMELINE_KEY); return true; } catch { return false; }
}

// Whether the person has turned the timeline off in this browser. Storage that cannot be read leaves it on, as the
// default is.
export function isRecordingOff(storage = storageOf(globalThis)) {
  try { return storage?.getItem(OFF_KEY) === '1'; } catch { return false; }
}

// Turn recording off (off true) or back on in this browser. Returns false when storage could not be written.
export function setRecordingOff(off, storage = storageOf(globalThis)) {
  try {
    if (!storage) return false;
    if (off) storage.setItem(OFF_KEY, '1'); else storage.removeItem(OFF_KEY);
    return true;
  } catch { return false; }
}

// Write one visit (replacing an earlier copy of it), keeping the newest MAX_VISITS. A full storage drops older visits
// first. Returns false when nothing could be written.
function saveVisit(storage, visit) {
  if (!storage) return false;
  let visits = readTimeline(storage).filter(v => v.id !== visit.id);
  visits.push(visit);
  visits = visits.slice(-MAX_VISITS);
  while (visits.length) {
    try { storage.setItem(TIMELINE_KEY, JSON.stringify({ v: 1, visits })); return true; } catch { visits = visits.slice(1); }
  }
  return false;
}

// The page's navigation timing, as milliseconds from the start of the load.
function navigation(perf) {
  try {
    const n = perf?.getEntriesByType?.('navigation')?.[0];
    if (!n) return null;
    return {
      type: safeText(n.type, 20), dns: round(n.domainLookupEnd - n.domainLookupStart), connect: round(n.connectEnd - n.connectStart),
      request: round(n.requestStart), firstByte: round(n.responseStart), responseEnd: round(n.responseEnd),
      domInteractive: round(n.domInteractive), domContentLoaded: round(n.domContentLoadedEventEnd), load: round(n.loadEventEnd),
      bytes: int(n.transferSize), bodyBytes: int(n.encodedBodySize),
    };
  } catch { return null; }
}

// The page's resource timing entries: scripts, modules, styles, images. Requests the wrappers already see (fetch,
// xmlhttprequest) are left out so nothing is counted twice.
function resources(perf, base, since = 0) {
  try {
    return (perf?.getEntriesByType?.('resource') ?? []).filter(e => e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest' && !(e.startTime < since))
      .slice(0, MAX_RESOURCES).map(e => ({
        kind: 'load', type: safeText(e.initiatorType, 20) ?? 'other', ...cleanUrl(e.name, base),
        start: round(e.startTime), duration: round(e.duration), bytes: int(e.transferSize) || int(e.encodedBodySize),
      }));
  } catch { return []; }
}

// A recorder for one page load. g: the window (globalThis in the page; a stand-in in the tests). It changes g.fetch
// and g.XMLHttpRequest.prototype's open and send only to watch them: each call goes on to the original with the same
// arguments and gives back what the original gives, the same Response, the same error.
export function createRecorder({ g = globalThis, storage = storageOf(g), id = Date.now() } = {}) {
  const perf = g.performance;
  const now = () => { try { return perf.now(); } catch { return 0; } };
  const base = () => { try { return g.location?.href; } catch { return undefined; } };
  const step = () => {
    try { const h = String(g.location?.hash || '').slice(1); return /^[a-z0-9-]{1,30}$/i.test(h) ? h : null; } catch { return null; }
  };
  const mode = (() => { try { return safeText(g.document?.body?.dataset?.mode, 20); } catch { return null; } })();
  const where = cleanUrl(base() ?? '', undefined);
  const visit = { id, host: where.host, page: where.path, mode, nav: null, events: [], resources: [], dropped: 0 };
  let timer = null, started = false;
  // After forget() (clearTimeline at End session): the time it was called. Resource timing entries that began before it
  // are left out, and the page's navigation timing too.
  let since = 0;
  const restore = [];
  // The full address of each request whose size is still unknown, in memory only and never stored: the key its
  // resource timing entry is found by. Dropped once the size is found.
  const pending = new Map();

  // Fill the sizes still unknown from the browser's resource timing (the body as received, or the transfer size).
  function sizesFromTiming() {
    for (const [event, url] of pending) {
      try {
        const entry = perf?.getEntriesByName?.(url)?.at?.(-1);
        if (!entry) continue;
        const body = int(entry.encodedBodySize), moved = int(entry.transferSize);
        const size = body ? body : moved ? moved : null;
        if (size != null) event.bytes = size;
        pending.delete(event);
      } catch { pending.delete(event); }
    }
  }
  function flush() {
    if (!started) return false;
    if (timer != null) { try { g.clearTimeout(timer); } catch { /* none */ } timer = null; }
    sizesFromTiming();
    visit.nav = since ? null : navigation(perf);
    visit.resources = resources(perf, base(), since);
    return saveVisit(storage, visit);
  }
  function later() {
    if (timer != null) return;
    try { timer = g.setTimeout(flush, 500); } catch { timer = null; }
  }
  function add(event) {
    if (!started) return null;
    const at = step();
    if (at) event.step = at;
    if (visit.events.length >= MAX_EVENTS) { visit.dropped++; return null; }
    visit.events.push(event);
    later();
    return event;
  }

  const addressOf = input => (input && typeof input === 'object' && typeof input.url === 'string' ? input.url : input);
  function describe(input, init) {
    const isRequest = input && typeof input === 'object' && typeof input.url === 'string';
    return { method: method(init?.method ?? (isRequest ? input.method : 'GET')), ...cleanUrl(addressOf(input), base()) };
  }
  // The size from content-length; without it, the address is kept in memory so flush() can find the size in the
  // resource timing. The response itself is never copied or read.
  function sizeOf(res, event, input) {
    try {
      const len = res.headers?.get?.('content-length');
      if (len != null && Number.isFinite(Number(len))) event.bytes = int(Number(len));
      if (event.bytes == null) pending.set(event, new URL(String(addressOf(input)), base()).href);
    } catch { /* the size stays unknown */ }
  }

  function wrapFetch() {
    const original = g.fetch;
    if (typeof original !== 'function') return;
    const watched = function fetch(input, init) {
      let event = null;
      const t0 = now();
      try { event = add({ kind: 'fetch', ...describe(input, init), start: round(t0) }); } catch { event = null; }
      let answer;
      try { answer = original.apply(this === watched || this == null ? g : this, arguments); } catch (err) {
        if (event) { event.error = safeText(err?.name, 30) ?? 'Error'; event.duration = 0; }
        throw err;
      }
      if (!event || !answer || typeof answer.then !== 'function') return answer;
      // The caller gets a promise that settles as the original does: the same Response, or the same error.
      return answer.then(res => {
        try {
          event.status = int(res?.status);
          event.duration = round(now() - t0);
          sizeOf(res, event, input);
          later();
        } catch { /* recording never changes the answer */ }
        return res;
      }, err => {
        try { event.error = safeText(err?.name, 30) ?? 'Error'; event.duration = round(now() - t0); later(); } catch { /* as above */ }
        throw err;
      });
    };
    g.fetch = watched;
    restore.push(() => { if (g.fetch === watched) g.fetch = original; });
  }

  function wrapXhr() {
    const proto = g.XMLHttpRequest?.prototype;
    if (!proto || typeof proto.open !== 'function' || typeof proto.send !== 'function') return;
    const { open, send } = proto;
    const calls = new WeakMap();
    proto.open = function (m, url) {
      try { calls.set(this, { method: method(m), ...cleanUrl(url, base()) }); } catch { /* not recorded */ }
      return open.apply(this, arguments);
    };
    proto.send = function () {
      try {
        const call = calls.get(this);
        if (call) {
          const t0 = now();
          const event = add({ kind: 'xhr', ...call, start: round(t0) });
          if (event) this.addEventListener('loadend', () => {
            try {
              event.status = int(this.status);
              event.duration = round(now() - t0);
              const len = this.getResponseHeader?.('content-length');
              const r = this.responseType;
              event.bytes = len != null && Number.isFinite(Number(len)) ? int(Number(len)) :
                r === '' || r === 'text' ? int(this.responseText?.length) : r === 'arraybuffer' ? int(this.response?.byteLength) :
                r === 'blob' ? int(this.response?.size) : null;
              if (!this.status) event.error = 'NetworkError';
              later();
            } catch { /* not recorded */ }
          });
        }
      } catch { /* not recorded */ }
      return send.apply(this, arguments);
    };
    restore.push(() => { proto.open = open; proto.send = send; });
  }

  return {
    visit,
    // Does nothing at all when the person has turned the timeline off in this browser (OFF_KEY).
    start() {
      if (started || isRecordingOff(storage)) return this;
      started = true;
      try { wrapFetch(); } catch { /* the page works without it */ }
      try { wrapXhr(); } catch { /* as above */ }
      try {
        g.addEventListener?.('load', () => later());
        g.addEventListener?.('pagehide', () => flush());
        g.document?.addEventListener?.('visibilitychange', () => { if (g.document.visibilityState === 'hidden') flush(); });
      } catch { /* saved on the next event instead */ }
      later();
      return this;
    },
    // A named moment of the visit: name and detail are short plain words or a number, nothing else.
    mark(name, detail) {
      const n = safeText(name, 40);
      if (!n) return null;
      const d = safeText(detail, 60);
      return add({ kind: 'mark', name: n, ...(d != null ? { detail: d } : {}), start: round(now()) });
    },
    flush,
    // Forget what this page load recorded so far, in memory (clearTimeline removes what is stored). Recording goes on.
    forget() {
      if (timer != null) { try { g.clearTimeout(timer); } catch { /* none */ } timer = null; }
      visit.events = [];
      visit.resources = [];
      visit.nav = null;
      visit.dropped = 0;
      pending.clear();
      since = Math.max(now(), Number.MIN_VALUE);
    },
    stop() { flush(); for (const undo of restore.splice(0)) undo(); pending.clear(); },
  };
}

let current = null;
// Start recording this page load (once). The visit page calls it first.
export function start(options) {
  try { current ??= createRecorder(options).start(); } catch { current = null; }
  return current;
}
// Add a named moment to this page load's timeline. Does nothing before start().
export function mark(name, detail) {
  try { return current?.mark(name, detail) ?? null; } catch { return null; }
}
