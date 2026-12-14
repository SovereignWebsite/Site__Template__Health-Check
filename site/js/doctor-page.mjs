// The doctor view (/doctor/): the patient's shared answers as a Digital Me body map, with the history of the checks
// they chose to share. The data comes only from this page's URL fragment (#d=..., doctor-link.mjs), which a browser
// never sends to a server. Nothing is stored and nothing is sent. An illustration of the answers, not a diagnosis.
import { bodyPanel } from './body-figure.mjs';
import { scores, levelOf } from '../api/latest/body-score.mjs';
import { decodePayload, fromHash } from '../api/latest/doctor-link.mjs';
import { formatValue } from '../api/latest/results.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text, attrs = {}) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};
const dateText = t => new Date(t + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Per-area change between two checks: "Right knee: from watch to problem" (R10-03: "from" so "no answer to watch" is not read as one phrase), only for areas whose level differs.
export function areaChanges(prev, cur, questions, map) {
  const levels = c => scores(c.a, questions, map, c.p.map(([area, level, kind]) => ({ area, level, kind })));
  const before = levels(prev), after = levels(cur), out = [];
  for (const a of map.areas) {
    const x = levelOf(before[a.id], map.levels)?.label, y = levelOf(after[a.id], map.levels)?.label;
    if (x !== y) out.push(a.label + ': from ' + (x ?? 'no answer').toLowerCase() + ' to ' + (y ?? 'no answer').toLowerCase());
  }
  return out;
}

// R9-05: each shared answer that changed between two checks, in words: "On a usual night, how many hours do you
// sleep? from 5 hours to 6 hours". Only questions shared in both checks; the questionnaire's order.
export function answerChanges(prev, cur, questions) {
  return questions.filter(q => q.id in prev.a && q.id in cur.a && prev.a[q.id] !== cur.a[q.id])
    .map(q => q.text + ' from ' + formatValue(q, prev.a[q.id]) + ' to ' + formatValue(q, cur.a[q.id]));
}

// R9-03: one label per check. The link carries dates only (doctor-link.mjs), so checks that share a day are told
// apart by their order that day: "13 Dec 2026 (1)", "13 Dec 2026 (2)". A date that appears once stays as it is.
export function checkLabels(checks) {
  const total = {}, seen = {};
  for (const c of checks) total[c.t] = (total[c.t] ?? 0) + 1;
  return checks.map(c => dateText(c.t) + (total[c.t] > 1 ? ' (' + (seen[c.t] = (seen[c.t] ?? 0) + 1) + ')' : ''));
}
export const DOCTOR_HINT = 'An illustration of the patient’s answers, not a diagnosis. Every answer changes at least one area.';

async function main() {
  const status = $('doctor-status');
  const raw = fromHash(location.hash);
  if (!raw) { status.textContent = 'This link has no shared answers. Open the link from the patient’s report.'; return; }
  const [questions, map] = await Promise.all([
    fetch(new URL('../api/latest/data/questions.json', import.meta.url)).then(r => r.json()),
    fetch(new URL('../api/latest/data/body-map.json', import.meta.url)).then(r => r.json()),
  ]);
  let data;
  try { data = decodePayload(raw, questions.questions, map); }
  catch (err) { status.textContent = err.message + ' Nothing is shown.'; return; }
  const qs = questions.questions;
  const checks = data.c;
  const panel = bodyPanel(document, { questions: qs, map, hint: DOCTOR_HINT });
  panel.root.open = true;
  $('figure').append(panel.root);
  const several = checks.length > 1;
  $('history-box').hidden = !several;
  $('change-box').hidden = !several;
  const labels = checkLabels(checks);
  const buttons = checks.map((c, i) => {
    const b = el('button', labels[i], { type: 'button', 'aria-pressed': 'false' });
    b.addEventListener('click', () => select(i));
    return b;
  });
  $('timeline').append(...buttons);

  function select(i) {
    const c = checks[i];
    buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    panel.update(c.a, 'Check of ' + labels[i] + (several ? ', ' + (i + 1) + ' of ' + checks.length : '') + '.', false,
      c.p.map(([area, level, kind]) => ({ area, level, kind })));
    const changes = $('changes');
    if (i === 0) changes.replaceChildren(el('li', several ? 'This is the first shared check.' : ''));
    else {
      const list = areaChanges(checks[i - 1], c, qs, map);
      const answered = answerChanges(checks[i - 1], c, qs);
      changes.replaceChildren(...(list.length ? list.map(t => el('li', t)) : [el('li', 'No area changed level since ' + labels[i - 1] + '.')]),
        ...answered.map(t => el('li', t)),
        ...(answered.length ? [] : [el('li', 'No shared answer changed since ' + labels[i - 1] + '.')]));
    }
    const answers = $('answers');
    answers.replaceChildren(...qs.filter(q => q.id in c.a).flatMap(q => [el('dt', q.text), el('dd', formatValue(q, c.a[q.id]))]));
    if (!answers.children.length) answers.append(el('dt', 'No answers shared for this check.'), el('dd', ''));
  }
  select(checks.length - 1);
  $('doctor').hidden = false;
  status.textContent = 'Showing ' + checks.length + (several ? ' shared checks, latest selected.' : ' shared check.');
}

if (typeof document !== 'undefined') {
  main().catch(() => { $('doctor-status').textContent = 'The doctor view could not open.'; });
  addEventListener('hashchange', () => location.reload());
}
