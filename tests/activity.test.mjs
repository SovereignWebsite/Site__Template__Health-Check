// The credit activity (Dinis, 14 Dec 2026: "the credit activity (also shown on the activity page, accessible by
// clicking on the cost) should only store and show activity, never health values"). meter.mjs keeps it under
// health.activity.v1: only event ids from its fixed list, times and simulated costs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountMeter, logActivity, readActivity, clearActivity, activityRows, viewEvent, ACTIVITY_EVENTS, ACTIVITY_CAP, ACTIVITY_KEY, tariff } from '../site/js/meter.mjs';
import { questions, installDeviceStorage, readJSON } from './helpers.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const areas = readJSON('site/api/latest/data/body-map.json').areas;

// A page with the credit chip: an EventTarget document with just what mountMeter uses.
function page(id) {
  const doc = new EventTarget();
  const make = tag => ({ tagName: tag.toUpperCase(), children: [], attrs: {}, dataset: {}, className: '', title: '', href: '',
    set textContent(v) { this.children = [String(v)]; }, get textContent() { return this.children.map(c => c.textContent ?? c).join(''); },
    setAttribute(k, v) { this.attrs[k] = String(v); }, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; } });
  const host = make('div');
  host.dataset.page = id;
  doc.getElementById = x => (x === 'hc-credit' ? host : null);
  doc.createElement = make;
  const view = mountMeter(doc);
  return { doc, host, view, chip: host.children[0] };
}

// Everything a person's data could leave in the log if anything leaked: question ids and words, area ids and labels,
// an email address and a value.
const forbidden = [...questions.flatMap(q => [q.id, q.text.slice(0, 24)]), ...areas.flatMap(a => [a.id, a.label]), '@', 'example.com'];
function scan(raw) {
  const data = JSON.parse(raw);
  assert.deepEqual(Object.keys(data).sort(), ['items', 'v']);
  assert.equal(data.v, 1);
  for (const item of data.items) {
    assert.equal(item.length, 3, JSON.stringify(item));
    assert.ok(Object.hasOwn(ACTIVITY_EVENTS, item[0]), 'a listed event: ' + item[0]);
    assert.ok(Number.isSafeInteger(item[1]) && Number.isSafeInteger(item[2]), JSON.stringify(item));
  }
  for (const word of forbidden) assert.ok(!raw.toLowerCase().includes(word.toLowerCase()), 'no ' + word + ' in the activity');
}

test('activity: only listed event ids are kept; anything else is refused and nothing is written', t => {
  const { items } = installDeviceStorage(t);
  for (const bad of ['sleep_hours', 'right_knee', 'page:privacy?x=1', 'Right knee pain 7', 'doctor@example.com', 'check-saved:sleep_hours', '', null, 7, {}]) {
    assert.equal(logActivity(localStorage, bad, 10), false, String(bad));
  }
  assert.equal(items.has(ACTIVITY_KEY), false);
  assert.equal(logActivity(localStorage, 'page:privacy', 10, 1765700000000), true);
  assert.deepEqual(readActivity(localStorage), [['page:privacy', 1765700000000, 10]]);
  // A tampered entry is dropped on reading, so it is never written back.
  items.set(ACTIVITY_KEY, JSON.stringify({ v: 1, items: [['page:privacy', 1, 10], ['sleep_hours', 2, 6], ['page:home', 3, 10, 'extra'], ['page:terms', 4, 10]] }));
  assert.deepEqual(readActivity(localStorage).map(i => i[0]), ['page:privacy', 'page:terms']);
  logActivity(localStorage, 'page:home', 10, 5);
  scan(items.get(ACTIVITY_KEY));
  assert.doesNotMatch(items.get(ACTIVITY_KEY), /sleep_hours|extra/);
  clearActivity(localStorage);
  assert.equal(items.has(ACTIVITY_KEY), false);
});

test('activity: a whole session of pages, visit screens, actions and a top-up stores only listed events, times and costs', t => {
  const { items } = installDeviceStorage(t);
  const home = page('home');
  assert.match(home.chip.href, /\/activity\/$/, 'the chip opens the activity page');
  assert.equal(home.chip.tagName, 'A');
  page('privacy');
  const visit = page('visit');
  for (const id of ['r-begin', 'r-q0', 'r-q1', 'r-review', 'g-history', 'sample-choose', 'sample-preview', 'g-sheet', 'r-begin']) visit.view(id, 'page');
  // A screen or page not on the list is still charged, and kept only as "a screen" or "a page", without its name.
  visit.view('r-sleep_hours', 'page');
  visit.view('sleep_hours', 'page');
  for (const id of ['check-saved', 'report-shared', 'import-run', 'sleep_hours', 'right_knee', 'top-up']) {
    visit.doc.dispatchEvent(new CustomEvent('hc-activity', { detail: { id, value: 7, area: 'right_knee' } }));
  }
  visit.doc.dispatchEvent(new CustomEvent('hc-topup'));
  const raw = items.get(ACTIVITY_KEY);
  scan(raw);
  const log = readActivity(localStorage);
  assert.deepEqual(log.map(i => i[0]), ['page:home', 'page:privacy', 'screen:r-begin', 'screen:r-q0', 'screen:r-q1', 'screen:r-review',
    'screen:g-history', 'screen:sample-choose', 'screen:sample-preview', 'screen:g-sheet', 'screen', 'page',
    'check-saved', 'report-shared', 'import-run', 'top-up']);
  assert.deepEqual(log.map(i => i[2]), [...Array(12).fill(tariff.page), 0, 0, 0, -tariff.topup]);
  // The balance after each, newest first, worked back from the ledger.
  const now = 500 - 12 * 10 + 500;
  const rows = activityRows(log, now);
  assert.equal(rows[0].label, 'Simulated top-up');
  assert.deepEqual(rows.slice(0, 2).map(r => r.after), [880, 380]);
  assert.equal(rows.at(-1).after, 490);
  assert.equal(rows.at(-1).label, 'Opened Home page');
});

test('activity: capped at the newest 500', t => {
  installDeviceStorage(t);
  for (let i = 1; i <= ACTIVITY_CAP + 40; i++) logActivity(localStorage, 'page:home', 10, i);
  const log = readActivity(localStorage);
  assert.equal(log.length, ACTIVITY_CAP);
  assert.equal(log[0][1], 41);
  assert.equal(log.at(-1)[1], ACTIVITY_CAP + 40);
});

test('activity: the fixed list names every metered page, and the visit sends only listed actions', () => {
  const pages = new Set(walk(site).filter(f => f.endsWith('.html')).flatMap(f => [...readFileSync(f, 'utf8').matchAll(/id="hc-credit" data-page="([^"]+)"/g)].map(m => m[1])));
  for (const id of pages) if (!['visit', 'welcome'].includes(id)) assert.equal(viewEvent(id), 'page:' + id, id + ' has its own event');
  const visit = readFileSync(join(site, 'js/visit.mjs'), 'utf8');
  const sent = [...visit.matchAll(/\bactivity\('([^']+)'\)/g)].map(m => m[1]);
  assert.deepEqual(sent.sort(), ['check-saved', 'import-run', 'report-shared']);
  for (const id of sent) assert.ok(Object.hasOwn(ACTIVITY_EVENTS, id));
  // Every label is a fixed string about what was done, never a value.
  for (const [id, label] of Object.entries(ACTIVITY_EVENTS)) assert.match(label, /^[A-Z][A-Za-z0-9 ,:()-]+$/, id);
});

test('activity page: registered, with the chip, its explanation, the list and Clear activity; storage.json lists the key', () => {
  const html = readFileSync(join(site, 'activity/index.html'), 'utf8');
  assert.ok(html.includes('<div id="hc-credit" data-page="activity"></div>'));
  assert.ok(html.includes('<script type="module" src="../js/activity-page.mjs"></script>'));
  for (const words of ['<h1>Credit activity</h1>', 'It is simulated.', 'The more you use it, the more the site can be tailored to you',
    'Nothing is tailored yet', 'Never an answer, a rating, a value, a body area, a question, a name or an email address.', 'id="activity-clear"', 'Clear activity']) {
    assert.ok(html.includes(words), words);
  }
  const listed = readJSON('site/api/latest/data/storage.json').files.find(f => f.name === 'localStorage "health.activity.v1"');
  assert.equal(listed.by, 'js/meter.mjs');
  assert.match(listed.holds, /Never a health value, answer, rating, body area, question, name, email/);
  const script = readFileSync(join(site, 'js/activity-page.mjs'), 'utf8');
  assert.doesNotMatch(script, /localStorage|sessionStorage|indexedDB|fetch\(/, 'the page reads only through meter.mjs');
  for (const p of ['privacy/index.html', 'how-it-works/index.html']) assert.match(readFileSync(join(site, p), 'utf8'), /href="\.\.\/activity\/"/, p);
});
