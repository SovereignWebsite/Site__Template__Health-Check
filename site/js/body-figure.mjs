// Digital Me, always visible (Dinis, 13 Dec 2026: "the digital me needs to be visible all the time ... every answer
// changes something"). A plain inline SVG body, front and back, coloured from body-score.mjs, with a text list of the
// same areas, and a place to say where it hurts. It reads only the answers it is given and stores nothing.
// An illustration of the answers, not a diagnosis.
import { scores, levelOf } from './body-score.mjs';

const NS = 'http://www.w3.org/2000/svg';
export const PAIN_KINDS = [['pain', 'Pain'], ['stiff', 'Stiffness'], ['weak', 'Weakness']];
const NEUTRAL = '#dfe7e3', EMPTY = '#f4f7f5';

// The shapes of each area: [tag, attributes]. Front view centred on x 80, back view on x 205.
const SHAPES = {
  head: [['circle', { cx: 80, cy: 34, r: 22 }]],
  brain: [['ellipse', { cx: 80, cy: 29, rx: 12, ry: 9 }]],
  neck: [['rect', { x: 72, y: 55, width: 16, height: 13, rx: 3 }]],
  shoulders: [['ellipse', { cx: 52, cy: 78, rx: 14, ry: 9 }], ['ellipse', { cx: 108, cy: 78, rx: 14, ry: 9 }]],
  chest: [['rect', { x: 56, y: 70, width: 48, height: 112, rx: 12 }]],
  lungs: [['ellipse', { cx: 69, cy: 98, rx: 8, ry: 15 }], ['ellipse', { cx: 91, cy: 98, rx: 8, ry: 15 }]],
  heart: [['circle', { cx: 83, cy: 120, r: 6.5 }]],
  liver: [['ellipse', { cx: 70, cy: 138, rx: 9, ry: 6 }]],
  stomach: [['ellipse', { cx: 90, cy: 141, rx: 7, ry: 6 }]],
  kidneys: [['ellipse', { cx: 67, cy: 161, rx: 4.5, ry: 6 }], ['ellipse', { cx: 93, cy: 161, rx: 4.5, ry: 6 }]],
  arms: [['rect', { x: 33, y: 86, width: 11, height: 40, rx: 5 }], ['rect', { x: 116, y: 86, width: 11, height: 40, rx: 5 }],
    ['rect', { x: 31, y: 142, width: 11, height: 36, rx: 5 }], ['rect', { x: 118, y: 142, width: 11, height: 36, rx: 5 }]],
  elbows: [['circle', { cx: 37.5, cy: 134, r: 7 }], ['circle', { cx: 122.5, cy: 134, r: 7 }]],
  wrists_hands: [['ellipse', { cx: 36, cy: 190, rx: 7, ry: 10 }], ['ellipse', { cx: 124, cy: 190, rx: 7, ry: 10 }]],
  hips: [['rect', { x: 56, y: 182, width: 48, height: 22, rx: 9 }]],
  knees: [['circle', { cx: 67, cy: 268, r: 9 }], ['circle', { cx: 93, cy: 268, r: 9 }]],
  ankles_feet: [['ellipse', { cx: 64, cy: 340, rx: 10, ry: 7 }], ['ellipse', { cx: 96, cy: 340, rx: 10, ry: 7 }]],
  upper_back: [['rect', { x: 181, y: 70, width: 48, height: 54, rx: 12 }]],
  lower_back: [['rect', { x: 181, y: 126, width: 48, height: 56, rx: 12 }]],
};
// Parts that are not areas of their own, drawn neutral to complete the outline.
const OUTLINE = [['rect', { x: 59, y: 204, width: 17, height: 56, rx: 7 }], ['rect', { x: 84, y: 204, width: 17, height: 56, rx: 7 }],
  ['rect', { x: 60, y: 277, width: 14, height: 56, rx: 6 }], ['rect', { x: 86, y: 277, width: 14, height: 56, rx: 6 }],
  ['circle', { cx: 205, cy: 34, r: 22 }], ['rect', { x: 197, y: 55, width: 16, height: 13, rx: 3 }],
  ['rect', { x: 181, y: 182, width: 48, height: 22, rx: 9 }]];
// Draw order: the torso and limbs first, then the organs on top.
const ORDER = ['chest', 'upper_back', 'lower_back', 'hips', 'neck', 'shoulders', 'arms', 'elbows', 'wrists_hands', 'knees',
  'ankles_feet', 'head', 'brain', 'lungs', 'heart', 'liver', 'stomach', 'kidneys'];

function svgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

// bodyPanel(doc, { questions, map, editable }) -> { root, update(answers, pains, source), pains }
// update() recolours in place; onPains(pains) is called when the person adds or removes one.
export function bodyPanel(doc, { questions, map, onPains }) {
  const h = (tag, attrs = {}, ...kids) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
    }
    el.append(...kids.flat().filter(x => x != null && x !== false));
    return el;
  };
  const label = Object.fromEntries(map.areas.map(a => [a.id, a.label]));
  let pains = [], fixed = [], editable = true, last = { answers: {}, source: '' };

  const svg = svgEl(doc, 'svg', { viewBox: '0 0 250 360', class: 'body-svg', role: 'img', 'aria-labelledby': 'body-svg-title' });
  const svgTitle = svgEl(doc, 'title', { id: 'body-svg-title' });
  svgTitle.textContent = 'Body map, front and back. The list below the figure gives each area in words.';
  svg.append(svgTitle);
  for (const [tag, attrs] of OUTLINE) svg.append(svgEl(doc, tag, { ...attrs, fill: NEUTRAL, stroke: '#b9c7c1' }));
  const regions = {};
  for (const id of ORDER) {
    if (!label[id]) continue;
    const g = svgEl(doc, 'g', { class: 'region', 'data-area': id });
    const t = svgEl(doc, 'title');
    g.append(t);
    for (const [tag, attrs] of SHAPES[id]) g.append(svgEl(doc, tag, attrs));
    g.addEventListener('click', () => choose(id));
    svg.append(g);
    regions[id] = { g, t };
  }
  for (const [x, text] of [[80, 'Front'], [205, 'Back']]) {
    const caption = svgEl(doc, 'text', { x, y: 358, 'text-anchor': 'middle', class: 'body-caption' });
    caption.textContent = text;
    svg.append(caption);
  }

  const summary = h('span', { class: 'body-sum' });
  const dots = h('span', { class: 'body-dots', 'aria-hidden': 'true' });
  const source = h('p', { class: 'body-source' });
  const legend = h('ul', { class: 'body-legend' }, map.levels.map(l =>
    h('li', {}, h('span', { class: 'swatch', style: null, 'data-colour': l.colour }), l.label)));
  const list = h('ul', { class: 'body-list' });
  const listBox = h('details', { class: 'body-list-box' }, h('summary', {}, 'Each area in words'), list);

  // Where it hurts: an area (from the list or the figure), how much (0 to 10) and what kind.
  const area = h('select', { id: 'pain-area' }, map.areas.map(a => h('option', { value: a.id }, a.label)));
  const level = h('input', { type: 'range', id: 'pain-level', min: 0, max: 10, step: 1, value: 5 });
  const levelOut = h('output', { for: 'pain-level' }, '5');
  const kind = h('select', { id: 'pain-kind' }, PAIN_KINDS.map(([v, t]) => h('option', { value: v }, t)));
  const painList = h('ul', { class: 'pain-list' });
  const preview = () => { levelOut.textContent = level.value; draw(); };
  level.addEventListener('input', preview);
  area.addEventListener('change', preview);
  const painForm = h('details', { class: 'pain-box' },
    h('summary', {}, 'Where does it hurt or feel not as good as it could?'),
    h('p', { class: 'hint' }, 'Choose an area here or tap it on the figure, then say how much. This stays in this visit only.'),
    h('label', { class: 'field', for: 'pain-area' }, 'Area'), area,
    h('label', { class: 'field', for: 'pain-level' }, 'How much, 0 (none) to 10 (a lot)'), h('div', { class: 'pain-range' }, level, levelOut),
    h('label', { class: 'field', for: 'pain-kind' }, 'What kind'), kind,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: add }, 'Add to my body map')),
    painList);

  const root = h('details', { class: 'body-panel', id: 'digital-me-body' },
    h('summary', {}, h('span', { class: 'body-title' }, 'Digital Me body map'), dots, summary),
    h('div', { class: 'body-inner' },
      source, svg, legend,
      h('p', { class: 'hint' }, 'An illustration of your answers, not a diagnosis. Every answer changes at least one area.'),
      listBox, painForm));

  function choose(id) {
    if (!editable) return;
    area.value = id;
    painForm.open = true;
    root.open = true;
    preview();
    area.focus?.();
  }
  function add() {
    const entry = { area: area.value, level: Number(level.value), kind: kind.value };
    pains = pains.filter(p => p.area !== entry.area || p.kind !== entry.kind).concat(entry);
    onPains?.(pains);
    draw();
  }
  function remove(entry) {
    pains = pains.filter(p => p !== entry);
    onPains?.(pains);
    draw();
  }
  function draw() {
    // While the pain form is open, its slider previews live before it is added.
    const extra = editable && painForm.open ? [{ area: area.value, level: Number(level.value), kind: kind.value }] : [];
    const shown = editable ? pains : fixed;
    const s = scores(last.answers, questions, map, [...shown, ...extra]);
    const items = [];
    let watch = 0, problem = 0;
    dots.replaceChildren();
    for (const a of map.areas) {
      const v = s[a.id], lv = levelOf(v, map.levels);
      const colour = lv?.colour ?? EMPTY;
      const r = regions[a.id];
      if (r) {
        for (const shape of r.g.children) if (shape.tagName.toLowerCase() !== 'title') shape.setAttribute('fill', colour);
        r.g.setAttribute('data-level', lv?.label ?? 'none');
        r.t.textContent = a.label + ': ' + (lv ? lv.label : 'no answer yet');
      }
      if (lv?.label === map.levels[1]?.label) watch++;
      if (lv?.label === map.levels.at(-1)?.label) problem++;
      const hurts = shown.filter(p => p.area === a.id);
      items.push(h('li', { 'data-level': lv?.label ?? 'none' }, h('span', { class: 'swatch', 'data-colour': colour }),
        a.label + ': ' + (lv ? lv.label : 'no answer yet') +
        (hurts.length ? ' (' + hurts.map(p => PAIN_KINDS.find(k => k[0] === p.kind)[1].toLowerCase() + ' ' + p.level + ' of 10').join(', ') + ')' : '')));
      if (lv) dots.append(h('span', { class: 'swatch', 'data-colour': colour }));
    }
    list.replaceChildren(...items);
    for (const el of root.querySelectorAll('[data-colour]')) el.style.background = el.getAttribute('data-colour');
    const answered = Object.keys(s).length;
    summary.textContent = answered ? (problem + ' to look at, ' + watch + ' to watch') : 'Answer a question to colour it';
    source.textContent = last.source;
    painList.replaceChildren(...shown.map(p => h('li', {}, label[p.area] + ': ' +
      PAIN_KINDS.find(k => k[0] === p.kind)[1] + ' ' + p.level + ' of 10 ',
      h('button', { type: 'button', class: 'quiet', onclick: () => remove(p) }, 'Remove ' + label[p.area]))));
  }
  painForm.addEventListener('toggle', draw);

  return {
    root,
    // answers: the answers to draw; text: where they come from; mine: the person's current draft, which can take pains;
    // painsNow: the draft's entries, or a saved check's entries (shown, not editable).
    update(answers, text, mine = true, painsNow) {
      last = { answers: answers || {}, source: text || '' };
      editable = mine;
      if (mine && painsNow) pains = painsNow;
      if (!mine) fixed = painsNow || [];
      painForm.hidden = !mine;
      draw();
    },
    get pains() { return pains; },
    reset() { pains = []; painForm.open = false; draw(); },
  };
}
