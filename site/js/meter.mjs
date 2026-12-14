// SG Meter's flat page mode for a static health template. No reading profile,
// health fields, account identifiers or external requests. All prices in pence.
// Every page costs the same (Dinis, 13 Dec 2026: "note that all pages, including the home page should cost 10p"):
// each route, and each screen of a visit, counts once per tab. Simulated: local to this browser, no payment, no network.
import { getConfig } from './api.mjs';
export const PRODUCT = getConfig().productName || 'Health check'; // config.productName: a site's own name in these strings
export const tariff = Object.freeze({ start: 500, topup: 500, page: 10 });
export const money = p => (p < 0 ? '−' : '') + '£' + (Math.abs(p) / 100).toFixed(2);
const ledgerKey = 'health.balance.v1';
const fresh = () => ({ spent: 0, added: 0 });
export function readAccount(storage) {
  const data = JSON.parse(storage.getItem(ledgerKey) || 'null') ?? fresh();
  if (![data.spent, data.added].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid meter');
  return data;
}
export function charge(account, seen, id, kind) {
  const cost = seen.has(id) ? 0 : tariff.page;
  seen.add(id);
  account.spent += cost;
  return cost;
}
export function balance(account) { return tariff.start + account.added - account.spent; }

// The credit activity (Dinis, 14 Dec 2026: "the credit activity (also shown on the activity page, accessible by
// clicking on the cost) should only store and show activity, never health values"). Each item is [event, time, cost]:
// an event id from the fixed list below, the time in milliseconds and the simulated cost in pence (a top-up is
// negative). Never an answer, rating, value, area, question, name or email: anything not on the list is not kept.
// Oldest first, the newest ACTIVITY_CAP kept. /activity/ shows it, newest first, with the running balance.
const ACTIVITY_KEY = 'health.activity.v1';
export { ACTIVITY_KEY };
export const ACTIVITY_CAP = 500;
// The pages that carry the credit chip (their data-page), and the visit's screens (its mode, then its route).
const PAGES = {
  home: 'Home page', start: 'Sovereign Website', check: 'Original check', demo: 'Encryption demo', 'how-it-works': 'How it works',
  privacy: 'Privacy', terms: 'Terms', customise: 'Use this template', 'agent-access': 'Agent access', changes: 'What changed', doctor: 'Doctor view', api: 'API',
  agents: 'For agents', admin: 'About this site', 'admin-agents': 'Development activity', 'admin-decisions': 'Decisions',
  'admin-digital-me': 'Digital Me mapping', 'admin-questions': 'Questions (admin)', 'admin-timeline': 'Visit timeline', policy: 'Governance', designs: 'Designs',
  lab: 'Design lab', observatory: 'Observatory', feedback: 'Design feedback', presentations: 'Presentations',
  'presentations-sovereign-health-check': 'Presentation: sovereign health check', 'presentations-patient-journey': 'Presentation: patient journey',
  'presentations-doctor-and-data': 'Presentation: the doctor and the data', articles: 'Articles',
  'articles-sovereign-health-check': 'Article: sovereign health check', 'articles-patient-journey': 'Article: patient journey',
  'articles-doctor-and-data': 'Article: the doctor and the data', activity: 'Credit activity',
};
const MODES = { g: 'Google visit', r: 'Rehearsal', sample: 'Example' };
const ROUTES = {
  welcome: 'welcome', begin: 'start', review: 'Review', history: 'History', result: 'saved check', choose: 'Sharing, choose answers',
  preview: 'Sharing, review the report', access: 'Sharing', sheet: 'My data',
  ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['q' + i, 'questionnaire section ' + (i + 1)])),
};
// What a person did that the activity shows, without a charge: no price is set for these (every page costs 10p).
const ACTIONS = { 'top-up': 'Simulated top-up', 'check-saved': 'Saved a check', 'report-shared': 'Shared a report with a reader',
  'import-run': 'Imported measurements from a file', page: 'Opened a page', screen: 'Opened a screen of a visit' };
export const ACTIVITY_EVENTS = Object.freeze(Object.fromEntries([
  ...Object.entries(ACTIONS),
  ...Object.entries(PAGES).map(([id, label]) => ['page:' + id, 'Opened ' + label]),
  ...Object.entries(MODES).flatMap(([m, mode]) => Object.entries(ROUTES).map(([r, route]) => ['screen:' + m + '-' + r, mode + ': ' + route])),
]));
const isEvent = id => typeof id === 'string' && Object.hasOwn(ACTIVITY_EVENTS, id);
// The event a charged view is recorded as: its page or screen when listed, otherwise only "a page" or "a screen".
export function viewEvent(id) {
  const screen = /^(g|r|sample)-/.test(id);
  const named = (screen ? 'screen:' : 'page:') + id;
  return isEvent(named) ? named : screen ? 'screen' : 'page';
}
const validItem = x => Array.isArray(x) && x.length === 3 && isEvent(x[0]) && Number.isSafeInteger(x[1]) && x[1] > 0 &&
  Number.isSafeInteger(x[2]) && Math.abs(x[2]) <= 100000;
// The log as kept: anything that is not an item of the list is dropped on reading, so nothing else is ever written back.
export function readActivity(storage = globalThis.localStorage) {
  try {
    const data = JSON.parse(storage.getItem(ACTIVITY_KEY) || 'null');
    return Array.isArray(data?.items) ? data.items.filter(validItem).slice(-ACTIVITY_CAP) : [];
  } catch { return []; }
}
export function logActivity(storage, id, cost = 0, at = Date.now()) {
  if (!isEvent(id)) return false;
  const items = [...readActivity(storage), [id, Math.round(at), Math.round(cost)]].slice(-ACTIVITY_CAP);
  storage.setItem(ACTIVITY_KEY, JSON.stringify({ v: 1, items }));
  return true;
}
export function clearActivity(storage = globalThis.localStorage) { storage.removeItem(ACTIVITY_KEY); }
// Newest first, each with the balance after it, worked back from the balance now.
export function activityRows(items, now) {
  let after = now;
  return items.slice().reverse().map(([id, t, cost]) => {
    const row = { id, label: ACTIVITY_EVENTS[id], t, cost, after };
    after += cost;
    return row;
  });
}
export function currentBalance(storage = globalThis.localStorage) {
  try { return balance(readAccount(storage)); } catch { return null; }
}
// The page the credit chip opens, beside this module (site/activity/).
const ACTIVITY_PAGE = new URL('../activity/', import.meta.url).href;

export function mountMeter(doc) {
  const host = doc.getElementById('hc-credit');
  if (!host) return () => {};
  const make = (tag, label) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    return node;
  };
  // The chip opens the activity page (Dinis, 14 Dec 2026: "the activity page, accessible by clicking on the cost").
  const toggle = make('a', 'Credit £5.00');
  toggle.href = ACTIVITY_PAGE;
  const amount = make('span', ''), badge = make('span', 'Simulated');
  badge.className = 'sim';
  host.append(toggle);
  let account = fresh(), last = 0, persistent = true;
  const seen = new Set();
  function draw() {
    const credit = balance(account);
    amount.textContent = credit < 0 ? money(credit) + ' · Top up' : 'Credit ' + money(credit);
    toggle.replaceChildren(amount, badge);
    toggle.title = 'Simulated credit: no real money. Open the credit activity.';
    toggle.className = 'credit' + (credit < 0 ? ' due' : '');
    if (!persistent) toggle.title += ' Storage unavailable: this page only.';
    doc.dispatchEvent?.(new CustomEvent('hc-credit', { detail: { balance: credit, spent: account.spent, added: account.added, persistent } }));
  }
  // The activity, kept only with the ledger: what was done, when and its simulated cost.
  function note(id, cost) {
    if (!persistent) return;
    try { logActivity(localStorage, id, cost); } catch { /* the credit still counts; the log is best effort */ }
  }
  function change(fn) {
    if (persistent) {
      try { account = readAccount(localStorage); } catch { persistent = false; }
    }
    fn();
    if (persistent) {
      try { localStorage.setItem(ledgerKey, JSON.stringify(account)); } catch { persistent = false; }
    }
    draw();
  }
  doc.addEventListener?.('hc-topup', () => change(() => { account.added += tariff.topup; note('top-up', -tariff.topup); }));
  // A person's action on a page (a check saved, a report shared, an import run), from the fixed list only.
  doc.addEventListener?.('hc-activity', e => { if (['check-saved', 'report-shared', 'import-run'].includes(e.detail?.id)) { note(e.detail.id, 0); draw(); } });
  doc.defaultView?.addEventListener('storage', e => {
    if (e.key === ACTIVITY_KEY) return draw();
    if (e.key !== ledgerKey || !persistent) return;
    try { account = readAccount(localStorage); draw(); } catch { persistent = false; draw(); }
  });
  function view(id, kind) {
    change(() => {
      const flag = 'hc.view.' + id;
      try { if (sessionStorage.getItem(flag)) seen.add(id); } catch { persistent = false; }
      last = charge(account, seen, id, kind);
      if (last) note(viewEvent(id), last);
      if (persistent) {
        try { sessionStorage.setItem(flag, '1'); } catch { persistent = false; }
      }
    });
  }
  if (['welcome','visit'].includes(host.dataset.page)) change(() => {});
  else view(host.dataset.page, 'page');
  return view;
}
if (typeof document !== 'undefined') {
  const view = mountMeter(document);
  document.addEventListener('hc-view', e => view(e.detail.id, e.detail.kind));
}
