// Host only. No selection is shared with the report flow or remembered on re-entry.
import { sections } from '../api/latest/questionnaire.mjs';

// Opening Digital Me shows every visit and every question at once (Dinis, 13 Dec 2026 ~01:30Z: "pic2 should be the
// default [all visits and all questions ticked] and in fact why do we need these screens? since it will be much better
// to go directly to pic4 [the viewer]"). The picker stays behind "Change selection", with the current selection
// ticked, and goes straight back to the viewer. Only the ticked answers are projected for the frame.
export function selection(doc, questions, visits, onView, onClose) {
  const el = (tag, cls, ...children) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    node.append(...children);
    return node;
  };
  const button = (text, fn, cls = 'primary') => {
    const node = el('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', fn);
    return node;
  };
  const root = el('div', 'dm-selection');
  const picker = el('div', '', el('p', 'lede',
    'Choose the visits and the questions to show. Only the ticked answers go to the viewer in this tab, labelled by visit number, with no names or dates.'));
  const visitInputs = new Map(), questionInputs = new Map();
  function options(title, items, inputs) {
    const group = el('fieldset', '', el('legend', '', title));
    for (const item of items) {
      const check = el('input');
      check.type = 'checkbox';
      check.autocomplete = 'off';
      check.checked = true;
      inputs.set(item, check);
      const label = el('span', '', item.text ?? item.label);
      if (item.confidential) label.append(el('small', 'dm-private', 'Confidential'));
      group.append(el('label', 'tick', check, label));
    }
    return group;
  }
  const chosenVisits = () => visits.filter(v => visitInputs.get(v).checked);
  const chosenQuestions = () => questions.filter(q => questionInputs.get(q).checked);
  const count = el('p', 'hint');
  count.setAttribute('role', 'status');
  const show = button('Show in Digital Me', () => { const rows = root.selections(); if (rows) onView(rows); });
  function update() {
    const n = chosenVisits().length, m = chosenQuestions().length;
    count.textContent = n + (n === 1 ? ' visit' : ' visits') + ' · ' + m + (m === 1 ? ' question' : ' questions');
    show.disabled = !n || !m;
  }
  picker.append(options('Visits', visits, visitInputs),
    el('h3', '', 'Questions'),
    el('div', 'dm-topics', ...sections(questions).map(g => options(g.name, g.questions, questionInputs))),
    count, el('div', 'actions', show, button('Close Digital Me', onClose, 'quiet')));
  picker.addEventListener('change', update);
  update();
  root.append(picker);

  // The picker with the current selection ticked.
  root.edit = () => {
    root.replaceChildren(picker);
    (visitInputs.get(chosenVisits()[0]) ?? visitInputs.values().next().value)?.focus();
  };

  // A copy of the ticked answers, one entry per ticked visit, or null when nothing is ticked.
  root.selections = () => {
    const rows = chosenVisits(), fields = chosenQuestions();
    if (!rows.length || !fields.length) return null;
    const ids = fields.map(q => q.id);
    return rows.map(({ answers }) => ({
      answers: Object.fromEntries(ids.filter(id => Object.hasOwn(answers, id)).map(id => [id, answers[id]])),
      ids: [...ids],
    }));
  };
  return root;
}
