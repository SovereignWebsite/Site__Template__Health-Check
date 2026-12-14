// The template's links are for finding questions. A link does not attribute a symptom to an answer.
import { formatValue } from './results.mjs';

const present = v => v != null && v !== '';

export function linkedAnswers(questions, map, area, draft, previous) {
  return questions.filter(q => map.questions[q.id]?.some(link => link.area === area && link.weight > 0))
    .map(q => {
      const inDraft = present(draft[q.id]), saved = present(previous[q.id]);
      return { q, known: inDraft || saved,
        note: inDraft ? 'Draft · ' + formatValue(q, draft[q.id]) :
          saved ? 'Last saved · ' + formatValue(q, previous[q.id]) : 'No answer yet' };
    }).sort((a, b) => Number(a.known) - Number(b.known));
}

// The same disclosure on the dashboard and beside the form. Only the parent visit knows how to open a question.
// Repainting ratings must not close the disclosure, replace a focused link or copy past values into a draft.
export function areaQuestions(h, { questions, map, previous, onQuestion }) {
  if (!onQuestion) return null;
  const summary = h('summary', {}), list = h('div', { class: 'area-answers' });
  const root = h('details', { class: 'area-questions' }, summary,
    h('p', { class: 'hint' }, 'These answers contribute to the map colour. They cannot explain the cause of pain.'), list);
  let lastArea, lastText;
  function show(area, answers) {
    const links = area ? linkedAnswers(questions, map, area, answers || {}, previous?.() || {}) : [];
    root.hidden = !links.length;
    const text = links.map(l => l.note).join('|');
    if (lastArea === area && lastText === text) return;
    if (area !== lastArea) root.open = false;
    lastArea = area;
    lastText = text;
    const missing = links.filter(l => !l.known).length;
    summary.textContent = links.length + (links.length === 1 ? ' linked question' : ' linked questions') +
      (missing ? ' · ' + missing + ' unanswered' : ' · all answered');
    list.replaceChildren(...links.map(({ q, known, note }) =>
      h('button', { type: 'button', onclick: () => onQuestion(q.id) },
        h('strong', {}, known ? 'Update' : 'Add'), h('span', {}, q.text), h('small', {}, note))));
  }
  return { root, show };
}
