export const samples = [
  [6,2,2], [6.5,2,3], [6,3,2], [7,3,3], [7.5,2,4], [7,4,3], [7.5,4,4], [8,4,4],
].map(([sleep_hours,exercise_days,energy], i) => ({
  savedAt: new Date(Date.UTC(2026,9,24 + 7*i)).toISOString(), answers: { sleep_hours, exercise_days, energy },
}));

const metrics = [
  ['sleep_hours','Sleep','h','Hours per night'],
  ['exercise_days','Activity','days','Exercise days per week','days a week'], // the tile says per week, as the question does (R3-10)
  ['energy','Energy','/ 5','Energy rating out of five'],
];
// A locked (still encrypted) or missing answer is not a number: it is left out of the line and shown as locked.
const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
const date = s => new Date(s).toLocaleDateString('en-GB', { day:'numeric', month:'short', timeZone:'UTC' });

// One line per check in History (R5-05): "Sleep 7.5 h · Activity 5 days a week · Energy 4/5", from answers already
// read, so it costs no extra Drive request. An answer listed in `locked` (still encrypted) reads "locked"; one that
// is missing or not a number reads "not answered". Nothing is guessed. Display only.
export function checkSummary(answers = {}, locked = []) {
  return metrics.map(([id, label, unit, , tile = unit]) => {
    if (locked.includes(id)) return label + ' locked';
    const n = num(answers?.[id]);
    if (n === null) return label + ' not answered';
    return label + ' ' + n + (unit === '/ 5' ? '/5' : id === 'exercise_days' && n === 1 ? ' day a week' : ' ' + tile);
  }).join(' · ');
}
// The same line from a sheet row as stored (an older account before migration, cells read already): a clear cell is
// its number, a cell isLocked(cell) accepts (ciphertext) is locked, an empty cell is not answered.
export function cellSummary(headers, cells = [], isLocked) {
  const answers = {}, locked = [];
  for (const [id] of metrics) {
    const v = cells[headers.indexOf(id)];
    if (isLocked(v)) locked.push(id);
    else if (v !== '' && v !== undefined && v !== null) answers[id] = Number(v);
  }
  return checkSummary(answers, locked);
}

// options.deltas: each tile also says how its latest readable value differs from the first readable one in the chart
// (the signed-in dashboard; Dinis, 13 Dec 2026: "the post login home page should be kinda a dashboard and show starts").
// rows: saved checks, or the timeline (entry-log.mjs timeline): its entry points ({ kind: 'entry' }) are drawn only in
// the chart of the answer they changed, labelled Entry; every check is in every chart (a locked answer reads Locked).
const isEntry = r => r.kind === 'entry';
export function dashboard(doc, h, rows, example = false, options = {}) {
  const all = [...rows].sort((a,b) => Date.parse(a.savedAt) - Date.parse(b.savedAt));
  const series = id => all.filter(r => !isEntry(r) || num(r.answers?.[id]) !== null).slice(-8);
  let items = series(metrics[0][0]);
  const panel = h('section', { class:'trends', 'aria-label': example ? 'Example results' : 'Your recent results' });
  const plot = h('div', { class:'plot' });
  const choices = h('div', { class:'metrics' });
  const controls = metrics.map(([id, label, unit, , tile = unit], i) => {
    const n = num(series(id).at(-1).answers?.[id]);
    return h('button', { type:'button', onclick: () => draw(i) },
      // R6-03: the space before the unit is outside it, and the unit is one box (home.css), so a narrow tile puts
      // "days a week" whole under the number rather than splitting it ("5 days a / week").
      label, h('strong', {}, n === null ? 'Locked' : String(n), n !== null && ' ', n !== null && h('small', {}, tile)),
      options.deltas && change(id, unit));
  });
  function change(id, unit) {
    const known = series(id).flatMap(r => num(r.answers?.[id]) === null ? [] : [[num(r.answers[id]), r.savedAt]]);
    if (known.length < 2) return h('small', { class:'delta' }, known.length ? 'First check' : 'No readable value');
    const d = Math.round((known.at(-1)[0] - known[0][0]) * 10) / 10;
    const size = d === 0 ? 'No change' : (d > 0 ? '+' : '') + d + (unit === '/ 5' ? (Math.abs(d) === 1 ? ' point' : ' points') : ' ' + unit);
    return h('small', { class:'delta' + (d > 0 ? ' up' : d < 0 ? ' down' : '') }, size + ' since ' + date(known[0][1]));
  }
  choices.append(...controls);
  const count = h('span', {});
  // The chart draws the latest 8 points of a measure. When it leaves some out, the count says so (T-18 point 5:
  // "Latest 8 of 9 checks"); checks and entries are counted separately.
  const counted = () => {
    const id = metrics[shown][0];
    const entries = items.filter(isEntry).length, checks = items.length - entries;
    const allEntries = all.filter(r => isEntry(r) && num(r.answers?.[id]) !== null).length, allChecks = all.filter(r => !isEntry(r)).length;
    const cut = checks < allChecks || entries < allEntries;
    const checkWords = checks < allChecks ? checks + ' of ' + allChecks + (allChecks === 1 ? ' check' : ' checks') : checks + (checks === 1 ? ' check' : ' checks');
    const entryWords = entries < allEntries ? entries + ' of ' + allEntries + (allEntries === 1 ? ' entry' : ' entries') :
      entries + (entries === 1 ? ' entry' : ' entries');
    count.textContent = (cut ? 'Latest ' : '') + checkWords + (entries || entries < allEntries ? ', ' + entryWords : '');
  };
  panel.append(h('div', { class:'chart-title' }, h('strong', {}, example ? 'Example results' : options.title || 'Recent results'),
    count), choices, plot);
  // The chart widens with its card instead of growing taller (Dinis, 13 Dec 2026: "make most use of screen width"):
  // the drawing is W units wide and 140 high, W chosen so the chart stays between 140 and 220 pixels tall.
  let shown = 0, W = 420;
  function width() {
    const px = plot.clientWidth || 0;
    if (!px) return 420;
    const tall = Math.min(220, Math.max(140, px / 3));
    return Math.max(300, Math.round(px * 140 / tall));
  }
  function draw(i) {
    shown = i;
    W = width();
    const k = W === 420 ? 1 : (plot.clientWidth || W) / W;
    controls.forEach((c,j) => c.setAttribute('aria-pressed', String(i === j)));
    const [id,,unit,caption] = metrics[i];
    items = series(id);
    counted();
    const values = items.map(r => num(r.answers?.[id]));
    const known = values.flatMap((v,j) => v === null ? [] : [[v,j]]);
    if (!known.length) {
      plot.replaceChildren(h('div', { class:'chart-title' }, caption, h('strong', {}, 'Locked')),
        h('p', {}, 'No readable values to chart yet.'));
      return;
    }
    const nums = known.map(([v]) => v);
    const start = Math.max(0, Math.min(...nums)-1), end = Math.max(...nums)+0.5;
    const data = known.map(([v,j]) => [items.length === 1 ? W/2 : 9 + (W-18)*j/(items.length-1), 128 - 118*(v-start)/(end-start), j]);
    const delta = nums.at(-1) - nums[0];
    plot.replaceChildren(h('div', { class:'chart-title' }, caption,
      h('strong', {}, nums.length < 2 ? 'First check' : delta === 0 ? 'No change' :
        (delta>0 ? '+' : '') + delta + (unit === '/ 5' ? ' points' : ' ' + unit))));
    if (doc.createElementNS) {
      const svg = (tag, attrs) => {
        const el = doc.createElementNS('http://www.w3.org/2000/svg',tag);
        for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
        return el;
      };
      const chart = svg('svg',{viewBox:'0 0 ' + W + ' 140', role:'img', 'aria-label': caption + '. ' +
        items.map((r,j) => date(r.savedAt) + (isEntry(r) ? ' entry ' : ' ') + (values[j] ?? 'locked')).join(', ')});
      const defs = svg('defs',{}), gradient = svg('linearGradient',{id:'hc-fill',x1:0,x2:0,y1:0,y2:1});
      [0,1].forEach(offset => gradient.append(svg('stop',{offset,'stop-color':'#32ba97','stop-opacity': offset ? 0.025 : 0.34})));
      defs.append(gradient);
      chart.append(defs);
      for (const y of [18,54,90,126]) chart.append(svg('path',{d:'M0 '+y+'h'+W,stroke:'#dfeae8','stroke-dasharray':'4 4','vector-effect':'non-scaling-stroke'}));
      const points = data.map(([x,y]) => x + ',' + y).join(' ');
      chart.append(svg('polygon',{points:points+' '+data.at(-1)[0]+',136 '+data[0][0]+',136', fill:'url(#hc-fill)'}),
        svg('polyline',{points,fill:'none',stroke:'#087760','stroke-width':3,'stroke-linejoin':'round','vector-effect':'non-scaling-stroke'}));
      data.forEach(([cx,cy,j],n) => {
        // An entry (a change between checks) is a filled dot; a check is an open one.
        const dot = svg('circle',{cx,cy,r: (n === data.length-1 ? 6 : 4) / k,fill: isEntry(items[j]) ? '#087760' : '#fff',stroke:'#087760','stroke-width':3,'vector-effect':'non-scaling-stroke'});
        const title = svg('title',{});
        title.textContent = date(items[j].savedAt) + ' · ' + values[j] + ' ' + unit + ' · ' + (isEntry(items[j]) ? 'Entry' : 'Check');
        dot.append(title);
        chart.append(dot);
      });
      plot.append(chart);
    }
    plot.append(h('div', { class:'chart-dates' }, ...items.map((r,j) => h('span', {},
      h('b', {}, values[j] === null ? 'Locked' : String(values[j])), date(r.savedAt),
      isEntry(r) && h('small', { class:'point-kind' }, 'Entry')))));
  }
  draw(0);
  const RO = doc.defaultView?.ResizeObserver;
  if (RO) new RO(() => { if (Math.abs(width() - W) > 8) draw(shown); }).observe(plot);
  return panel;
}

// A split hero (round 1, R1-11): wide, the example card sits beside the copy, level with the heading, and comes
// before the actions in the page, so Tab no longer goes down to the actions and back up to the card. Narrow, the
// card is below the actions, and comes after them. The layout itself is in home.css (.hero.split).
export function heroOrder(win, card, next) {
  const wide = win?.matchMedia?.('(min-width: 60.01rem)');
  if (!wide || !next) return;
  const place = () => (wide.matches ? next.before(card) : next.after(card));
  place();
  wide.addEventListener('change', place);
}
