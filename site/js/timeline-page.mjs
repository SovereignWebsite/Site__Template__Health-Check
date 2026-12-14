// /admin/timeline/, the visit timeline (B20). Shows what timeline-recorder.mjs kept in this browser for the newest
// visits: every request, every file the page loaded and every mark, on a waterfall by start and duration, with totals
// and the same addresses grouped. Built with the DOM and textContent only. Reads and clears through the recorder's own
// functions, so only the recorder touches the browser's storage. Nothing is sent anywhere. Stop recording turns the
// timeline off in this browser (review HC73-3) and offers to clear what is kept; Start recording turns it back on.
import { readTimeline, clearTimeline, isRecordingOff, setRecordingOff, MAX_VISITS, MAX_EVENTS } from './timeline-recorder.mjs';

const REQUEST = new Set(['fetch', 'xhr']);
const isRequest = e => REQUEST.has(e.kind);
const num = n => (typeof n === 'number' && Number.isFinite(n) ? n : null);
const end = e => (num(e.start) ?? 0) + (num(e.done) ?? num(e.duration) ?? 0);
const ok = e => typeof e.status === 'number' && e.status >= 200 && e.status < 300;

export const ms = n => (num(n) == null ? 'unknown' : n >= 10000 ? (n / 1000).toFixed(1) + ' s' : Math.round(n) + ' ms');
export function bytes(n) {
  if (num(n) == null) return 'unknown';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
export const what = e => e.kind === 'mark' ? 'Mark: ' + e.name + (e.detail != null ? ' (' + e.detail + ')' : '') :
  (e.method ? e.method + ' ' : '') + (e.host || '') + (e.path || '');

// Every row of a visit's timeline, in order of start: its requests and marks, and the files the page loaded.
export function rows(visit) {
  return [...(visit.events || []), ...(visit.resources || [])].filter(e => e && typeof e === 'object')
    .sort((a, b) => (num(a.start) ?? 0) - (num(b.start) ?? 0));
}

// The totals for one visit.
export function summarise(visit) {
  const all = rows(visit);
  const requests = all.filter(isRequest);
  const loads = all.filter(e => e.kind === 'load');
  const sum = list => list.reduce((t, e) => t + (num(e.bytes) ?? 0), 0);
  const total = Math.max(0, ...all.map(end), num(visit.nav?.load) ?? 0);
  // The first data: the first successful request to another host than the site's own (Google's, in the Google
  // visit); with none, the first successful request.
  const answered = requests.filter(ok).sort((a, b) => end(a) - end(b));
  const away = answered.find(e => visit.host && e.host && e.host !== visit.host);
  const first = away ?? answered[0] ?? null;
  const slowest = [...requests].filter(e => num(e.duration) != null).sort((a, b) => b.duration - a.duration).slice(0, 5);
  return {
    requests: requests.length, failed: requests.filter(e => e.error || (typeof e.status === 'number' && e.status >= 400)).length,
    loads: loads.length, marks: all.filter(e => e.kind === 'mark').length,
    requestBytes: sum(requests), loadBytes: sum(loads), total, firstData: first ? end(first) : null, firstDataWhat: first ? what(first) : null,
    slowest, dropped: visit.dropped || 0,
  };
}

// The requests and loaded files grouped by method, host and path pattern, the most time first.
export function groups(visit) {
  const map = new Map();
  for (const e of rows(visit)) {
    if (e.kind === 'mark') continue;
    const key = (e.kind === 'load' ? 'Load ' + (e.type || 'file') + ' ' : (e.method || '') + ' ') + (e.host || '') + (e.path || '');
    const g = map.get(key) ?? { key, count: 0, time: 0, bytes: 0, slowest: 0 };
    g.count++;
    g.time += num(e.duration) ?? 0;
    g.bytes += num(e.bytes) ?? 0;
    g.slowest = Math.max(g.slowest, num(e.duration) ?? 0);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.time - a.time || b.count - a.count);
}

function el(doc, tag, text, cls) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = String(text);
  return e;
}
const when = t => { try { return new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return 'unknown time'; } };
export const visitLabel = v => when(v.id) + ' · ' + (v.page || 'a page') + (v.mode ? ' (' + v.mode + ')' : '') + ' · ' + rows(v).length + ' events';

function table(doc, caption, head, body) {
  const t = el(doc, 'table', null, 'tl-table');
  t.append(el(doc, 'caption', caption));
  const thead = el(doc, 'thead'), tr = el(doc, 'tr');
  for (const h of head) { const th = el(doc, 'th', h); th.setAttribute('scope', 'col'); tr.append(th); }
  thead.append(tr);
  const tbody = el(doc, 'tbody');
  for (const r of body) { const row = el(doc, 'tr'); for (const c of r) row.append(el(doc, 'td', c)); tbody.append(row); }
  t.append(thead, tbody);
  return t;
}

// Draw one visit into the page's parts (each an element, found by id in the page).
export function drawVisit(doc, parts, visit) {
  const s = summarise(visit);
  const facts = el(doc, 'dl', null, 'tl-facts');
  const fact = (k, v) => facts.append(el(doc, 'dt', k), el(doc, 'dd', v));
  fact('Requests', s.requests + (s.failed ? ' (' + s.failed + ' failed)' : ''));
  fact('Data received by requests', bytes(s.requestBytes));
  fact('Files loaded', s.loads + ' (' + bytes(s.loadBytes) + ')');
  fact('Total time', ms(s.total));
  fact('Time to first data', s.firstData == null ? 'No data request answered' : ms(s.firstData) + ' (' + s.firstDataWhat + ')');
  if (visit.nav) {
    fact('Page first byte', ms(visit.nav.firstByte));
    fact('Page ready (DOMContentLoaded)', ms(visit.nav.domContentLoaded));
    fact('Page loaded', ms(visit.nav.load));
  }
  fact('Marks', String(s.marks));
  if (s.dropped) fact('Not recorded', s.dropped + ' events after the first ' + MAX_EVENTS);
  const slow = s.slowest.length ? table(doc, 'Slowest requests', ['Request', 'Status', 'Time', 'Size'],
    s.slowest.map(e => [what(e), e.error || (e.status ?? 'unknown'), ms(e.duration), bytes(e.bytes)])) : el(doc, 'p', 'No requests in this visit.');
  parts.summary.replaceChildren(facts, slow);

  const gs = groups(visit);
  parts.groups.replaceChildren(gs.length ? table(doc, 'Requests and files by address', ['Address pattern', 'Count', 'Total time', 'Slowest', 'Size'],
    gs.map(g => [g.key, g.count, ms(g.time), ms(g.slowest), bytes(g.bytes)])) : el(doc, 'p', 'Nothing to group.'));

  const scale = Math.max(s.total, 1);
  const list = el(doc, 'ol', null, 'tl-waterfall');
  for (const e of rows(visit)) {
    const li = el(doc, 'li', null, 'tl-row tl-' + (e.kind || 'other') + (e.error || (typeof e.status === 'number' && e.status >= 400) ? ' tl-failed' : ''));
    const label = el(doc, 'span', null, 'tl-label');
    label.append(el(doc, 'span', '+' + ms(e.start), 'tl-at'), el(doc, 'span', what(e), 'tl-what'));
    const meta = [e.kind === 'load' ? e.type : e.kind, e.error || e.status, e.kind === 'mark' ? null : ms(e.duration),
      e.done != null ? 'body ' + ms(e.done) : null, e.bytes != null ? bytes(e.bytes) : null, e.step ? 'step ' + e.step : null].filter(x => x != null && x !== '');
    label.append(el(doc, 'span', meta.join(' · '), 'tl-meta'));
    const track = el(doc, 'span', null, 'tl-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = el(doc, 'span', null, 'tl-bar');
    bar.style.left = Math.min(100, ((num(e.start) ?? 0) / scale) * 100).toFixed(2) + '%';
    bar.style.width = e.kind === 'mark' ? '2px' : Math.max(0.4, ((num(e.done) ?? num(e.duration) ?? 0) / scale) * 100).toFixed(2) + '%';
    track.append(bar);
    li.append(label, track);
    list.append(li);
  }
  parts.waterfall.replaceChildren(list);
}

// The whole page: the recording switch, the list of visits, the chosen one drawn, and Clear. read, clear, isOff and
// setOff are for the tests.
export function mountTimeline(doc, { read = readTimeline, clear = clearTimeline, isOff = isRecordingOff, setOff = setRecordingOff } = {}) {
  const $ = id => doc.getElementById(id);
  const parts = { select: $('tl-visit'), status: $('tl-status'), summary: $('tl-summary'), groups: $('tl-groups'), waterfall: $('tl-waterfall'), clear: $('tl-clear'),
    recording: $('tl-recording'), toggle: $('tl-toggle'), offClear: $('tl-off-clear') };
  // The switch shows the current state in words and on its button.
  function showRecording() {
    if (!parts.toggle) return;
    const off = isOff();
    if (parts.recording) parts.recording.textContent = off ? 'Recording is off in this browser: visits are not recorded.' :
      'Recording is on in this browser: each visit page records its timeline here.';
    parts.toggle.textContent = off ? 'Start recording' : 'Stop recording';
    parts.toggle.setAttribute('aria-pressed', off ? 'false' : 'true');
    if (parts.offClear) parts.offClear.hidden = !(off && visits.length);
  }
  let visits = [];
  function draw(id) {
    const v = visits.find(x => String(x.id) === String(id)) ?? visits[0];
    if (!v) {
      parts.summary.replaceChildren(); parts.groups.replaceChildren(); parts.waterfall.replaceChildren();
      return;
    }
    drawVisit(doc, parts, v);
  }
  function load() {
    visits = read().slice().reverse(); // newest first
    const options = visits.map(v => { const o = el(doc, 'option', visitLabel(v)); o.value = String(v.id); return o; });
    parts.select.replaceChildren(...options);
    parts.select.disabled = !visits.length;
    parts.status.textContent = visits.length ? visits.length + (visits.length === 1 ? ' visit' : ' visits') + ' recorded in this browser (the newest ' + MAX_VISITS + ' are kept).' :
      'No visit recorded in this browser yet. Open a visit (the rehearsal, an example or the Google visit), then come back to this page.';
    draw(visits[0]?.id);
  }
  parts.select.addEventListener('change', () => draw(parts.select.value));
  function clearAll() {
    const done = clear();
    load();
    showRecording();
    parts.status.textContent = done ? 'Timeline cleared from this browser.' : 'The timeline could not be cleared in this browser.';
  }
  parts.clear.addEventListener('click', clearAll);
  parts.offClear?.addEventListener('click', clearAll);
  parts.toggle?.addEventListener('click', () => {
    const off = !isOff();
    const done = setOff(off);
    showRecording();
    if (!done) parts.status.textContent = 'This browser would not keep the change, so recording is still ' + (isOff() ? 'off.' : 'on.');
    else parts.status.textContent = !off ? 'Recording started: the next visit you open is recorded.' :
      visits.length ? 'Recording stopped. What is already kept stays until you clear it: choose Also clear what is kept.' :
        'Recording stopped. Nothing is kept in this browser.';
  });
  load();
  showRecording();
  return { load, draw };
}

if (typeof document !== 'undefined' && document.getElementById('tl-waterfall')) mountTimeline(document);
