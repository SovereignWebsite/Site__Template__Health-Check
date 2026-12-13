// The "What changed" page (/changes/): reads /changes.json, which the build writes from the git history, and shows it
// as a timeline grouped by version, newest first. Owner, 13 Dec 2026: "we need a better version page that just the
// json list :)". Every value from the file goes in with textContent; nothing is parsed as HTML.
export const REPO = 'https://github.com/SovereignWebsite/Site__Template__Health-Check';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HASH = /^[0-9a-f]{7,40}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const text = (v) => (typeof v === 'string' ? v : '');

// 2026-12-13 -> 13 Dec 2026; anything else is shown as given.
export function formatDate(d) {
  const m = DAY.exec(text(d));
  if (!m || +m[2] < 1 || +m[2] > 12) return text(d);
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}

// The commit's page on GitHub, only for a real hash and a github.com repository (else the template's own).
export function commitUrl(hash, repository) {
  if (!HASH.test(text(hash))) return '';
  const base = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(text(repository)) ? repository : REPO;
  return `${base}/commit/${hash}`;
}

// The changes in their file order (newest first), in runs of the same version.
export function groupByVersion(changes) {
  const groups = [];
  for (const c of Array.isArray(changes) ? changes : []) {
    if (!c || typeof c !== 'object' || !text(c.what)) continue;
    const version = text(c.version) || 'Unreleased';
    const last = groups[groups.length - 1];
    if (last && last.version === version) last.changes.push(c); else groups.push({ version, changes: [c] });
  }
  return groups;
}

export function matches(change, query) {
  const q = text(query).trim().toLowerCase();
  if (!q) return true;
  const hay = [change.what, change.detail, change.commit, change.version, change.date, formatDate(change.date)].map(text).join('\n').toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

const make = (doc, tag, cls, value) => {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
};
const link = (doc, href, value, cls) => { const a = make(doc, 'a', cls, value); a.setAttribute('href', href); return a; };
const time = (doc, d) => { const t = make(doc, 'time', '', formatDate(d)); if (DAY.test(text(d))) t.setAttribute('datetime', d); return t; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The summary at the top: version, commit (linked) and date of this build.
export function renderCurrent(doc, dl, data) {
  const row = (label, ...value) => { const div = make(doc, 'div'); const dd = make(doc, 'dd'); dd.append(...value); div.append(make(doc, 'dt', '', label), dd); return div; };
  const url = commitUrl(data.commit, data.repository);
  const commit = url ? link(doc, url, data.commit, 'hash') : make(doc, 'span', 'hash', text(data.commit) || 'unknown');
  dl.replaceChildren(row('Version', make(doc, 'strong', '', text(data.version) || 'unknown')), row('Commit', commit), row('Built', time(doc, data.date)));
}

// The timeline. Returns the entries with their nodes, for the filter.
export function renderTimeline(doc, root, data) {
  const groups = groupByVersion(data.changes);
  const items = [];
  if (!groups.length) {
    root.replaceChildren(make(doc, 'p', 'state', 'No changes are listed for this build.'));
    return { groups, items };
  }
  const sections = groups.map((g, i) => {
    const section = make(doc, 'section', 'release');
    const id = `v-${i}`;
    section.setAttribute('aria-labelledby', id);
    const head = make(doc, 'div', 'release-head');
    const h2 = make(doc, 'h2', '', g.version);
    h2.setAttribute('id', id);
    head.append(h2);
    if (g.version === text(data.version)) head.append(make(doc, 'span', 'badge', 'This version'));
    const dates = g.changes.map((c) => text(c.date)).filter((d) => DAY.test(d)).sort();
    const meta = make(doc, 'p', 'release-meta', plural(g.changes.length, 'change', 'changes'));
    if (dates.length) { meta.append(', '); meta.append(time(doc, dates[dates.length - 1])); }
    head.append(meta);
    const list = make(doc, 'ol', 'entries');
    for (const c of g.changes) {
      const li = make(doc, 'li', 'entry');
      const top = make(doc, 'p', 'entry-meta');
      top.append(time(doc, c.date));
      const url = commitUrl(c.commit, data.repository);
      if (url) { const a = link(doc, url, c.commit, 'hash'); a.setAttribute('aria-label', `Commit ${c.commit} on GitHub`); top.append(a); }
      li.append(top, make(doc, 'h3', '', text(c.what)));
      let details = null;
      if (text(c.detail)) {
        details = make(doc, 'details');
        details.append(make(doc, 'summary', '', 'Details'), make(doc, 'p', '', c.detail));
        li.append(details);
      }
      list.append(li);
      items.push({ change: c, node: li, details, section });
    }
    section.append(head, list);
    return section;
  });
  root.replaceChildren(...sections);
  return { groups, items, sections };
}

// Show the entries that match; open the detail of an entry that matches only there; say how many.
export function applyFilter(view, query, count) {
  const q = text(query).trim();
  let shown = 0;
  const visible = new Map();
  for (const item of view.items) {
    const ok = matches(item.change, q);
    item.node.hidden = !ok;
    if (ok) { shown++; visible.set(item.section, true); }
    if (item.details) item.details.open = Boolean(q) && ok && !matches({ ...item.change, detail: '' }, q);
  }
  for (const s of view.sections ?? []) s.hidden = !visible.get(s);
  if (count) count.textContent = q ? `${plural(shown, 'change', 'changes')} of ${view.items.length} match` : `${plural(view.items.length, 'change', 'changes')} in ${plural(view.groups.length, 'version', 'versions')}`;
  return shown;
}

export async function start(doc, fetchFn) {
  const root = doc.getElementById('changes');
  const current = doc.getElementById('current');
  let data;
  try {
    const res = await fetchFn('/changes.json', { cache: 'no-cache' });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    data = await res.json();
    if (!data || typeof data !== 'object') throw Error('not a list');
  } catch {
    const p = make(doc, 'p', 'state error', 'The list of changes could not be loaded. Reload the page to try again, or open ');
    p.append(link(doc, '../changes.json', 'changes.json'), ' directly.');
    root.replaceChildren(p);
    if (current) current.replaceChildren();
    return null;
  }
  if (current) renderCurrent(doc, current, data);
  const view = renderTimeline(doc, root, data);
  const box = doc.getElementById('filter'), input = doc.getElementById('q'), count = doc.getElementById('count');
  if (box && input && view.items.length) {
    box.hidden = false;
    applyFilter(view, '', count);
    input.addEventListener('input', () => applyFilter(view, input.value, count));
  }
  return view;
}

if (typeof document !== 'undefined' && document.getElementById('changes')) start(document, (...a) => fetch(...a));
