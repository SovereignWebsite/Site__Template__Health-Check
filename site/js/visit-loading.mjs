// The loading card while the visit opens a person's data (Dinis, 14 Dec 2026: the "Loading body map entries…" card
// "looks flat"). It keeps the real steps (PR 18: count actual steps, never elapsed time) and gives them the look of the
// Digital Me panel: a dark panel with a still outline of the body figure, then the steps, each marked done, now or
// still to come. Every step is listed from the start, so the card keeps its size as the steps move on.
// No value, account detail or guessed percentage goes in it.
//   loadingCard(doc, { steps: ['Opening saved checks', ...], at: 1, label, hint })
// at: the step running now (0-based). label: what is happening now (the live region reads it); hint: why.

const SVG = 'http://www.w3.org/2000/svg';
// A plain outline of a standing figure, in the proportions of the Digital Me art (viewBox 0 0 120 260).
const FIGURE = 'M60 12a15 15 0 1 1 0 30a15 15 0 1 1 0-30zM45 48h30c10 0 17 7 18 17l7 62c1 5-6 7-8 2l-9-48-2 50 4 98' +
  'c0 7-11 7-12 0l-9-82h-8l-9 82c-1 7-12 7-12 0l4-98-2-50-9 48c-2 5-9 3-8-2l7-62c1-10 8-17 18-17z';

export function loadingFigure(doc) {
  const panel = doc.createElement('div');
  panel.className = 'load-figure';
  panel.setAttribute('aria-hidden', 'true');
  if (!doc.createElementNS) return panel;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 260');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'load-art');
  for (const [tag, attrs] of [['ellipse', { cx: 60, cy: 252, rx: 38, ry: 5, class: 'load-floor' }], ['path', { d: FIGURE, class: 'load-body' }]]) {
    const el = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  panel.append(svg);
  return panel;
}

export function loadingCard(doc, { steps = [], at = 0, label = '', hint = '' } = {}) {
  const el = (tag, cls, text) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const root = el('div', 'visit-progress visit-loading');
  const words = el('div', 'load-words');
  const now = el('strong', 'load-now', label);
  words.append(el('p', 'load-eyebrow', 'Opening Digital Me'), now);
  if (hint) words.append(el('span', 'load-hint', hint));
  if (steps.length) {
    // The live region reads the step now and "Step n of m"; the list is for the eye, and is not read on every change.
    const list = el('ol', 'load-steps');
    list.setAttribute('aria-hidden', 'true');
    steps.forEach((step, i) => {
      const state = i < at ? 'done' : i === at ? 'now' : 'next';
      const item = el('li', '', step);
      item.setAttribute('data-state', state);
            list.append(item);
    });
    const bar = el('progress', 'load-bar');
    bar.setAttribute('max', String(steps.length));
    bar.setAttribute('value', String(Math.min(at, steps.length)));
    bar.setAttribute('aria-label', 'Step ' + Math.min(at + 1, steps.length) + ' of ' + steps.length);
    words.append(el('span', 'sr', 'Step ' + Math.min(at + 1, steps.length) + ' of ' + steps.length + '.'), bar, list);
  }
  root.append(loadingFigure(doc), words);
  return root;
}
