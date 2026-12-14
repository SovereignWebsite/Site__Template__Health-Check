// The credit activity page (/activity/), opened from the credit chip (Dinis, 14 Dec 2026: "the credit activity (also
// shown on the activity page, accessible by clicking on the cost) should only store and show activity, never health
// values"). It reads the log and the balance through meter.mjs, which alone keeps them, and shows what used credit,
// when and its simulated cost, newest first, with the balance after each. Nothing is sent anywhere.
import { readActivity, clearActivity, activityRows, currentBalance, money, tariff, PRODUCT, ACTIVITY_CAP } from './meter.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const costText = c => c === 0 ? 'No charge' : c < 0 ? '+' + money(-c) : money(c);

export function render(state = {}) {
  let items = [], now = null, broken = false;
  try { items = readActivity(); now = currentBalance(); } catch { broken = true; }
  if (now == null && typeof state.balance === 'number') now = state.balance;
  const total = $('activity-total');
  if (now == null) {
    total.textContent = 'Your balance cannot be read in this browser (storage is unavailable).';
  } else {
    total.textContent = (now < 0 ? 'Amount due ' : 'Available credit ') + money(Math.abs(now));
    total.classList.toggle('due', now < 0);
    $('activity-sums').textContent = now < 0 ? 'Your credit has run out. Top up to settle the balance. You can keep using ' + PRODUCT + '.' :
      'Simulated. A top-up adds ' + money(tariff.topup) + ' of pretend credit.';
  }
  const count = $('activity-count'), list = $('activity-list');
  if (broken || now == null) { count.textContent = 'The activity cannot be read in this browser.'; list.replaceChildren(); return; }
  count.textContent = items.length ? items.length + (items.length === 1 ? ' item' : ' items') + ', newest first' +
    (items.length >= ACTIVITY_CAP ? ' (the newest ' + ACTIVITY_CAP + ' are kept)' : '') + '.' : 'No activity yet in this browser.';
  if (!items.length) { list.replaceChildren(); return; }
  const table = el('table');
  table.setAttribute('aria-labelledby', 'activity-title');
  const head = el('thead'), hr = el('tr');
  for (const [text, cls] of [['When'], ['What'], ['Cost', 'num'], ['Balance after', 'num']]) {
    const th = el('th', text, cls);
    th.scope = 'col';
    hr.append(th);
  }
  head.append(hr);
  const body = el('tbody');
  for (const row of activityRows(items, now)) {
    const tr = el('tr');
    tr.append(el('td', when(row.t), 'when'), el('td', row.label), el('td', costText(row.cost), 'num'), el('td', money(row.after), 'num'));
    body.append(tr);
  }
  table.append(head, body);
  list.replaceChildren(table);
}

if (typeof document !== 'undefined' && document.getElementById('activity-list')) {
  render();
  document.addEventListener('hc-credit', e => render(e.detail));
  window.addEventListener('storage', () => render());
  $('activity-topup').addEventListener('click', () => {
    document.dispatchEvent(new CustomEvent('hc-topup'));
    $('activity-status').textContent = 'Added ' + money(tariff.topup) + ' of simulated credit.';
  });
  $('activity-clear').addEventListener('click', () => {
    try { clearActivity(); $('activity-status').textContent = 'Activity cleared. Your balance is unchanged.'; }
    catch { $('activity-status').textContent = 'The activity could not be cleared in this browser.'; }
    render();
  });
}
