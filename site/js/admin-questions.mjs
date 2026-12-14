// /admin/questions/: every question documented in full, read from the files the check itself uses
// (data/questions.json and data/body-map.json), so the page always matches the live questions. Static: no Google,
// no storage, nothing sent anywhere. Text goes in with textContent only.
import { quickSet } from '../api/latest/body-score.mjs';

const TYPES = { number: 'A number', scale: 'A rating on a scale', boolean: 'Yes or no', choice: 'One choice from a list' };
const BETTER = { high: 'a higher answer is better', low: 'a lower answer is better' };

function answerText(q) {
  if (q.type === 'boolean') return 'Yes or no';
  if (q.type === 'choice') return (q.options ?? []).map(o => o.label ?? String(o.value)).join(' · ');
  const range = `${q.min} to ${q.max}` + (q.unit && !/\bto\b/.test(q.unit) ? ` ${q.unit}` : '');
  const step = q.step && q.step !== 1 ? `, in steps of ${q.step}` : q.step === 1 ? ', whole numbers' : '';
  const labels = q.labels ? ` (${q.min} = ${q.labels.min}, ${q.max} = ${q.labels.max})` : '';
  return range + step + labels;
}

function typicalText(q) {
  if (!q.typical) return 'None set';
  const unit = q.unit && !/\bto\b/.test(q.unit) ? ` ${q.unit}` : '';
  return `${q.typical.min} to ${q.typical.max}${unit}`;
}

// renderQuestions(doc, questions, map) fills the page's slots; returns { sections, quick } for tests.
export function renderQuestions(doc, questions, map) {
  const h = (tag, attrs = {}, ...children) => {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    for (const c of children.flat()) if (c != null && c !== false) el.append(c);
    return el;
  };
  const area = Object.fromEntries(map.areas.map(a => [a.id, a.label]));
  const quick = quickSet(questions, map, 8);
  const inQuick = new Set(quick.map(q => q.id));
  const sections = [...new Set(questions.map(q => q.section))];
  const reached = new Set(quick.flatMap(q => (map.questions[q.id] ?? []).map(l => l.area)));

  doc.getElementById('q-summary').replaceChildren(h('p', {},
    `${questions.length} questions in ${sections.length} sections (${sections.join(', ')}). ` +
    `The Quick check asks ${quick.length} of them and reaches ${reached.size} of the ${map.areas.length} body areas. ` +
    `${questions.filter(q => q.confidential).length} questions are marked confidential: their answers are always encrypted in the person's spreadsheet.`));

  doc.getElementById('q-quick').replaceChildren(...quick.map(q => h('li', {},
    h('a', { href: `#q-${q.id}` }, q.text), ` (${q.section})`)));

  doc.getElementById('q-sections').replaceChildren(...sections.map((name, si) => h('section', { 'aria-labelledby': `h-s${si}` },
    h('h2', { id: `h-s${si}` }, name),
    ...questions.filter(q => q.section === name).map(q => {
      const links = (map.questions[q.id] ?? []).slice().sort((a, b) => b.weight - a.weight);
      return h('article', { class: 'question', id: `q-${q.id}`, 'aria-labelledby': `h-q-${q.id}` },
        h('h3', { id: `h-q-${q.id}` }, q.text),
        h('dl', {},
          h('dt', {}, 'Identifier'), h('dd', {}, h('code', {}, q.id)),
          h('dt', {}, 'Answer'), h('dd', {}, `${TYPES[q.type] ?? q.type}: ${answerText(q)}`),
          q.type !== 'boolean' && q.type !== 'choice' ? [h('dt', {}, 'Typical range'), h('dd', {}, typicalText(q))] : null,
          h('dt', {}, 'Quick check'), h('dd', {}, inQuick.has(q.id) ? 'Yes, asked in the Quick check' : 'No, in the full check, or added when an area it feeds is marked'),
          h('dt', {}, 'Stored'), h('dd', {}, q.confidential ? 'Always encrypted (confidential)' : 'Encrypted with the rest of the check'),
          h('dt', {}, 'Body areas'), h('dd', {}, links.length ? h('ul', {}, ...links.map(l =>
            h('li', {}, `${area[l.area] ?? l.area}: weight ${l.weight}, ${BETTER[l.better] ?? BETTER.high}`))) : 'None')));
    }))));

  doc.getElementById('q-levels').replaceChildren(...map.levels.map((lv, i) => h('li', {},
    h('span', { class: 'swatch', 'data-colour': lv.colour, 'aria-hidden': 'true' }),
    `${lv.label}: score ${i ? 'above ' + map.levels[i - 1].max + ' and ' : ''}up to ${lv.max}`)));
  for (const el of doc.querySelectorAll('#q-levels [data-colour]')) el.style.background = el.getAttribute('data-colour');
  return { sections, quick };
}

if (typeof document !== 'undefined' && document.getElementById('q-sections')) {
  const status = document.getElementById('q-status');
  Promise.all([
    fetch(new URL('../api/latest/data/questions.json', import.meta.url)).then(r => r.json()),
    fetch(new URL('../api/latest/data/body-map.json', import.meta.url)).then(r => r.json()),
  ]).then(([q, map]) => {
    renderQuestions(document, q.questions, map);
    status.textContent = '';
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }).catch(() => { status.textContent = 'The questions could not be loaded. Reload the page.'; });
}
