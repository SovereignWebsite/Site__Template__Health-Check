// The visit timeline (B20; Dinis, 14 Dec 2026: "I want the timeline, and I want to understand in detail every single
// request that is made and everything that we're loading ... because we need to benchmark it"). Started by the visit
// page (visit-page.mjs), it records what the page loads and when, for /admin/timeline/:
//   - every fetch() and XMLHttpRequest: the method, the host, the path without its query string and with any long
//     id-like part (a Drive file or spreadsheet id, anything with an @) replaced by {id}, the status, when it started
//     (milliseconds since the page began to load), how long it took to answer and to finish, and its size where known
//     (content-length, or the length of the body as read by a copy of the response);
//   - the navigation timing of the page and its resource timing entries (scripts, modules, styles, images);
//   - marks the page code adds with mark(name, detail), each with a short name and a short detail.
// Never a request or response body, a header, a token, an email address, an answer or any health value. Each event
// carries the visit's step (the page's #route) when it is a plain word.
// Kept in this browser only (localStorage, TIMELINE_KEY): the newest MAX_VISITS visits, MAX_EVENTS events each. Every
// read and write is guarded, so the visit works the same when storage is unavailable. Nothing is ever sent: this module
// makes no request of its own.
export const TIMELINE_KEY = 'health.timeline.v1';
export const MAX_VISITS = 5;
export const MAX_EVENTS = 1000;
const MAX_RESOURCES = 300;

const round = n => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const int = n => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// A path part that names one thing rather than a kind of thing: Drive and Sheets ids (long runs of letters, digits,
// _ and - with a digit or mixed case), long numbers, anything with an @, anything very long.
function idLike(part) {
  let s = part;
  try { s = decodeURIComponent(part); } catch { /* keep it as it is */ }
  if (!s) return false;
  if (s.includes('@') || s.length > 40) return true;
  if (/^\d{6,}$/.test(s)) return true;
  return /^[A-Za-z0-9_-]{16,}$/.test(s) && (/\d/.test(s) || (/[a-z]/.test(s) && /[A-Z]/.test(s)));
}

// { host, path } for any URL a page can request: no query string, no fragment, no id. data: and blob: give only
// their scheme.
export function cleanUrl(raw, base) {
  let u;
  try { u = new URL(String(raw), base); } catch { return { host: '', path: '(unreadable address)' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { host: '', path: u.protocol.slice(0, 12) };
  const path = u.pathname.split('/').map(p => (idLike(p) ? '{id}' : p)).join('/');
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

export function clearTimeline(storage = storageOf(globalThis)) {
  try { storage?.removeItem(TIMELINE_KEY); return true; } catch { return false; }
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
function resources(perf, base) {
  try {
    return (perf?.getEntriesByType?.('resource') ?? []).filter(e => e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest')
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
  const restore = [];

  function flush() {
    if (timer != null) { try { g.clearTimeout(timer); } catch { /* none */ } timer = null; }
    visit.nav = navigation(perf);
    visit.resources = resources(perf, base());
    return saveVisit(storage, visit);
  }
  function later() {
    if (timer != null) return;
    try { timer = g.setTimeout(flush, 500); } catch { timer = null; }
  }
  function add(event) {
    const at = step();
    if (at) event.step = at;
    if (visit.events.length >= MAX_EVENTS) { visit.dropped++; return null; }
    visit.events.push(event);
    later();
    return event;
  }

  function describe(input, init) {
    const isRequest = input && typeof input === 'object' && typeof input.url === 'string';
    return { method: method(init?.method ?? (isRequest ? input.method : 'GET')), ...cleanUrl(isRequest ? input.url : input, base()) };
  }
  function sizeOf(res, event, t0) {
    try {
      const n = Number(res.headers?.get?.('content-length'));
      if (res.headers?.get?.('content-length') != null && Number.isFinite(n)) event.bytes = int(n);
      if (event.bytes == null && res.body && res.type !== 'opaque' && !res.bodyUsed && typeof res.clone === 'function') {
        res.clone().arrayBuffer().then(b => { event.bytes = b.byteLength; event.done = round(now() - t0); later(); }, () => {});
      }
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
          sizeOf(res, event, t0);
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
    start() {
      if (started) return this;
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
    stop() { flush(); for (const undo of restore.splice(0)) undo(); },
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
