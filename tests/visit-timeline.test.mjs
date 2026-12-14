// The visit timeline (B20; Dinis, 14 Dec 2026: "I want the timeline, and I want to understand in detail every single
// request that is made ... because we need to benchmark it"). site/js/timeline-recorder.mjs records the visit's
// requests, loads and marks in this browser only; site/js/timeline-page.mjs shows them at /admin/timeline/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRecorder, cleanUrl, safeText, readTimeline, clearTimeline, isRecordingOff, setRecordingOff, TIMELINE_KEY, OFF_KEY, MAX_VISITS, MAX_EVENTS } from '../site/js/timeline-recorder.mjs';
import { mountTimeline, summarise, groups } from '../site/js/timeline-page.mjs';

const DRIVE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const SHEET_ID = '1x9Y8w7V6u5T4s3R2q1P0oNmLkJiHgFeDcBa';

function memoryStorage() {
  const items = new Map(), state = { fail: false };
  const guard = () => { if (state.fail) throw Error('SecurityError'); };
  return { items, state,
    getItem(k) { guard(); return items.has(k) ? items.get(k) : null; },
    setItem(k, v) { guard(); items.set(k, String(v)); },
    removeItem(k) { guard(); items.delete(k); } };
}

// A stand-in window: a fetch that answers from `answer`, a clock, timers run by hand, an XMLHttpRequest class.
function fakeWindow(answer = async () => new Response('{"ok":true}', { status: 200 })) {
  let clock = 100;
  const timers = [];
  const calls = [];
  class XHR extends EventTarget {
    open(method, url) { this.opened = [method, url]; }
    send(body) { this.sent = body; calls.push(['xhr', this.opened, body]); }
    getResponseHeader() { return null; }
  }
  const g = {
    location: { href: 'https://health-check.template.sovereignweb.site/visit/?example=1#history', hash: '#history' },
    performance: { now: () => clock, getEntriesByType: () => [], entries: [], getEntriesByName(name) { this.looked = (this.looked || 0) + 1; return this.entries.filter(e => e.name === name); } },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    addEventListener() {},
    XMLHttpRequest: XHR,
    fetch(...args) { calls.push(['fetch', ...args]); return answer(...args); },
  };
  const original = g.fetch;
  return { g, calls, original, tick: (n) => { clock += n; }, runTimers: () => { for (const t of timers.splice(0)) t(); } };
}

test('cleanUrl: no query string, fragment or id; data: and blob: give their scheme only', () => {
  assert.deepEqual(cleanUrl(`https://www.googleapis.com/drive/v3/files/${DRIVE_ID}?alt=media&fields=id,name#x`),
    { host: 'www.googleapis.com', path: '/drive/v3/files/{id}' });
  assert.deepEqual(cleanUrl(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/Answers!A1:append?valueInputOption=RAW`),
    { host: 'sheets.googleapis.com', path: '/v4/spreadsheets/{id}/values/{id}' });
  assert.deepEqual(cleanUrl('https://www.googleapis.com/drive/v3/files?q=name%3D%27health-check.json%27&spaces=appDataFolder'),
    { host: 'www.googleapis.com', path: '/drive/v3/files' });
  assert.equal(cleanUrl('https://gmail.googleapis.com/gmail/v1/users/someone%40example.com/messages').path, '/gmail/v1/users/{id}/messages');
  assert.equal(cleanUrl('https://example.org/orders/12345678').path, '/orders/{id}');
  assert.equal(cleanUrl('../api/latest/data/questions.json?v=abc123', 'https://h.example/visit/').path, '/api/latest/data/questions.json');
  assert.deepEqual(cleanUrl('data:application/json,{"answer":7}'), { host: '', path: 'data:' });
  assert.deepEqual(cleanUrl('blob:https://h.example/0b8f'), { host: '', path: 'blob:' });
  assert.equal(cleanUrl('https://h.example/openidconnect/userinfo').path, '/openidconnect/userinfo', 'plain words stay');
});

// Review HC73-1: each part judged on its own, decoded, by stricter rules.
test('cleanUrl HC73-1: the three examples from the review lose their identifying part', () => {
  assert.equal(cleanUrl('https://www.googleapis.com/drive/v3/files/abcdefghijklmnopqrst').path, '/drive/v3/files/{id}');
  assert.equal(cleanUrl('https://oauth2.googleapis.com/tokeninfo/ya29.a0AfH6SMBx').path, '/tokeninfo/{id}');
  assert.equal(cleanUrl('https://h.example/visit/sam-smith-1980').path, '/visit/{id}');
});

test('cleanUrl HC73-1: the part after files, spreadsheets, users and the rest is always an id', () => {
  for (const word of ['files', 'spreadsheets', 'users', 'messages', 'threads', 'values', 'sheets', 'documents', 'drives', 'permissions', 'revisions', 'comments', 'tokeninfo']) {
    assert.equal(cleanUrl(`https://h.example/x/${word}/me`).path, `/x/${word}/{id}`, word);
    assert.equal(cleanUrl(`https://h.example/x/${word}/me/more`).path, `/x/${word}/{id}/more`, word);
  }
  assert.equal(cleanUrl('https://h.example/x/files').path, '/x/files', 'with nothing after it, nothing changes');
  assert.equal(cleanUrl('https://h.example/x/files/').path, '/x/files/');
});

test('cleanUrl HC73-1: @, ~, a ya29 prefix or more than 40 characters make an id', () => {
  assert.equal(cleanUrl('https://h.example/a/someone%40example.com/b').path, '/a/{id}/b');
  assert.equal(cleanUrl('https://h.example/~sam/page').path, '/{id}/page');
  assert.equal(cleanUrl('https://h.example/a/%7Esam').path, '/a/{id}', 'decoded before it is judged');
  assert.equal(cleanUrl('https://h.example/a/ya29-token').path, '/a/{id}');
  assert.equal(cleanUrl('https://h.example/a/' + 'a-b'.repeat(14)).path, '/a/{id}');
  assert.equal(cleanUrl('https://h.example/a/' + 'a-b'.repeat(13) + 'a').path, '/a/' + 'a-b'.repeat(13) + 'a', '40 characters with hyphens stay');
});

test('cleanUrl HC73-1: a part with a dot stays only as a version or a plain file name', () => {
  for (const keep of ['v0.6', 'v0.10.0', 'v1', 'drive-store.mjs', 'visit.css', 'questions.json', 'health1.svg', 'site.webmanifest', 'font.woff2', 'README.md', 'icon.PNG'])
    assert.equal(cleanUrl('https://h.example/a/' + keep).path, '/a/' + keep, keep);
  for (const drop of ['sam.smith', 'report.pdf', '1.2', 'photo-20261214.jpg', 'abcdefghijklmnopqrstuvwxyz.json', 'ya29.json', 'a@b.json', 'x.y'])
    assert.equal(cleanUrl('https://h.example/a/' + drop).path, '/a/{id}', drop);
});

test('cleanUrl HC73-1: a part with a digit stays only as v1, a word and one digit, or 1 to 3 digits', () => {
  for (const keep of ['v3', 'v12', 'oauth2', '1', '42', '404']) assert.equal(cleanUrl('https://h.example/a/' + keep).path, '/a/' + keep, keep);
  for (const drop of ['1234', 'sam-smith-1980', 'abc12', 'page2b', 'V3', 'a1b2', '12345678']) assert.equal(cleanUrl('https://h.example/a/' + drop).path, '/a/{id}', drop);
});

test('cleanUrl HC73-1: 16 or more characters without a hyphen make an id; words and page slugs stay', () => {
  assert.equal(cleanUrl('https://h.example/a/abcdefghijklmnop').path, '/a/{id}');
  assert.equal(cleanUrl('https://h.example/a/abcdefghijklmno').path, '/a/abcdefghijklmno', '15 letters stay');
  assert.equal(cleanUrl('https://h.example/a/a-long-page-slug-with-words').path, '/a/a-long-page-slug-with-words');
  for (const path of ['/api/v0/v0.6/drive-store.mjs', '/oauth2/v3/userinfo', '/presentations/sovereign-health-check/', '/upload/drive/v3/files', '/', '/admin/timeline/'])
    assert.equal(cleanUrl('https://h.example' + path).path, path, path);
});

test('safeText keeps short plain words and numbers only', () => {
  assert.equal(safeText('loading step'), 'loading step');
  assert.equal(safeText(3), 3);
  for (const bad of ['someone@example.com', 'x'.repeat(41), '<b>', '', { a: 1 }, ['a'], null, NaN, 'pain=7;knee']) assert.equal(safeText(bad), null, String(bad));
});

test('fetch wrapping returns the same Response and the same error, with Request objects and AbortSignal', async () => {
  const response = new Response('hello', { status: 201 });
  const failure = new TypeError('Failed to fetch');
  const { g, calls, original } = fakeWindow(async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('fail')) throw failure;
    if (url.includes('abort')) {
      const signal = input.signal ?? calls.at(-1)[2]?.signal;
      if (signal?.aborted) throw signal.reason;
    }
    return response;
  });
  const rec = createRecorder({ g, storage: memoryStorage(), id: 1 }).start();
  assert.notEqual(g.fetch, original);
  assert.equal(await g.fetch('https://h.example/a'), response);
  await assert.rejects(g.fetch('https://h.example/fail'), e => e === failure);
  const req = new Request('https://h.example/b', { method: 'POST', body: 'secret body' });
  assert.equal(await g.fetch(req), response);
  assert.equal(calls.at(-1)[1], req, 'the Request object itself is passed on');
  const init = { method: 'put', headers: { Authorization: 'Bearer token-123' }, body: 'x' };
  await g.fetch('https://h.example/c', init);
  assert.equal(calls.at(-1)[2], init, 'the same init is passed on');
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(g.fetch('https://h.example/abort', { signal: ctl.signal }), e => e === ctl.signal.reason);
  // A synchronous throw stays synchronous.
  const sync = fakeWindow(() => { throw failure; });
  createRecorder({ g: sync.g, storage: null, id: 2 }).start();
  assert.throws(() => sync.g.fetch('https://h.example/x'), e => e === failure);
  await new Promise(r => setTimeout(r, 0));
  const kinds = rec.visit.events.map(e => [e.method, e.path, e.status ?? e.error]);
  assert.deepEqual(kinds, [['GET', '/a', 201], ['GET', '/fail', 'TypeError'], ['POST', '/b', 201], ['PUT', '/c', 201], ['GET', '/abort', 'AbortError']]);
  rec.stop();
  assert.equal(g.fetch, original, 'stop puts the original back');
});

test('each request: method, host, path, status, start, duration, size and step; never a body, a header or a token', async () => {
  const w = fakeWindow(async () => { w.tick(40); return new Response('{"answers":"sealed"}', { status: 200, headers: { 'content-length': '20', 'x-secret': 'h' } }); });
  const storage = memoryStorage();
  const rec = createRecorder({ g: w.g, storage, id: 3 }).start();
  w.tick(5);
  await w.g.fetch(`https://www.googleapis.com/upload/drive/v3/files/${DRIVE_ID}?uploadType=media`, {
    method: 'PATCH', headers: { Authorization: 'Bearer ya29.token-secret' }, body: JSON.stringify({ sleep_hours: 7, email: 'someone@example.com' }) });
  const e = rec.visit.events[0];
  assert.deepEqual(e, { kind: 'fetch', method: 'PATCH', host: 'www.googleapis.com', path: '/upload/drive/v3/files/{id}', start: 105, step: 'history', status: 200, duration: 40, bytes: 20 });
  rec.mark('history read', 3);
  rec.mark('someone@example.com');
  rec.mark('ok', 'pain 7 @ knee');
  rec.flush();
  const raw = storage.items.get(TIMELINE_KEY);
  for (const word of ['token-secret', 'Bearer', 'sleep_hours', 'someone', 'example.com', 'sealed', 'x-secret', 'uploadType', DRIVE_ID, 'knee']) {
    assert.ok(!raw.includes(word), 'not kept: ' + word);
  }
  const marks = rec.visit.events.filter(x => x.kind === 'mark');
  assert.deepEqual(marks.map(m => [m.name, m.detail]), [['history read', 3], ['ok', undefined]]);
});

// Review HC73-2: the response is never copied or read; without content-length the size comes from resource timing.
test('without content-length no copy is made; the size comes from the resource timing entry, else stays unknown', async () => {
  let clones = 0;
  const answer = () => { const r = new Response('abcdefghij'); const clone = r.clone.bind(r); r.clone = () => { clones++; return clone(); }; return r; };
  const w = fakeWindow(async () => answer());
  const storage = memoryStorage();
  const rec = createRecorder({ g: w.g, storage, id: 4 }).start();
  const res = await w.g.fetch('https://h.example/data.json?token=abc', { method: 'GET' });
  assert.equal(await res.text(), 'abcdefghij', 'the caller still reads the body');
  await w.g.fetch(new Request('https://h.example/other.json'));
  await w.g.fetch('../third.json');
  await w.g.fetch('https://h.example/opaque.json');
  assert.equal(clones, 0, 'no clone() call');
  assert.deepEqual(rec.visit.events.map(e => e.bytes), [undefined, undefined, undefined, undefined]);
  // The latest entry by full address: encodedBodySize, or transferSize when the body size is 0.
  w.g.performance.entries.push(
    { name: 'https://h.example/data.json?token=abc', encodedBodySize: 3, transferSize: 300 },
    { name: 'https://h.example/data.json?token=abc', encodedBodySize: 10, transferSize: 310 },
    { name: 'https://h.example/other.json', encodedBodySize: 0, transferSize: 77 },
    { name: 'https://h.example/opaque.json', encodedBodySize: 0, transferSize: 0 });
  assert.equal(rec.flush(), true);
  assert.deepEqual(rec.visit.events.map(e => e.bytes), [10, 77, undefined, undefined], 'unknown when there is no entry or no size');
  const raw = storage.items.get(TIMELINE_KEY);
  assert.ok(!raw.includes('token') && !raw.includes('https://'), 'the full address is never stored');
  // Found (or found without a size): looked up once and dropped; not found: looked up again on the next save.
  const looked = w.g.performance.looked;
  rec.flush();
  assert.equal(w.g.performance.looked - looked, 1, 'only the address with no entry yet is looked up again');
  w.g.performance.entries.push({ name: 'https://health-check.template.sovereignweb.site/third.json', encodedBodySize: 5, transferSize: 0 });
  rec.flush();
  assert.equal(rec.visit.events[2].bytes, 5, 'a relative address is resolved against the page');
  // With content-length there is nothing to look up.
  const v = fakeWindow(async () => new Response('abc', { headers: { 'content-length': '3' } }));
  const r2 = createRecorder({ g: v.g, storage: null, id: 6 }).start();
  await v.g.fetch('https://h.example/x');
  r2.flush();
  assert.equal(r2.visit.events[0].bytes, 3);
  assert.equal(v.g.performance.looked, undefined);
  assert.doesNotMatch(readFileSync(new URL('../site/js/timeline-recorder.mjs', import.meta.url), 'utf8'), /\.clone\(|arrayBuffer|\.text\(\)|\.json\(\)/);
});

test('XMLHttpRequest: recorded without its body, and send still happens', () => {
  const w = fakeWindow();
  const rec = createRecorder({ g: w.g, storage: null, id: 5 }).start();
  const x = new w.g.XMLHttpRequest();
  x.open('POST', `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate?key=abc`);
  x.send('{"value":"secret"}');
  assert.deepEqual(w.calls.at(-1), ['xhr', ['POST', `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate?key=abc`], '{"value":"secret"}']);
  Object.assign(x, { status: 200, responseType: '', responseText: '12345' });
  x.dispatchEvent(new Event('loadend'));
  const e = rec.visit.events[0];
  assert.equal(e.kind, 'xhr');
  assert.equal(e.path, '/v4/spreadsheets/{id}');
  assert.equal(e.bytes, 5);
  assert.ok(!JSON.stringify(rec.visit).includes('secret'));
});

test('caps: the newest visits, the first events of each; a full or failing storage is tolerated', async () => {
  const storage = memoryStorage();
  for (let i = 1; i <= MAX_VISITS + 3; i++) {
    const w = fakeWindow();
    const rec = createRecorder({ g: w.g, storage, id: i }).start();
    rec.mark('m');
    rec.flush();
  }
  assert.deepEqual(readTimeline(storage).map(v => v.id), [4, 5, 6, 7, 8]);
  const w = fakeWindow();
  const rec = createRecorder({ g: w.g, storage, id: 99 }).start();
  for (let i = 0; i < MAX_EVENTS + 25; i++) rec.mark('m', i);
  rec.flush();
  const last = readTimeline(storage).at(-1);
  assert.equal(last.events.length, MAX_EVENTS);
  assert.equal(last.dropped, 25);
  // Storage that throws: the page and its requests carry on, nothing is kept.
  storage.state.fail = true;
  const broken = fakeWindow();
  const r2 = createRecorder({ g: broken.g, storage, id: 100 }).start();
  assert.equal((await broken.g.fetch('https://h.example/a')).status, 200);
  assert.equal(r2.mark('still fine'), r2.visit.events.at(-1));
  assert.equal(r2.flush(), false);
  assert.deepEqual(readTimeline(storage), []);
  assert.equal(clearTimeline(storage), false);
  // No storage at all, and a window whose localStorage getter throws.
  const none = fakeWindow();
  Object.defineProperty(none.g, 'localStorage', { get() { throw Error('SecurityError'); } });
  const r3 = createRecorder({ g: none.g, id: 101 }).start();
  assert.equal((await none.g.fetch('https://h.example/a')).status, 200);
  assert.equal(r3.flush(), false);
  storage.state.fail = false;
  assert.equal(clearTimeline(storage), true);
  assert.equal(storage.items.has(TIMELINE_KEY), false);
});

test('the recorder makes no request of its own and holds no way to send', async () => {
  const w = fakeWindow();
  const rec = createRecorder({ g: w.g, storage: memoryStorage(), id: 7 }).start();
  rec.mark('a');
  w.runTimers();
  rec.flush();
  rec.stop();
  assert.equal(w.calls.length, 0);
  for (const f of ['timeline-recorder.mjs', 'timeline-page.mjs']) {
    const src = readFileSync(new URL('../site/js/' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /sendBeacon|WebSocket|EventSource|new Image|new XMLHttpRequest|import\(|https?:\/\/|innerHTML|insertAdjacentHTML|outerHTML/, f);
  }
  assert.doesNotMatch(readFileSync(new URL('../site/js/timeline-page.mjs', import.meta.url), 'utf8'), /\bfetch\(|Storage\b/);
});

// A small DOM: elements that keep their children and text, and refuse HTML.
function fakeDocument() {
  const byId = new Map();
  const make = tag => {
    const e = new EventTarget();
    Object.assign(e, { tagName: tag.toUpperCase(), children: [], attrs: {}, style: {}, className: '', value: '', disabled: false, hidden: false,
      setAttribute(k, v) { this.attrs[k] = String(v); }, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; } });
    let text = '';
    Object.defineProperty(e, 'textContent', { get() { return text + e.children.map(c => c.textContent ?? '').join(''); }, set(v) { text = String(v); e.children = []; } });
    Object.defineProperty(e, 'innerHTML', { set() { throw Error('innerHTML is not allowed'); } });
    return e;
  };
  for (const id of ['tl-visit', 'tl-status', 'tl-summary', 'tl-groups', 'tl-waterfall', 'tl-clear', 'tl-recording', 'tl-toggle', 'tl-off-clear']) byId.set(id, make(id === 'tl-visit' ? 'select' : 'div'));
  return { doc: { createElement: make, getElementById: id => byId.get(id) ?? null }, byId };
}
const all = (e, out = []) => { out.push(e); for (const c of e.children || []) all(c, out); return out; };

const FIXTURE = [{
  id: Date.UTC(2026, 11, 14, 9, 30), host: 'health-check.template.sovereignweb.site', page: '/google/', mode: 'google',
  nav: { firstByte: 80, domContentLoaded: 300, load: 450 }, dropped: 0,
  events: [
    { kind: 'mark', name: 'visit page started', start: 310 },
    { kind: 'fetch', method: 'GET', host: 'health-check.template.sovereignweb.site', path: '/api/latest/data/questions.json', start: 320, status: 200, duration: 60, bytes: 41000 },
    { kind: 'fetch', method: 'GET', host: 'www.googleapis.com', path: '/drive/v3/files/{id}', start: 900, status: 200, duration: 300, bytes: 2000, step: 'history' },
    { kind: 'fetch', method: 'GET', host: 'www.googleapis.com', path: '/drive/v3/files/{id}', start: 950, status: 200, duration: 500, bytes: 3000, done: 520, step: 'history' },
    { kind: 'fetch', method: 'POST', host: 'sheets.googleapis.com', path: '/v4/spreadsheets/{id}/values/Entries!A1:append', start: 1500, error: 'TypeError', duration: 20 },
  ],
  resources: [{ kind: 'load', type: 'script', host: 'health-check.template.sovereignweb.site', path: '/js/visit.mjs', start: 120, duration: 90, bytes: 64000 }],
}, { id: Date.UTC(2026, 11, 14, 9, 0), page: '/visit/', mode: 'rehearsal', events: [], resources: [] }];

test('summarise and groups: totals, time to first data, slowest, address patterns', () => {
  const s = summarise(FIXTURE[0]);
  assert.equal(s.requests, 4);
  assert.equal(s.failed, 1);
  assert.equal(s.loads, 1);
  assert.equal(s.requestBytes, 46000);
  assert.equal(s.total, 1520);
  assert.equal(s.firstData, 1200, 'the first answer from Google, not the site');
  assert.deepEqual(s.slowest.map(e => e.duration), [500, 300, 60, 20]);
  const g = groups(FIXTURE[0]);
  assert.deepEqual(g[0], { key: 'GET www.googleapis.com/drive/v3/files/{id}', count: 2, time: 800, bytes: 5000, slowest: 500 });
});

test('the page lists the visits and draws the chosen one with textContent only; Clear empties it', () => {
  const { doc, byId } = fakeDocument();
  let kept = FIXTURE.slice().reverse(), cleared = 0;
  const view = mountTimeline(doc, { read: () => kept, clear: () => { cleared++; kept = []; return true; } });
  const select = byId.get('tl-visit');
  assert.equal(select.children.length, 2);
  assert.equal(select.children[0].value, String(FIXTURE[0].id), 'newest first');
  assert.match(byId.get('tl-status').textContent, /^2 visits recorded in this browser/);
  const text = byId.get('tl-summary').textContent;
  for (const words of ['Requests4 (1 failed)', 'Time to first data1200 ms (GET www.googleapis.com/drive/v3/files/{id})', 'Total time1520 ms', 'Slowest requests']) assert.ok(text.includes(words), words);
  assert.ok(byId.get('tl-groups').textContent.includes('GET www.googleapis.com/drive/v3/files/{id}'));
  const rows = byId.get('tl-waterfall').children[0].children;
  assert.equal(rows.length, 6);
  assert.ok(rows[0].textContent.includes('/js/visit.mjs'));
  const bars = all(byId.get('tl-waterfall')).filter(e => e.className === 'tl-bar');
  assert.deepEqual(bars.map(b => b.style.left), ['7.89%', '20.39%', '21.05%', '59.21%', '62.50%', '98.68%']);
  assert.equal(bars[4].style.width, '34.21%', 'a bar spans to the end of its body');
  assert.ok(rows[4].className.includes('tl-failed') === false && rows[5].className.includes('tl-failed'));
  select.value = String(FIXTURE[1].id);
  select.dispatchEvent(new Event('change'));
  assert.ok(byId.get('tl-summary').textContent.includes('No requests in this visit.'));
  byId.get('tl-clear').dispatchEvent(new Event('click'));
  assert.equal(cleared, 1);
  assert.equal(select.children.length, 0);
  assert.equal(byId.get('tl-status').textContent, 'Timeline cleared from this browser.');
  assert.equal(typeof view.draw, 'function');
});

test('the admin page explains the timeline, links from /admin/, and the privacy page says where it is kept', () => {
  const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
  const page = read('admin/timeline/index.html');
  assert.match(page, /<h1>Visit timeline<\/h1>/);
  assert.ok(page.includes('<script type="module" src="../../js/timeline-page.mjs"></script>'));
  for (const words of ['Only in this browser.', 'No health values.', 'never sent anywhere', '<code>health.timeline.v1</code>', '<code>health.timeline.off</code>',
    'id="tl-toggle"', 'Stop recording', 'id="tl-off-clear"']) assert.ok(page.includes(words), words);
  assert.ok(read('admin/index.html').includes('<a href="timeline/">Visit timeline</a>'));
  const privacy = read('privacy/index.html');
  for (const words of ['<code>health.timeline.v1</code>', '<code>health.timeline.off</code>', 'record a timeline of what they load by default',
    'stays in this browser', 'holds no health values', 'You can turn it off on the <a href="../admin/timeline/">visit timeline</a> page']) assert.ok(privacy.includes(words), words);
  const entry = read('js/visit-page.mjs');
  assert.match(entry, /^import \{ start as startTimeline, mark \} from '\.\/timeline-recorder\.mjs';$/m);
  assert.ok(entry.indexOf('startTimeline();') < entry.indexOf('loadQuestions()'), 'recording starts before the first request');
});

// Review HC73-3: on by default, and the person can turn it off in this browser.
test('turned off (health.timeline.off is 1): start() wraps nothing and stores nothing; the default is on', async () => {
  const storage = memoryStorage();
  assert.equal(isRecordingOff(storage), false, 'on by default');
  assert.equal(setRecordingOff(true, storage), true);
  assert.equal(storage.items.get(OFF_KEY), '1');
  assert.equal(isRecordingOff(storage), true);
  const w = fakeWindow();
  const proto = w.g.XMLHttpRequest.prototype, { open, send } = proto;
  const rec = createRecorder({ g: w.g, storage, id: 50 }).start();
  assert.equal(w.g.fetch, w.original, 'fetch is not wrapped');
  assert.equal(proto.open, open);
  assert.equal(proto.send, send);
  await w.g.fetch('https://h.example/a');
  assert.equal(rec.mark('m'), null);
  w.runTimers();
  assert.equal(rec.flush(), false);
  rec.stop();
  assert.equal(storage.items.has(TIMELINE_KEY), false, 'nothing stored');
  assert.deepEqual(rec.visit.events, []);
  // On again: recording as before.
  assert.equal(setRecordingOff(false, storage), true);
  assert.equal(storage.items.has(OFF_KEY), false);
  const v = fakeWindow();
  const r2 = createRecorder({ g: v.g, storage, id: 51 }).start();
  assert.notEqual(v.g.fetch, v.original);
  r2.mark('m');
  assert.equal(r2.flush(), true);
  r2.stop();
  // Storage that fails: reading leaves recording on, writing reports false.
  storage.state.fail = true;
  assert.equal(isRecordingOff(storage), false);
  assert.equal(setRecordingOff(true, storage), false);
  assert.equal(setRecordingOff(true, null), false);
  assert.equal(isRecordingOff(null), false);
});

test('the admin page switch shows the state, toggles it, offers to clear when turned off, and tolerates storage failure', () => {
  const { doc, byId } = fakeDocument();
  let kept = FIXTURE.slice().reverse(), off = false, fail = false, cleared = 0;
  mountTimeline(doc, { read: () => kept, clear: () => { cleared++; kept = []; return true; }, isOff: () => off,
    setOff: v => { if (fail) return false; off = v; return true; } });
  const toggle = byId.get('tl-toggle'), offer = byId.get('tl-off-clear'), state = byId.get('tl-recording'), status = byId.get('tl-status');
  assert.equal(toggle.textContent, 'Stop recording');
  assert.equal(toggle.attrs['aria-pressed'], 'true');
  assert.match(state.textContent, /^Recording is on/);
  assert.equal(offer.hidden, true);
  toggle.dispatchEvent(new Event('click'));
  assert.equal(off, true);
  assert.equal(toggle.textContent, 'Start recording');
  assert.equal(toggle.attrs['aria-pressed'], 'false');
  assert.match(state.textContent, /^Recording is off/);
  assert.equal(offer.hidden, false, 'turning it off offers to clear what is kept');
  assert.match(status.textContent, /^Recording stopped\. What is already kept stays until you clear it/);
  offer.dispatchEvent(new Event('click'));
  assert.equal(cleared, 1);
  assert.equal(offer.hidden, true);
  assert.equal(status.textContent, 'Timeline cleared from this browser.');
  toggle.dispatchEvent(new Event('click'));
  assert.equal(off, false);
  assert.equal(toggle.textContent, 'Stop recording');
  assert.equal(status.textContent, 'Recording started: the next visit you open is recorded.');
  fail = true;
  toggle.dispatchEvent(new Event('click'));
  assert.equal(off, false);
  assert.equal(toggle.textContent, 'Stop recording');
  assert.equal(status.textContent, 'This browser would not keep the change, so recording is still on.');
});

// Review HC88-1: End session on the visit calls clearTimeline(). On the page that is recording, what it recorded so far
// is forgotten too, so the next save does not write it back; recording goes on, and the off switch stays.
test('HC88-1: forget() drops what this page recorded so far; later events are still recorded; earlier loads are left out', async () => {
  const storage = memoryStorage();
  const w = fakeWindow();
  w.g.performance.getEntriesByType = (type) => (type === 'resource' ? [
    { name: 'https://h.example/js/visit.mjs', initiatorType: 'script', startTime: 50, duration: 5, transferSize: 10 },
    { name: 'https://h.example/js/late.mjs', initiatorType: 'script', startTime: 500, duration: 5, transferSize: 10 }] : [{ type: 'navigate', requestStart: 1 }]);
  const rec = createRecorder({ g: w.g, storage, id: 88 }).start();
  rec.mark('sign-in done');
  await w.g.fetch('https://www.googleapis.com/drive/v3/files');
  assert.equal(rec.flush(), true);
  assert.equal(readTimeline(storage)[0].events.length, 2);
  w.tick(300); // now 400: after the first load, before the second
  rec.forget();
  assert.equal(clearTimeline(storage), true);
  assert.deepEqual(readTimeline(storage), []);
  w.runTimers(); // this stand-in's clearTimeout clears nothing: a save from a timer set before still writes nothing earlier
  assert.ok(readTimeline(storage).every(v => v.events.length === 0 && v.nav === null), 'nothing earlier written back');
  rec.mark('page drawn', 'other');
  assert.equal(rec.flush(), true);
  const [kept] = readTimeline(storage);
  assert.deepEqual(kept.events.map(e => e.name), ['page drawn'], 'only what came after');
  assert.deepEqual(kept.resources.map(r => r.path), ['/js/late.mjs'], 'loads that began before are left out');
  assert.equal(kept.nav, null);
  rec.stop();
});

test('HC88-1: clearTimeline() forgets the recording page\'s own visit and keeps the off switch (start() is the visit page\'s recorder)', async () => {
  const { start, mark } = await import('../site/js/timeline-recorder.mjs');
  const storage = memoryStorage();
  const w = fakeWindow();
  const rec = start({ g: w.g, storage, id: 89 });
  mark('sign-in done');
  rec.flush();
  assert.equal(readTimeline(storage).length, 1);
  storage.items.set(OFF_KEY, '1');
  clearTimeline(storage);
  rec.flush();
  assert.deepEqual(readTimeline(storage)[0].events, [], 'the earlier mark is not written back');
  assert.equal(storage.items.get(OFF_KEY), '1');
  rec.stop();
});
