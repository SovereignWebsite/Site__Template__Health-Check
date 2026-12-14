// The host supplies its trusted question catalogue and selected visits in time order.
import { validateAnswers } from '../api/latest/questionnaire.mjs';

function metadata({ id, section, text, type, unit, min, max, step, options }) {
  const base = { id, section, text, type, unit };
  switch (type) {
    case 'number':
    case 'scale': return { ...base, min, max, step };
    case 'boolean': return base;
    case 'choice': return { ...base, options: options.map(({ value, label }) => ({ value, label })) };
    default: throw Error('Unsupported question type.');
  }
}

function cell(q, answers, selected) {
  if (!selected.has(q.id)) return { state: 'withheld' };
  const value = Object.hasOwn(answers, q.id) ? answers[q.id] : undefined;
  if (value == null || value === '') return { state: 'missing' };
  // The v1 steps are exact in binary. Disallow near-misses accepted by form tolerance.
  if (!validateAnswers([q], { [q.id]: value }).ok ||
      (typeof value === 'number' && !Number.isInteger((value - q.min) / q.step))) {
    throw Error('Invalid selected answer.');
  }
  return { state: 'value', value };
}

function freezeTree(node) {
  if (typeof node === 'object' && node !== null) {
    Object.values(node).forEach(freezeTree);
    Object.freeze(node);
  }
  return node;
}

export function project(questions, selections) {
  if (!Array.isArray(selections) || !selections.length) throw Error('Select a visit.');
  const known = new Set(questions.map(q => q.id));
  if (known.size !== questions.length) throw Error('Duplicate question.');
  const union = new Set();
  const visits = Array.from(selections, entry => {
    const { answers, ids } = entry ?? {};
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw Error('Invalid visit.');
    if (!Array.isArray(ids) || !ids.length) throw Error('Select answers for each visit.');
    const selected = new Set(ids);
    if (selected.size !== ids.length) throw Error('Duplicate selection.');
    for (const id of selected) {
      if (!known.has(id)) throw Error('Unknown question.');
      union.add(id);
    }
    return { answers, selected };
  });
  const fields = questions.filter(q => union.has(q.id)).map(metadata);
  return freezeTree({
    version: '1.0.0',
    questions: fields,
    visits: visits.map(({ answers, selected }, i) => ({
      label: 'Visit ' + (i + 1),
      answers: Object.fromEntries(fields.map(q => [q.id, cell(q, answers, selected)])),
    })),
  });
}
