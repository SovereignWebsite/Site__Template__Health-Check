// The questionnaire: build the form from questions.json, check the answers, read them back.
// validateAnswers is pure (no DOM) so it can be tested in Node; the rest needs a document.

export async function loadQuestions(url = new URL('../data/questions.json', import.meta.url)) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load the questions (${r.status})`);
  const data = await r.json();
  return data.questions;
}

export function sections(questions) {
  const order = [];
  const by = new Map();
  for (const q of questions) {
    if (!by.has(q.section)) { by.set(q.section, []); order.push(q.section); }
    by.get(q.section).push(q);
  }
  return order.map((name) => ({ name, questions: by.get(name) }));
}

// The hint under a number question, in words a reader without maths jargon can follow (R3-02). "steps of 500"
// read as walking steps on "0 to 40000 steps a day", and "steps of 0.5" as a rule, not an example.
const num = (n) => n.toLocaleString('en-GB');
export function stepHint(q) {
  if (q.step === 1) return 'whole numbers';
  if (q.step === 0.5) return 'whole or half numbers, for example ' + num(Math.floor((q.min + q.max) / 2) + 0.5);
  return 'a multiple of ' + num(q.step) + ', for example ' + num(q.min + Math.round((q.max - q.min) / 4 / q.step) * q.step);
}
export const rangeHint = (q) => num(q.min) + ' to ' + num(q.max) + ' ' + q.unit + ' · ' + stepHint(q);
const stepError = (q) => q.step === 1 ? 'Please use a whole number.' : q.step === 0.5 ? 'Please use a whole or half number.' : `Please use a multiple of ${num(q.step)}.`;

const onStep = (q, v) => {
  const k = (v - q.min) / q.step;
  return Math.abs(k - Math.round(k)) < 1e-9;
};

// Returns { ok, errors: [{ id, message }] }. Every question needs an answer.
export function validateAnswers(questions, answers) {
  const errors = [];
  for (const q of questions) {
    const v = answers?.[q.id];
    const fail = (message) => errors.push({ id: q.id, message });
    if (v === undefined || v === null || v === '') { fail('Please answer this question.'); continue; }
    if (q.type === 'number' || q.type === 'scale') {
      if (typeof v !== 'number' || !Number.isFinite(v)) fail('Please enter a number.');
      else if (v < q.min || v > q.max) fail(`Please enter a value from ${q.min} to ${q.max}.`);
      else if (!onStep(q, v)) fail(stepError(q));
    } else if (q.type === 'boolean') {
      if (typeof v !== 'boolean') fail('Please choose yes or no.');
    } else if (q.type === 'choice') {
      if (!q.options.some((o) => o.value === v)) fail('Please choose one of the options.');
    }
  }
  return { ok: errors.length === 0, errors };
}

const el = (doc, tag, attrs = {}, text) => {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const fieldId = (q) => `q-${q.id}`;
const hintText = (q) => {
  const bits = [];
  if (q.type === 'number') bits.push(`${q.min} to ${q.max}${q.unit ? ` ${q.unit}` : ''}`);
  if (q.type === 'scale' && q.labels) bits.push(`1 is ${q.labels.min.toLowerCase()}, ${q.max} is ${q.labels.max.toLowerCase()}`);
  if (q.confidential) bits.push('confidential: encrypted with your key before it is saved');
  return bits.join('; ');
};

function radios(doc, q, choices) {
  const set = el(doc, 'fieldset', { class: 'q', id: fieldId(q), 'aria-describedby': `${fieldId(q)}-hint ${fieldId(q)}-err` });
  set.append(el(doc, 'legend', {}, q.text));
  const hint = hintText(q);
  set.append(el(doc, 'p', { class: 'hint', id: `${fieldId(q)}-hint` }, hint));
  const row = el(doc, 'div', { class: 'choices' });
  choices.forEach(([value, label], i) => {
    const id = `${fieldId(q)}-${i}`;
    const wrap = el(doc, 'div', { class: 'choice' });
    wrap.append(el(doc, 'input', { type: 'radio', id, name: q.id, value }), el(doc, 'label', { for: id }, label));
    row.append(wrap);
  });
  set.append(row, el(doc, 'p', { class: 'err', id: `${fieldId(q)}-err`, hidden: true }));
  return set;
}

// Build the form inside `form` (a <form> element). Returns the form.
export function renderForm(form, questions) {
  const doc = form.ownerDocument;
  form.replaceChildren();
  for (const s of sections(questions)) {
    const fs = el(doc, 'fieldset', { class: 'section' });
    fs.append(el(doc, 'legend', {}, s.name));
    for (const q of s.questions) {
      if (q.type === 'number') {
        const box = el(doc, 'div', { class: 'q' });
        const id = fieldId(q);
        box.append(
          el(doc, 'label', { for: id }, q.text),
          el(doc, 'p', { class: 'hint', id: `${id}-hint` }, hintText(q)),
          el(doc, 'input', { type: 'number', id, name: q.id, min: q.min, max: q.max, step: q.step, inputmode: q.step < 1 ? 'decimal' : 'numeric', 'aria-describedby': `${id}-hint ${id}-err` }),
          el(doc, 'p', { class: 'err', id: `${id}-err`, hidden: true }),
        );
        fs.append(box);
      } else if (q.type === 'scale') {
        const choices = [];
        for (let v = q.min; v <= q.max; v += q.step) {
          const word = v === q.min ? q.labels?.min : v === q.max ? q.labels?.max : '';
          choices.push([String(v), word ? `${v} (${word})` : String(v)]);
        }
        fs.append(radios(doc, q, choices));
      } else if (q.type === 'boolean') {
        fs.append(radios(doc, q, [['yes', 'Yes'], ['no', 'No']]));
      } else if (q.type === 'choice') {
        fs.append(radios(doc, q, q.options.map((o) => [o.value, o.label])));
      }
    }
    form.append(fs);
  }
  return form;
}

export function collectAnswers(form, questions) {
  const answers = {};
  for (const q of questions) {
    if (q.type === 'number') {
      const v = form.querySelector(`#${fieldId(q)}`).value.trim();
      answers[q.id] = v === '' ? undefined : Number(v);
    } else {
      const picked = form.querySelector(`input[name="${q.id}"]:checked`);
      if (!picked) { answers[q.id] = undefined; continue; }
      answers[q.id] = q.type === 'scale' ? Number(picked.value) : q.type === 'boolean' ? picked.value === 'yes' : picked.value;
    }
  }
  return answers;
}

export function fillForm(form, questions, answers) {
  for (const q of questions) {
    const v = answers[q.id];
    if (q.type === 'number') { form.querySelector(`#${fieldId(q)}`).value = v ?? ''; continue; }
    const want = q.type === 'boolean' ? (v ? 'yes' : 'no') : String(v);
    for (const r of form.querySelectorAll(`input[name="${q.id}"]`)) r.checked = r.value === want;
  }
  showErrors(form, questions, []);
}

// Show (or clear) the errors next to each question; focus the first one.
export function showErrors(form, questions, errors) {
  const byId = new Map(errors.map((e) => [e.id, e.message]));
  for (const q of questions) {
    const err = form.querySelector(`#${fieldId(q)}-err`);
    const msg = byId.get(q.id);
    err.textContent = msg || '';
    err.hidden = !msg;
    const targets = q.type === 'number' ? [form.querySelector(`#${fieldId(q)}`)] : form.querySelectorAll(`input[name="${q.id}"]`);
    for (const t of targets) { if (msg) t.setAttribute('aria-invalid', 'true'); else t.removeAttribute('aria-invalid'); }
  }
  if (errors.length) {
    const first = questions.find((q) => byId.has(q.id));
    (form.querySelector(`#${fieldId(first)}`)?.matches('input') ? form.querySelector(`#${fieldId(first)}`) : form.querySelector(`input[name="${first.id}"]`))?.focus();
  }
}
