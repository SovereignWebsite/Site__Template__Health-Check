// SG Meter's flat page mode for a static health template. No reading profile,
// health fields, account identifiers or external requests. All prices in pence.
// Every page costs the same (Dinis, 13 Dec 2026: "note that all pages, including the home page should cost 10p"):
// each route, and each screen of a visit, counts once per tab. Simulated: local to this browser, no payment, no network.
import { config } from '../api/latest/config.js';
const PRODUCT = config.productName || 'Health check'; // config.productName: a site's own name in these strings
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

export function mountMeter(doc) {
  const host = doc.getElementById('hc-credit');
  if (!host) return () => {};
  const make = (tag, label) => {
    const node = doc.createElement(tag);
    node.textContent = label;
    return node;
  };
  const toggle = make('button', 'Credit £5.00');
  const amount = make('span', ''), badge = make('span', 'Simulated');
  badge.className = 'sim';
  toggle.type = 'button';
  toggle.setAttribute('aria-haspopup', 'dialog');
  const modal = doc.createElement('dialog');
  modal.setAttribute('aria-label', 'Simulated usage and credit');
  const title = make('h2', 'Simulated usage and credit'), total = make('strong', ''), cost = make('p', '');
  const status = make('p', ''), pay = make('button', ''), close = make('button', 'Close');
  pay.type = close.type = 'button';
  total.setAttribute('aria-live', 'polite');
  const list = doc.createElement('dl');
  list.append(make('dt', 'Every page, including the home page'), make('dd', tariff.page + 'p'));
  modal.append(title, total, cost, status, pay, make('h3', 'Price per page'), list,
    make('p', 'Each page, and each screen of a visit, counts once per tab. Revisiting it is free. Credit belongs to this browser.'),
    make('p', 'Simulated test pricing. No money is collected and nothing is sent anywhere. Clearing site data resets this balance.'), close);
  host.append(toggle, modal);
  toggle.onclick = () => modal.showModal();
  close.onclick = () => modal.close();
  let account = fresh(), last = 0, persistent = true;
  const seen = new Set();
  function draw() {
    const credit = balance(account);
    amount.textContent = credit < 0 ? money(credit) + ' · Top up' : 'Credit ' + money(credit);
    toggle.replaceChildren(amount, badge);
    toggle.title = 'Simulated credit: no real money. Open usage and credit.';
    toggle.className = credit < 0 ? 'due' : '';
    total.textContent = (credit < 0 ? 'Amount due ' : 'Available credit ') + money(Math.abs(credit));
    cost.textContent = 'Started with ' + money(tariff.start) + ' · Used ' + money(account.spent) +
      ' · Added ' + money(account.added) + ' · This view ' + money(last);
    status.textContent = (persistent ? '' : 'Storage unavailable. This page only. ') +
      (credit < 0 ? 'Your credit has run out. Top up to settle the balance. You can keep using ' + PRODUCT + '.' : '');
    pay.textContent = 'Simulate ' + money(tariff.topup) + ' top-up';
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
  pay.onclick = () => change(() => { account.added += tariff.topup; });
  doc.defaultView?.addEventListener('storage', e => {
    if (e.key !== ledgerKey || !persistent) return;
    try { account = readAccount(localStorage); draw(); } catch { persistent = false; draw(); }
  });
  function view(id, kind) {
    change(() => {
      const flag = 'hc.view.' + id;
      try { if (sessionStorage.getItem(flag)) seen.add(id); } catch { persistent = false; }
      last = charge(account, seen, id, kind);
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
