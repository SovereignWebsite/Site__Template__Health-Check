export const samples = [
  [6,2,2], [6.5,2,3], [6,3,2], [7,3,3], [7.5,2,4], [7,4,3], [7.5,4,4], [8,4,4],
].map(([sleep_hours,exercise_days,energy], i) => ({
  savedAt: new Date(Date.UTC(2026,9,24 + 7*i)).toISOString(), answers: { sleep_hours, exercise_days, energy },
}));

const metrics = [
  ['sleep_hours','Sleep','h','Hours per night'],
  ['exercise_days','Activity','days','Exercise days per week'],
  ['energy','Energy','/ 5','Energy rating out of five'],
];
// A locked (still encrypted) or missing answer is not a number: it is left out of the line and shown as locked.
const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
const date = s => new Date(s).toLocaleDateString('en-GB', { day:'numeric', month:'short', timeZone:'UTC' });

export function dashboard(doc, h, rows, example = false) {
  const items = [...rows].sort((a,b) => Date.parse(a.savedAt) - Date.parse(b.savedAt)).slice(-8);
  const panel = h('section', { class:'trends', 'aria-label': example ? 'Example results' : 'Your recent results' });
  const plot = h('div', { class:'plot' });
  const choices = h('div', { class:'metrics' });
  const latest = items.at(-1);
  const controls = metrics.map(([id, label, unit], i) => {
    const n = num(latest.answers?.[id]);
    return h('button', { type:'button', onclick: () => draw(i) },
      label, h('strong', {}, n === null ? 'Locked' : String(n), n !== null && h('small', {}, ' ' + unit)));
  });
  choices.append(...controls);
  panel.append(h('div', { class:'chart-title' }, h('strong', {}, example ? 'Example results' : 'Recent results'),
    h('span', {}, items.length + (items.length === 1 ? ' check' : ' checks'))), choices, plot);
  function draw(i) {
    controls.forEach((c,j) => c.setAttribute('aria-pressed', String(i === j)));
    const [id,,unit,caption] = metrics[i];
    const values = items.map(r => num(r.answers?.[id]));
    const known = values.flatMap((v,j) => v === null ? [] : [[v,j]]);
    if (!known.length) {
      plot.replaceChildren(h('div', { class:'chart-title' }, caption, h('strong', {}, 'Locked')),
        h('p', {}, 'No readable values to chart yet.'));
      return;
    }
    const nums = known.map(([v]) => v);
    const start = Math.max(0, Math.min(...nums)-1), end = Math.max(...nums)+0.5;
    const data = known.map(([v,j]) => [items.length === 1 ? 210 : 9 + 402*j/(items.length-1), 128 - 118*(v-start)/(end-start), j]);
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
      const chart = svg('svg',{viewBox:'0 0 420 140', role:'img', 'aria-label': caption + '. ' +
        items.map((r,j) => date(r.savedAt) + ' ' + (values[j] ?? 'locked')).join(', ')});
      const defs = svg('defs',{}), gradient = svg('linearGradient',{id:'hc-fill',x1:0,x2:0,y1:0,y2:1});
      [0,1].forEach(offset => gradient.append(svg('stop',{offset,'stop-color':'#32ba97','stop-opacity': offset ? 0.025 : 0.34})));
      defs.append(gradient);
      chart.append(defs);
      for (const y of [18,54,90,126]) chart.append(svg('path',{d:'M0 '+y+'h420',stroke:'#dfeae8','stroke-dasharray':'4 4'}));
      const points = data.map(([x,y]) => x + ',' + y).join(' ');
      chart.append(svg('polygon',{points:points+' '+data.at(-1)[0]+',136 '+data[0][0]+',136', fill:'url(#hc-fill)'}),
        svg('polyline',{points,fill:'none',stroke:'#087760','stroke-width':3,'stroke-linejoin':'round'}));
      data.forEach(([cx,cy,j],k) => {
        const dot = svg('circle',{cx,cy,r: k === data.length-1 ? 6 : 4,fill:'#fff',stroke:'#087760','stroke-width':3});
        const title = svg('title',{});
        title.textContent = date(items[j].savedAt) + ' · ' + values[j] + ' ' + unit;
        dot.append(title);
        chart.append(dot);
      });
      plot.append(chart);
    }
    plot.append(h('div', { class:'chart-dates' }, ...items.map((r,j) => h('span', {},
      h('b', {}, values[j] === null ? 'Locked' : String(values[j])), date(r.savedAt)))));
  }
  draw(0);
  return panel;
}
