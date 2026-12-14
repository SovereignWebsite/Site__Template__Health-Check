// Digital Me, always visible (Dinis, 13 Dec 2026: "the digital me needs to be visible all the time ... every answer
// changes something"). A plain inline SVG body, front and back, coloured from body-score.mjs, with a text list of the
// same areas, and a place to say where it hurts. It reads only the answers it is given and stores nothing.
// An illustration of the answers, not a diagnosis.
import { portrait } from './me-portrait.mjs';
import { areaQuestions } from './area-questions.mjs';
import { scores, levelOf, kindsFor, areasFor, areaLabel } from './api.mjs';

const NS = 'http://www.w3.org/2000/svg';
export const PAIN_KINDS = [['pain', 'Pain'], ['stiff', 'Stiffness'], ['weak', 'Weakness']];
const NEUTRAL = '#dfe7e3', EMPTY = '#f4f7f5';

// The shapes of each area: [tag, attributes]. Front view centred on x 80, back view on x 205. Left and right are the
// person's own sides (B5): the front view faces the viewer, so the person's right side is drawn on the viewer's left
// (x below 80) and their left side on the viewer's right. The back view draws only the back, with no paired areas.
const SHAPES = {
  head: [['circle', { cx: 80, cy: 34, r: 22 }]],
  brain: [['ellipse', { cx: 80, cy: 29, rx: 12, ry: 9 }]],
  neck: [['rect', { x: 72, y: 55, width: 16, height: 13, rx: 3 }]],
  right_shoulder: [['ellipse', { cx: 52, cy: 78, rx: 14, ry: 9 }]],
  left_shoulder: [['ellipse', { cx: 108, cy: 78, rx: 14, ry: 9 }]],
  chest: [['rect', { x: 56, y: 70, width: 48, height: 112, rx: 12 }]],
  lungs: [['ellipse', { cx: 69, cy: 98, rx: 8, ry: 15 }], ['ellipse', { cx: 91, cy: 98, rx: 8, ry: 15 }]],
  heart: [['circle', { cx: 83, cy: 120, r: 6.5 }]],
  liver: [['ellipse', { cx: 70, cy: 138, rx: 9, ry: 6 }]],
  stomach: [['ellipse', { cx: 90, cy: 141, rx: 7, ry: 6 }]],
  kidneys: [['ellipse', { cx: 67, cy: 161, rx: 4.5, ry: 6 }], ['ellipse', { cx: 93, cy: 161, rx: 4.5, ry: 6 }]],
  right_arm: [['rect', { x: 33, y: 86, width: 11, height: 40, rx: 5 }], ['rect', { x: 31, y: 142, width: 11, height: 36, rx: 5 }]],
  left_arm: [['rect', { x: 116, y: 86, width: 11, height: 40, rx: 5 }], ['rect', { x: 118, y: 142, width: 11, height: 36, rx: 5 }]],
  right_elbow: [['circle', { cx: 37.5, cy: 134, r: 7 }]],
  left_elbow: [['circle', { cx: 122.5, cy: 134, r: 7 }]],
  right_wrist_hand: [['ellipse', { cx: 36, cy: 190, rx: 7, ry: 10 }]],
  left_wrist_hand: [['ellipse', { cx: 124, cy: 190, rx: 7, ry: 10 }]],
  right_hip: [['rect', { x: 56, y: 182, width: 24, height: 22, rx: 9 }]],
  left_hip: [['rect', { x: 80, y: 182, width: 24, height: 22, rx: 9 }]],
  right_knee: [['circle', { cx: 67, cy: 268, r: 9 }]],
  left_knee: [['circle', { cx: 93, cy: 268, r: 9 }]],
  right_ankle_foot: [['ellipse', { cx: 64, cy: 340, rx: 10, ry: 7 }]],
  left_ankle_foot: [['ellipse', { cx: 96, cy: 340, rx: 10, ry: 7 }]],
  upper_back: [['rect', { x: 181, y: 70, width: 48, height: 54, rx: 12 }]],
  lower_back: [['rect', { x: 181, y: 126, width: 48, height: 56, rx: 12 }]],
};
// Parts that are not areas of their own, drawn neutral to complete the outline.
const OUTLINE = [['rect', { x: 59, y: 204, width: 17, height: 56, rx: 7 }], ['rect', { x: 84, y: 204, width: 17, height: 56, rx: 7 }],
  ['rect', { x: 60, y: 277, width: 14, height: 56, rx: 6 }], ['rect', { x: 86, y: 277, width: 14, height: 56, rx: 6 }],
  ['circle', { cx: 205, cy: 34, r: 22 }], ['rect', { x: 197, y: 55, width: 16, height: 13, rx: 3 }],
  ['rect', { x: 181, y: 182, width: 48, height: 22, rx: 9 }]];
// Draw order: the torso and limbs first, then the organs on top. The neck comes after the head so its larger hit
// area wins where the two meet.
const ORDER = ['chest', 'upper_back', 'lower_back', 'right_hip', 'left_hip', 'right_shoulder', 'left_shoulder', 'right_arm',
  'left_arm', 'right_elbow', 'left_elbow', 'right_wrist_hand', 'left_wrist_hand', 'right_knee', 'left_knee', 'right_ankle_foot',
  'left_ankle_foot', 'head', 'neck', 'brain', 'lungs', 'heart', 'liver', 'stomach', 'kidneys'];
// Keyboard order (arrow keys): top to bottom on the front, each pair as drawn from the viewer's left (the person's
// right), then the back.
export const KEY_ORDER = ['head', 'brain', 'neck', 'right_shoulder', 'left_shoulder', 'lungs', 'heart', 'chest', 'right_arm',
  'left_arm', 'right_elbow', 'left_elbow', 'liver', 'stomach', 'kidneys', 'right_wrist_hand', 'left_wrist_hand', 'right_hip',
  'left_hip', 'right_knee', 'left_knee', 'right_ankle_foot', 'left_ankle_foot', 'upper_back', 'lower_back'];
// Every area is a target of at least 24 by 24 px at a phone's width (R8-04, WCAG 2.5.8): an invisible shape behind
// each small part, at least HIT viewBox units across (the figure is drawn about 240 px wide for 250 units).
const HIT = 26;
export function hitShape([tag, a]) {
  const r = HIT / 2;
  if (tag === 'circle') return ['circle', { cx: a.cx, cy: a.cy, r: Math.max(a.r, r) }];
  if (tag === 'ellipse') return ['ellipse', { cx: a.cx, cy: a.cy, rx: Math.max(a.rx, r), ry: Math.max(a.ry, r) }];
  const width = Math.max(a.width, HIT), height = Math.max(a.height, HIT);
  return ['rect', { x: a.x - (width - a.width) / 2, y: a.y - (height - a.height) / 2, width, height, rx: a.rx }];
}
// The accessible name of an area on the figure: "Right knee, Problem" or "Right knee, Problem: pain 7 of 10".
export function regionName(areaLabel, levelLabel, hurts = []) {
  return areaLabel + ', ' + (levelLabel || 'no answer yet') +
    (hurts.length ? ': ' + hurts.map(p => kindWord(p.kind) + ' ' + p.level + ' of 10').join(', ') : '');
}
const kindWord = kind => (PAIN_KINDS.find(k => k[0] === kind)?.[1] ?? kind).toLowerCase();

function svgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export const HINT = 'An illustration of your answers, not a diagnosis. Every answer changes at least one area.';
// bodyPanel(doc, { questions, map, editable, hint }) -> { root, update(answers, pains, source), pains }
// hint: the note under the figure; the doctor view passes its own, about the patient's answers (R9-04).
// update() recolours in place; onPains(pains) is called when the person adds or removes one.
// title: the panel's name (the visit's questionnaire calls it "This check", T-18 point 4); onDated: when given, a
// button under the title goes back to the dated values (the visit's Digital Me page).
export function bodyPanel(doc, { questions, map, onPains, onChoose, onQuestion, previous, previousRating, unified = false, hint = HINT,
  title = 'Digital Me body map', onDated = null }) {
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
  // An entry's area in words; an older entry on an old pair id reads "Knees (both)".
  const entryLabel = id => areaLabel(map, id);
  let pains = [], fixed = [], base = [], editable = true, last = { answers: {}, source: '' };

  // The figure is one group of buttons (R8-05): one Tab stop, arrow keys between areas (roving tabindex), Enter or
  // Space chooses the area in the form below, as a tap does.
  const svg = svgEl(doc, 'svg', { viewBox: '0 0 250 360', class: 'body-svg', role: 'group', 'aria-labelledby': 'body-svg-title' });
  const svgTitle = svgEl(doc, 'title', { id: 'body-svg-title' });
  svgTitle.textContent = 'Body map, front and back. Arrow keys move between areas; Enter chooses one. The list below gives each area in words.';
  svg.append(svgTitle);
  for (const [tag, attrs] of OUTLINE) svg.append(svgEl(doc, tag, { ...attrs, fill: NEUTRAL, stroke: '#b9c7c1' }));
  const regions = {};
  const available = KEY_ORDER.filter(id => label[id]);
  let keyed = available;
  // Keep a single set of keyboard buttons. Only the current portrait view is mounted.
  // The diagram remains a fallback for readers and visits without the new portrait.
  const art = unified && portrait(doc, choose, { regions, prefix: 'rail-' });
  let view = 'Front';
  const views = ['Front','Back','Inside'];
  const tabs = views.map(v => h('button', { type:'button', onclick: () => { view = v; draw(); } }, v));
  const cue = h('div', { class:'rail-cue' });
  const visual = art ? h('div', { class:'me-portrait rail-portrait' },
    h('div', { class:'me-views' }, tabs), art.figure, cue) : svg;
  let current = keyed[0];
  for (const id of ORDER) {
    if (!label[id]) continue;
    // Named from the start (axe aria-command-name, reported on a site built from this template): paint() refines it.
    const g = svgEl(doc, 'g', { class: 'region', 'data-area': id, 'aria-controls': 'pain-editor', role: 'button', tabindex: id === current ? 0 : -1, 'aria-label': label[id] });
    const t = svgEl(doc, 'title');
    t.textContent = label[id];
    g.append(t);
    for (const shape of art ? [] : SHAPES[id]) {
      const [tag, attrs] = hitShape(shape);
      g.append(svgEl(doc, tag, { ...attrs, class: 'hit', fill: 'transparent' }));
    }
    const shapes = art ? [] : SHAPES[id].map(([tag, attrs]) => svgEl(doc, tag, attrs));
    g.append(...shapes);
    g.addEventListener('click', () => choose(id));
    g.addEventListener('keydown', e => key(e, id));
    if (!art) svg.append(g);
    regions[id] = { g, t, shapes };
  }
  function rove(id, focus = true) {
    current = id;
    for (const [rid, r] of Object.entries(regions)) r.g.setAttribute('tabindex', rid === id ? 0 : -1);
    if (focus) regions[id]?.g.focus?.();
  }
  function key(e, id) {
    const i = keyed.indexOf(id), n = keyed.length;
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault?.(); rove(keyed[(to + n) % n]); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); choose(id, true); }
  }
  for (const [x, text] of [[80, 'Front'], [205, 'Back']]) {
    const caption = svgEl(doc, 'text', { x, y: 358, 'text-anchor': 'middle', class: 'body-caption' });
    caption.textContent = text;
    svg.append(caption);
  }

  const summary = h('span', { class: 'body-sum' });
  const reported = h('strong', { class: 'body-reading' });
  const calculation = h('p', { class: 'body-source' });
  const dots = h('span', { class: 'body-dots', 'aria-hidden': 'true' });
  const source = h('p', { class: 'body-source' });
  const legend = h('ul', { class: 'body-legend' }, map.levels.map(l =>
    h('li', {}, h('span', { class: 'swatch', style: null, 'data-colour': l.colour }), l.label)));
  const list = h('ul', { class: 'body-list' });
  const listBox = h('details', { class: 'body-list-box' }, h('summary', {}, 'Each area in words'), list);

  // Where it hurts: an area (from the list or the figure), how much (0 to 10) and what kind.
  const area = h('select', { id: 'pain-area' }, map.areas.map(a => h('option', { value: a.id }, a.label)));
  const level = h('input', { type: 'range', id: 'pain-level', min: 0, max: 10, step: 1, value: 0 });
  const levelOut = h('output', { for: 'pain-level' }, '–');
  const kind = h('select', { id: 'pain-kind' }, PAIN_KINDS.map(([v, t]) => h('option', { value: v }, t)));
  const painList = h('ul', { class: 'pain-list' });
  const matches = p => p.area === area.value && p.kind === kind.value;
  const reading = () => ({ area: area.value, level: Number(level.value), kind: kind.value });
  let editing = false;
  function showLevel(n) {
    levelOut.textContent = n == null ? '–' : String(n);
    level.setAttribute('aria-valuetext', n == null ? 'Unrated. Add to record zero.' : n + ' of 10');
  }
  function syncLevel() {
    editing = false;
    const n = pains.find(matches)?.level;
    level.value = String(n ?? 0);
    showLevel(n);
  }
  // Only the kinds that make sense for the chosen area (R8-08, R10-07).
  function offerKinds() {
    const allowed = kindsFor(map, area.value);
    for (const o of kind.options ?? []) { o.hidden = !allowed.includes(o.value); o.disabled = !allowed.includes(o.value); }
    if (!allowed.includes(kind.value)) kind.value = allowed[0];
  }
  function selectReading() {
    if (art) {
      view = art.viewFor(area.value, view);
      rove(area.value, false);
    }
    offerKinds();
    onChoose?.(area.value);
    syncLevel();
    draw();
  }
  offerKinds();
  syncLevel();
  level.addEventListener('input', () => { editing = true; showLevel(level.value); draw(); });
  area.addEventListener('change', selectReading);
  kind.addEventListener('change', selectReading);
  const linked = areaQuestions(h, { questions, map, previous, onQuestion });
  const prompt = h('summary', {}, 'Choose an area to rate'); // named from the start (axe summary-name); paint() updates it
  const prior = h('div', { class:'rail-prior' });
  const controls = h('div', { class: 'pain-grid' },
    h('div', { class: 'pain-cell pain-where' }, h('label', { class: 'field', for: 'pain-area' }, 'Area'), area),
    h('div', { class: 'pain-cell' }, h('label', { class: 'field', for: 'pain-kind' }, 'What kind'), kind),
    prior,
    h('div', { class: 'pain-cell pain-how' }, h('label', { class: 'field', for: 'pain-level' }, 'Intensity · 0 to 10'),
      h('div', { class: 'pain-range' }, level, levelOut)),
    h('div', { class: 'actions pain-add' }, h('button', { type: 'button', class: 'secondary', onclick: add }, 'Add to my body map')));
  const painForm = h('details', { class: 'pain-box', id: 'pain-editor' }, prompt, controls,
    h('p', { class: 'hint' }, 'Slide to preview. Add records the value in this draft, including zero.'),
    linked?.root, painList);
  const root = h('details', { class: 'body-panel', id: 'digital-me-body' },
    h('summary', {}, h('span', { class: 'body-title' }, title), reported, dots, summary),
    h('div', { class: 'body-inner' },
      onDated && h('p', { class: 'hint body-dated' }, 'This map shows this check only. ',
        h('button', { type: 'button', class: 'quiet', onclick: onDated }, 'See your dated values on Digital Me')),
      h('div', { class: 'body-studio' }, visual, h('div', { class: 'body-tools' }, painForm)),
      legend, calculation, source, h('p', { class: 'hint' }, hint), listBox));

  function choose(id, byKey = false) {
    if (!editable) return;
    rove(id, false);
    area.value = id;
    painForm.open = true;
    root.open = true;
    selectReading();
    // Reveal the editor, not the full panel or the top of the page. This includes the
    // editor's own scroll frame when the rail is sticky. A tap never opens a native picker.
    controls.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (byKey) area.focus?.({ preventScroll: true });
  }
  function add() {
    pains = pains.filter(p => !matches(p)).concat(reading());
    syncLevel();
    onPains?.(pains);
    draw();
  }
  function remove(entry) {
    pains = pains.filter(p => p !== entry);
    if (matches(entry)) syncLevel();
    onPains?.(pains);
    draw();
  }
  function draw() {
    // Replace only this reading in the preview. Otherwise a previous higher value masks a correction.
    const shown = editable ? pains : fixed;
    const own = editable && painForm.open && editing ? shown.filter(p => !matches(p)).concat(reading()) : shown;
    // The latest ratings under the draft's own (Review), so the map shows where the person is now.
    const preview = editable && base.length ? base.filter(b => !own.some(p => p.area === b.area && p.kind === b.kind)).concat(own) : own;
    const s = scores(last.answers, questions, map, preview);
    // Keep the number visible even when the map is folded. The portrait uses a continuous
    // scale, whereas this map groups the combined score into bands.
    const selected = editable && painForm.open;
    prompt.textContent = selected ? label[area.value] + ' · ' + kindWord(kind.value) : 'Choose an area to rate';
    linked?.show(selected ? area.value : null, last.answers);
    const earlier = selected && previousRating?.(area.value, kind.value);
    prior.hidden = earlier?.level == null;
    prior.textContent = prior.hidden ? '' : 'Last saved · ' + earlier.level + '/10 · ' +
      new Date(earlier.at).toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'});
    if (art) {
      tabs.forEach((t,i) => t.setAttribute('aria-pressed', String(views[i] === view)));
      keyed = available.filter(id => art.viewFor(id, view) === view);
      if (!keyed.includes(current)) rove(keyed[0], false);
      const active = selected && keyed.includes(area.value) ? area.value : null;
      const band = id => levelOf(s[id], map.levels);
      const bands = new Map(keyed.filter(id => band(id)).map(id => [id, band(id).colour]));
      art.render(view, active, bands);
      cue.textContent = active ? label[active] + ' · ' + (band(active)?.label || 'No data') + ' · calculated' :
        'Calculated colours · ' + (editable ? 'tap an area' : 'saved check');
    }
    // An entry from before left and right (an old pair id such as "knees") reads as both sides (B5).
    const scored = id => areasFor(map, id).find(x => s[x] != null);
    const entry = selected ? preview.find(matches) : preview.findLast(p => scored(p.area));
    reported.hidden = calculation.hidden = !entry;
    reported.textContent = entry ? (own === shown ? (shown.includes(entry) || !editable ? 'Reported' : 'Latest') : 'Preview') + ' · ' +
      entryLabel(entry.area) + ' ' + kindWord(entry.kind) + ' ' + entry.level + '/10' : '';
    calculation.textContent = entry ? 'Map · ' + entryLabel(entry.area) + ' · ' + levelOf(s[scored(entry.area)], map.levels).label +
      '. Each colour covers a range. The highest rating for this area sets the minimum score. Linked answers can raise it.' : '';
    const items = [];
    let watch = 0, problem = 0;
    dots.replaceChildren();
    for (const a of map.areas) {
      const v = s[a.id], lv = levelOf(v, map.levels);
      const colour = lv?.colour ?? EMPTY;
      const r = regions[a.id];
      const hurts = preview.filter(p => areasFor(map, p.area).includes(a.id));
      if (r) {
        for (const shape of r.shapes) shape.setAttribute('fill', colour);
        r.g.setAttribute('data-level', lv?.label ?? 'none');
        r.g.setAttribute('aria-label', regionName(a.label, lv?.label, hurts));
        r.g.setAttribute('aria-disabled', String(!editable));
        r.g.setAttribute('aria-pressed', String(selected && area.value === a.id));
        r.t.textContent = a.label + ': ' + (lv ? lv.label : 'no answer yet');
      }
      if (lv?.label === map.levels[1]?.label) watch++;
      if (lv?.label === map.levels.at(-1)?.label) problem++;
      items.push(h('li', { 'data-level': lv?.label ?? 'none' }, h('span', { class: 'swatch', 'data-colour': colour }),
        a.label + ': ' + (lv ? lv.label : 'no answer yet') +
        (hurts.length ? ' (' + hurts.map(p => PAIN_KINDS.find(k => k[0] === p.kind)[1].toLowerCase() + ' ' + p.level + ' of 10').join(', ') + ')' : '')));
      if (lv) dots.append(h('span', { class: 'swatch', 'data-colour': colour }));
    }
    list.replaceChildren(...items);
    for (const el of root.querySelectorAll('[data-colour]')) el.style.background = el.getAttribute('data-colour');
    const answered = Object.keys(s).length;
    // Before any answer the summary states the fact; the line below it says what to do (R12-01: the two said the same).
    summary.textContent = answered ? (problem + ' to look at, ' + watch + ' to watch') : 'No answers yet';
    source.textContent = last.source;
    painList.replaceChildren(...shown.map(p => h('li', {}, entryLabel(p.area) + ': ' +
      PAIN_KINDS.find(k => k[0] === p.kind)[1] + ' ' + p.level + ' of 10 ',
      h('button', { type: 'button', class: 'quiet', onclick: () => remove(p) }, 'Remove ' + entryLabel(p.area)))));
  }
  painForm.addEventListener('toggle', () => { if (!painForm.open) syncLevel(); draw(); });

  return {
    root,
    // answers: the answers to draw; text: where they come from; mine: the person's current draft, which can take pains;
    // painsNow: the draft's entries, or a saved check's entries (shown, not editable).
    update(answers, text, mine = true, painsNow, latest) {
      last = { answers: answers || {}, source: text || '' };
      base = mine && Array.isArray(latest) ? latest.filter(p => p && Number.isInteger(p.level)).map(p => ({ area: p.area, kind: p.kind, level: p.level })) : [];
      const changed = mine !== editable || (mine && painsNow && painsNow !== pains);
      editable = mine;
      if (mine && painsNow) pains = painsNow;
      if (changed) syncLevel();
      if (!mine) fixed = painsNow || [];
      painForm.hidden = !mine;
      draw();
    },
    get pains() { return pains; },
    reset() {
      pains = [];
      fixed = [];
      view = 'Front';
      area.value = available[0];
      kind.value = PAIN_KINDS[0][0];
      rove(area.value, false);
      syncLevel();
      painForm.open = false;
      draw();
    },
  };
}
