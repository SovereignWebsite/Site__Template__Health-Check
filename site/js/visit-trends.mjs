// The same visit IDs join saved answers and symptoms. A blank check remains a gap.
// Only read observations already opened in this visit. No writes or additional requests.
// rows: saved checks, or the timeline (entry-log.mjs timeline), whose points carry their own pains. An entry point
// ({ kind: 'entry' }) is a column only in the chart of the answer or rating it changed, labelled Entry; every check is
// a column in every chart, a blank one a gap.
import { checkDate, foldPains, bandWord } from './api.mjs';
import { labels } from './graph-model.mjs';

const mainMetrics = new Set(['sleep_hours', 'exercise_days', 'energy']);
const pageSize = 5;
const readable = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const day = iso => new Date(iso).toLocaleDateString('en-GB', { day:'numeric', month:'short' });
const clock = iso => new Date(iso).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' });
const title = id => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('_', ' ');
const isEntry = r => r.kind === 'entry';

export function visitTrends(doc, h, rows, savedPains, onArea, { areas, questions = [] } = {}) {
  const all = rows.filter(r => Number.isFinite(Date.parse(r.savedAt)))
    .sort((a,b) => Date.parse(a.savedAt) - Date.parse(b.savedAt));
  const symptoms = new Map();
  // Start with the most recently rated area. Never split an old pair into two new sides. One series per area (B18):
  // its one rating from 0 to 10 at each point, older separate ratings folded (foldPains: pain, else stiffness).
  for (const r of [...all].reverse()) {
    for (const {area, level} of foldPains(r.pains || savedPains?.[r.id] || [])) {
      if (!readable(level,0,10)) continue;
      const id = area;
      if (!symptoms.has(id)) {
        const region = areas?.find(a => a.id === area);
        symptoms.set(id, {
          area, name:region?.label || title(area), label:(region?.label || title(area)) + ' · rating',
          canOpen: !areas || !!region,
          max:10, rating:true, band:true, values:new Map(),
        });
      }
      symptoms.get(id).values.set(r,level);
    }
  }
  const metrics = [...symptoms.values()];
  const own = metric => { metric.visits = all.filter(r => !isEntry(r) || metric.values.has(r)); return metric; };
  metrics.forEach(own);
  for (const q of questions) {
    if (mainMetrics.has(q.id) || !['number','scale'].includes(q.type)) continue;
    const values = new Map();
    for (const row of all) {
      const v = row.answers?.[q.id];
      if (!row.locked?.includes(q.id) && readable(v,q.min,q.max)) values.set(row,v);
    }
    if (values.size) metrics.push(own({ label:labels[q.id] || (q.added ? q.text : title(q.id)), values,
      max:q.max, rating:q.type === 'scale', unit:q.unit }));
  }
  if (!metrics.length) return null;
  const button = (text, fn, attrs={}) => h('button', { type:'button', onclick:fn, ...attrs }, text);
  const choice = h('select', { 'aria-label':'Choose a symptom or answer to compare', autocomplete:'off',
    onchange:e => select(metrics[Number(e.target.value)]) },
    metrics.map((metric,i) => h('option', {value:i}, metric.label)));
  const result = h('div', {class:'vt-result', role:'status', 'aria-atomic':'true'});
  const plot = h('div', {class:'vt-plot', role:'group'});
  const action = h('div', {class:'vt-action'});
  let metric, page, index;
  const earlier = button('Earlier', () => move(1), {class:'secondary'});
  const later = button('Later', () => move(-1), {class:'secondary'});
  const range = h('span', {'aria-live':'polite'});
  const pages = metrics.some(m => m.visits.length > pageSize) && h('div', {class:'vt-pages'}, earlier, range, later);
  const panel = h('section', { class:'visit-trends', 'aria-label':'Compare saved readings' },
    h('div', {class:'vt-header'}, h('h3', {}, 'Compare readings'), choice), result, plot, pages, action);
  let visits;
  function select(next) {
    metric = next;
    visits = metric.visits;
    if (pages) pages.hidden = visits.length <= pageSize;
    index = visits.findLastIndex(r => metric.values.has(r));
    page = Math.floor((visits.length - 1 - index) / pageSize);
    action.replaceChildren();
    if (metric.canOpen && onArea) action.append(button('Open ' + metric.name + ' in Digital Me',
      () => onArea(metric.area), {class:'secondary'}));
    draw();
  }
  function move(direction) {
    page += direction;
    index = visits.length - 1 - page * pageSize;
    draw();
    if (earlier.disabled) later.focus?.({preventScroll:true});
    if (later.disabled) earlier.focus?.({preventScroll:true});
  }
  function reading(v) {
    if (v == null) return 'No reading';
    return v + (metric.rating ? '/' + metric.max + (metric.band ? ', ' + bandWord(v, { lower: true }) : '') : ' ' + metric.unit);
  }
  function details() {
    const value = metric.values.get(visits[index]);
    const previous = visits.slice(0,index).findLast(r => metric.values.has(r));
    let detail = 'First reading';
    if (value == null) detail = 'No value recorded or available at this check.';
    else if (previous) {
      const prior = metric.values.get(previous);
      const d = Math.round((value-prior)*100)/100;
      const diff = !d ? 'Unchanged' : (d>0 ? '+' : '') + d +
        (metric.rating ? (Math.abs(d) === 1 ? ' point' : ' points') : ' ' + metric.unit);
      detail = diff + ' since ' + checkDate(previous.savedAt) + ' (' + reading(prior) + ')';
    }
    result.replaceChildren(h('strong', {}, reading(value)), h('div', {},
      h('b', {}, checkDate(visits[index].savedAt) + (isEntry(visits[index]) ? ' · Entry' : '')), h('span', {}, detail)));
  }
  // Each column is one check, regardless of elapsed time. A reported zero has a baseline mark.
  function bar(v, ceiling) {
    if (!doc.createElementNS) return null;
    const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 32 86');
    svg.setAttribute('aria-hidden','true');
    if (v != null) {
      const shape = doc.createElementNS('http://www.w3.org/2000/svg','rect');
      const height = v === 0 ? 2 : Math.max(3,84*v/ceiling);
      shape.setAttribute('height',height);
      shape.setAttribute('width',32);
      shape.setAttribute('y',84-height);
      shape.setAttribute('rx',4);
      svg.append(shape);
    }
    return svg;
  }
  function draw() {
    const end = visits.length - page * pageSize;
    const start = Math.max(0,end-pageSize);
    const ceiling = metric.rating ? metric.max : [...metric.values.values()].reduce((a,b) => Math.max(a,b),1);
    const columns = visits.slice(start,end).map((r,j) => {
      const value = metric.values.get(r);
      // An entry (a change made between checks) says so under its time.
      const column = button([h('b', {}, value == null ? 'N/A' : String(value)), bar(value,ceiling),
        h('span', {}, day(r.savedAt)), h('small', {}, clock(r.savedAt)), isEntry(r) && h('small', {class:'vt-kind'}, 'Entry')], () => {
        index = start+j;
        columns.forEach((item,i) => item.setAttribute('aria-pressed',String(j===i)));
        details();
      }, { 'aria-label':(isEntry(r) ? 'Entry, ' : '') + checkDate(r.savedAt) + ' · ' + reading(value), 'aria-pressed':String(index===start+j),
        ...(isEntry(r) ? { class:'vt-entry' } : {}) });
      return column;
    });
    const mixed = visits.some(isEntry);
    plot.setAttribute('aria-label', metric.label + (mixed ? ' by check and entry' : ' by check'));
    plot.replaceChildren(...columns);
    range.textContent = (mixed ? 'Readings ' : 'Checks ') + (start+1) + '–' + end + ' of ' + visits.length;
    earlier.disabled = !start;
    later.disabled = end === visits.length;
    details();
  }
  select(metrics[0]);
  return panel;
}
