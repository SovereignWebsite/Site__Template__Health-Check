// Host only. No selection is shared with the report flow or remembered on re-entry.
import { sections } from './questionnaire.mjs';
import { formatValue } from './results.mjs';

export function selection(doc, questions, visits, onView, onCancel) {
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
    'Choose visits and the questions to show for each one. You can check the values before opening the 3D view.'));
  const visitInputs = new Map(), questionInputs = new Map();
  function options(title, items, inputs) {
    const group = el('fieldset', '', el('legend', '', title));
    for (const item of items) {
      const check = el('input');
      check.type = 'checkbox';
      check.autocomplete = 'off';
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
  const next = button('Preview selection', preview);
  function update() {
    const n = chosenVisits().length, m = chosenQuestions().length;
    count.textContent = n + (n === 1 ? ' visit' : ' visits') + ' · ' + m + (m === 1 ? ' question' : ' questions');
    next.disabled = !n || !m;
  }
  picker.append(options('1. Choose visits', visits, visitInputs),
    el('h3', '', '2. Choose questions'),
    el('div', 'dm-topics', ...sections(questions).map(g => options(g.name, g.questions, questionInputs))),
    count, el('div', 'actions', next, button('Cancel', onCancel, 'secondary')));
  picker.addEventListener('change', update);
  update();
  root.append(picker);

  root.edit = () => {
    root.replaceChildren(picker);
    visitInputs.get(chosenVisits()[0])?.focus();
  };

  function preview() {
    const rows = chosenVisits(), fields = chosenQuestions();
    if (!rows.length || !fields.length) return;
    // Preview and confirm the same copy, even if the source visit changes.
    const ids = fields.map(q => q.id);
    const selections = rows.map(({ answers }) => ({
      answers: Object.fromEntries(ids.filter(id => Object.hasOwn(answers, id)).map(id => [id, answers[id]])),
      ids: [...ids],
    }));
    const heading = el('h3', '', 'Check your selection');
    heading.tabIndex = -1;
    root.replaceChildren(heading, el('p', 'lede',
      'Only these answers go to the viewer in this tab. It labels visits by number and receives no names or dates.'));
    selections.forEach(({ answers }, i) => {
      root.append(el('h4', '', 'Visit ' + (i + 1) + ' · ' + rows[i].label));
      for (const q of fields) {
        const value = answers[q.id];
        const display = q.type === 'scale' && typeof value === 'number'
          ? value + ' out of ' + q.max : formatValue(q, value);
        root.append(el('div', 'answer', el('span', '', q.text), el('strong', '', display)));
      }
    });
    root.append(el('div', 'actions', button('View in 3D', () => onView(selections)),
      button('Change selection', root.edit, 'secondary'), button('Cancel', onCancel, 'quiet')));
    heading.focus();
  }
  return root;
}
