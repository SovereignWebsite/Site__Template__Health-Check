// /admin/agents/ (the agent observatory): search and filter what the page already shows. No network, no storage, no
// HTML strings: the rows and cards are static HTML built by tools/agents-status.mjs; this only hides and shows them.
// The filter is kept in the address (?agent=, ?q=, ?type=) so a filtered view can be shared as a link.
const LIMIT = 80; // timeline rows shown before "Show all", while nothing is filtered

export function matches(el, { terms, agent, type }) {
  if (agent && !(el.dataset.agents || '').split(' ').includes(agent)) return false;
  if (type && el.dataset.type && el.dataset.type !== type) return false;
  if (!terms.length) return true;
  const text = el.__text ||= `${el.textContent} ${el.dataset.search || ''}`.toLowerCase();
  return terms.every((t) => text.includes(t));
}

export function mount(doc = document, win = window) {
  const find = doc.getElementById('obs-find');
  if (!find) return;
  const q = doc.getElementById('obs-q'), who = doc.getElementById('obs-agent'), kind = doc.getElementById('obs-type');
  const count = doc.getElementById('obs-count'), more = doc.getElementById('obs-more'), form = find.querySelector('form');
  const rows = [...doc.querySelectorAll('#obs-timeline tbody tr')];
  const cards = [...doc.querySelectorAll('.obs-card, .obs-named li')];
  const prs = [...doc.querySelectorAll('#obs-prs tbody tr')];
  const strips = [...doc.querySelectorAll('.obs-strip-row[data-agents]')];
  let all = false;
  const params = new URLSearchParams(win.location.search);
  q.value = params.get('q') || '';
  if ([...who.options].some((o) => o.value === params.get('agent'))) who.value = params.get('agent');
  if ([...kind.options].some((o) => o.value === params.get('type'))) kind.value = params.get('type');

  function apply() {
    const f = { terms: q.value.toLowerCase().split(/\s+/).filter(Boolean), agent: who.value, type: kind.value };
    const filtered = f.terms.length || f.agent || f.type;
    let n = 0, shown = 0;
    for (const r of rows) {
      const ok = matches(r, f);
      if (ok) n++;
      r.hidden = !(ok && (all || filtered || n <= LIMIT));
      if (!r.hidden) shown++;
    }
    let c = 0;
    for (const el of cards) { el.hidden = !matches(el, { ...f, type: '' }); if (!el.hidden) c++; }
    const group = doc.getElementById('obs-named-group');
    if (group) group.hidden = ![...group.querySelectorAll('li')].some((li) => !li.hidden);
    for (const el of prs) el.hidden = !matches(el, { ...f, type: '' });
    for (const el of strips) el.hidden = !!f.agent && el.dataset.agents !== f.agent;
    more.hidden = filtered || all || n <= LIMIT;
    count.textContent = filtered
      ? `${c} ${c === 1 ? 'agent' : 'agents'} and ${n} ${n === 1 ? 'event' : 'events'} match.`
      : `${cards.length} agents and ${n} events${shown < n ? `, the newest ${shown} shown` : ''}.`;
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (f.agent) p.set('agent', f.agent);
    if (f.type) p.set('type', f.type);
    const s = p.toString();
    win.history.replaceState(null, '', `${win.location.pathname}${s ? '?' + s : ''}${win.location.hash}`);
  }

  q.addEventListener('input', apply);
  who.addEventListener('change', apply);
  kind.addEventListener('change', apply);
  form.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
  form.addEventListener('reset', () => setTimeout(apply));
  more.addEventListener('click', () => { all = true; apply(); doc.getElementById('h-timeline').focus({ preventScroll: true }); });
  for (const b of doc.querySelectorAll('.obs-show')) {
    b.hidden = false;
    b.addEventListener('click', () => {
      who.value = b.dataset.agent; q.value = ''; kind.value = '';
      apply();
      const h = doc.getElementById('h-timeline');
      h.scrollIntoView({ block: 'start' });
      h.focus({ preventScroll: true });
    });
  }
  find.hidden = false;
  apply();
}

if (typeof document !== 'undefined') mount();
