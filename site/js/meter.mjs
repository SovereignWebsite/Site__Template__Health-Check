// SG Meter's flat page mode for a static health template. No reading profile,
// health fields, account identifiers or external requests. All prices in pence.
export const tariff = Object.freeze({
  start: 500, topup: 500,
  prices: Object.freeze({ page: 1, history: 5, section: 10, review: 5, report: 10, sheet: 5, example: 1 }),
});
export const money = p => (p < 0 ? '−' : '') + '£' + (Math.abs(p) / 100).toFixed(2);
const ledgerKey = 'health.balance.v1';
const fresh = () => ({ spent: 0, added: 0 });
export function readAccount(storage) {
  const data = JSON.parse(storage.getItem(ledgerKey) || 'null') ?? fresh();
  if (![data.spent, data.added].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid meter');
  return data;
}
export function charge(account, seen, id, kind) {
  const cost = seen.has(id) ? 0 : tariff.prices[kind] ?? tariff.prices.page;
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
  toggle.type = 'button';
  toggle.setAttribute('aria-haspopup', 'dialog');
  const modal = doc.createElement('dialog');
  modal.setAttribute('aria-label', 'Usage and credit');
  const title = make('h2', 'Usage and credit'), total = make('strong', ''), cost = make('p', '');
  const status = make('p', ''), pay = make('button', ''), close = make('button', 'Close');
  pay.type = close.type = 'button';
  total.setAttribute('aria-live', 'polite');
  const list = doc.createElement('dl');
  for (const [name, amount] of Object.entries(tariff.prices)) {
    list.append(make('dt', name[0].toUpperCase() + name.slice(1)), make('dd', amount + 'p'));
  }
  modal.append(title, total, cost, status, pay, make('h3', 'Price per view'), list,
    make('p', 'Each page or check section counts once per tab. Revisiting it is free. Credit belongs to this browser.'),
    make('p', 'Test pricing. No money is collected. Clearing site data resets this balance.'), close);
  host.append(toggle, modal);
  toggle.onclick = () => modal.showModal();
  close.onclick = () => modal.close();
  let account = fresh(), last = 0, persistent = true;
  const seen = new Set();
  function draw() {
    const credit = balance(account);
    toggle.textContent = credit < 0 ? money(credit) + ' · Top up' : 'Credit ' + money(credit);
    toggle.className = credit < 0 ? 'due' : '';
    total.textContent = (credit < 0 ? 'Amount due ' : 'Available credit ') + money(Math.abs(credit));
    cost.textContent = 'Started with ' + money(tariff.start) + ' · Used ' + money(account.spent) +
      ' · Added ' + money(account.added) + ' · This view ' + money(last);
    status.textContent = (persistent ? '' : 'Storage unavailable. This page only. ') +
      (credit < 0 ? 'Your credit has run out. Top up to settle the balance. You can keep using Health check.' : '');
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
