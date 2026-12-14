// The questionnaire: build the form from questions.json, check the answers, read them back.
// validateAnswers is pure (no DOM) so it can be tested in Node; the rest needs a document.

export async function loadQuestions(url = new URL('./data/questions.json', import.meta.url)) {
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

// A free-text answer (type 'text', v0.8): an optional note in the person's own words. Its answer is a string, kept
// exactly as given once tidied (normaliseText: CRLF to LF, then trimmed); empty is no answer. At most q.maxLength
// characters (1 to TEXT_MAX, default TEXT_MAX), counted in code points, so an emoji outside the Basic Multilingual Plane
// is one character, as the person sees it. No control character but newline and tab. It is never HTML: every page
// shows it as text (textContent), and it is always stored encrypted (store.mjs toRow), never in a clear column.
export const TEXT_MAX = 500;
export const textMax = (q) => (Number.isInteger(q?.maxLength) && q.maxLength >= 1 && q.maxLength <= TEXT_MAX ? q.maxLength : TEXT_MAX);
// The length the person sees: code points, not UTF-16 units.
export const textLength = (s) => [...s].length;
// Control characters (Unicode Cc: C0, DEL and C1) other than newline and tab.
const TEXT_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
const LONE_SURROGATE = /\p{Cs}/u;
// Invisible characters that can hide or reorder what a note says (reviews HC74-5 and HC75-3): every format character
// (Unicode Cf: the bidirectional controls, zero width space, non-joiner and joiner, word joiner, the invisible maths
// operators U+2061 to U+2064, the deprecated format characters U+206A to U+206F, the soft hyphen U+00AD, the Mongolian
// vowel separator U+180E, the interlinear annotation characters U+FFF9 to U+FFFB, the musical symbol formatting
// U+1D173 to U+1D17A, the byte order mark, the tag characters U+E0000 to U+E007F and the rest), the line and paragraph
// separators (U+2028, U+2029), the combining grapheme joiner (U+034F) and the Hangul fillers (U+115F, U+1160, U+3164,
// U+FFA0). Two exceptions, both parts of an emoji the person sees:
const TEXT_INVISIBLE = /[\p{Cf}\u2028\u2029\u034f\u115f\u1160\u3164\uffa0\u{1d173}-\u{1d17a}]/u;
// a subdivision flag (such as England's): the waving black flag (U+1F3F4), one or more tag characters (U+E0020 to
// U+E007E) and the cancel tag (U+E007F), and nowhere else;
// Only the three RGI subdivision flags (England, Scotland, Wales): any other run of tag characters is invisible
// ASCII that could hide instructions from an AI reading the note (Semgrep HC96-1, "ASCII smuggling").
const TAG_FLAG = /\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}/gu;
// and the zero width joiner (U+200D) only joining two emoji (Extended_Pictographic), with an emoji variation selector
// (U+FE0F) or a skin tone modifier (U+1F3FB to U+1F3FF) allowed before it, as in a family or a profession emoji.
const JOINED = /(?<=\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d(?=\p{Extended_Pictographic})/gu;
// What is left to check once the two exceptions are taken out (the flag keeps its U+1F3F4, so a joiner after it still
// joins an emoji).
const visibleOnly = (t) => !TEXT_INVISIBLE.test(t.replace(TAG_FLAG, '\u{1f3f4}').replace(JOINED, ''));
// CRLF to LF, then Unicode NFC (so a letter and its accent count as the one character they show), then trimmed. Anything
// but a string comes back as it is (and is refused by validateAnswers). Counting and checking are done on this form,
// and it is what is saved.
export const normaliseText = (v) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').normalize('NFC').trim() : v);
// Why a text answer is refused, or null when it is fine (an empty one is no answer, and fine).
export function textAnswerError(q, v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return 'Please write your answer as text.';
  const t = normaliseText(v);
  if (TEXT_CONTROL.test(t)) return 'Please use only letters, numbers, punctuation, new lines and tabs.';
  // Half of a character pair (a lone surrogate) cannot be saved as UTF-8 and read back the same.
  if (LONE_SURROGATE.test(t)) return 'Please check your answer: part of a character is missing.';
  if (!visibleOnly(t)) return 'Please remove invisible formatting characters (such as text direction marks or zero width spaces).';
  const max = textMax(q);
  if (textLength(t) > max) return `Please keep it to ${max} characters or fewer.`;
  return null;
}
// The answers with every text answer tidied (normaliseText; empty becomes null), for saving and comparing. Other
// answers, and a text answer that is not a string, are left as they are (validateAnswers refuses the latter).
export function tidyAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return answers;
  const out = { ...answers };
  for (const q of questions) {
    if (q.type !== 'text' || typeof out[q.id] !== 'string') continue;
    const t = normaliseText(out[q.id]);
    out[q.id] = t === '' ? null : t;
  }
  return out;
}

// Returns { ok, errors: [{ id, message }] }. Every question needs an answer, but a text question, which is optional:
// empty (undefined, null, or a string that is blank once tidied) is no answer.
export function validateAnswers(questions, answers) {
  const errors = [];
  for (const q of questions) {
    const v = answers?.[q.id];
    const fail = (message) => errors.push({ id: q.id, message });
    if (q.type === 'text') { const why = textAnswerError(q, v); if (why) fail(why); continue; }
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
  if (q.type === 'text') bits.push(q.hint || `optional, up to ${textMax(q)} characters`);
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

// "120 of 500": the characters used of those allowed, as validateAnswers counts them.
export const textCount = (q, value) => `${textLength(normaliseText(String(value ?? '')))} of ${textMax(q)}`;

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
      } else if (q.type === 'text') {
        // A labelled text area, with its character count beside it (counted as validateAnswers counts: code points, after
        // NFC). No maxlength attribute: a browser counts it in UTF-16 units, so it would cut a note of emoji short
        // (review HC74-7); a note too long is refused with its reason instead.
        const box = el(doc, 'div', { class: 'q' });
        const id = fieldId(q);
        const area = el(doc, 'textarea', { id, name: q.id, rows: 4, placeholder: q.placeholder, 'aria-describedby': `${id}-hint ${id}-count ${id}-err` });
        const count = el(doc, 'p', { class: 'hint count', id: `${id}-count`, 'aria-live': 'polite' }, textCount(q, ''));
        area.addEventListener?.('input', () => { count.textContent = textCount(q, area.value); });
        box.append(el(doc, 'label', { for: id }, q.text), el(doc, 'p', { class: 'hint', id: `${id}-hint` }, hintText(q)), area, count,
          el(doc, 'p', { class: 'err', id: `${id}-err`, hidden: true }));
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
    } else if (q.type === 'text') {
      const v = normaliseText(form.querySelector(`#${fieldId(q)}`).value);
      answers[q.id] = v === '' ? undefined : v;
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
    if (q.type === 'number' || q.type === 'text') {
      const field = form.querySelector(`#${fieldId(q)}`);
      field.value = v ?? '';
      if (q.type === 'text') { const count = form.querySelector(`#${fieldId(q)}-count`); if (count) count.textContent = textCount(q, field.value); }
      continue;
    }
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
    const targets = q.type === 'number' || q.type === 'text' ? [form.querySelector(`#${fieldId(q)}`)] : form.querySelectorAll(`input[name="${q.id}"]`);
    for (const t of targets) { if (msg) t.setAttribute('aria-invalid', 'true'); else t.removeAttribute('aria-invalid'); }
  }
  if (errors.length) {
    const first = questions.find((q) => byId.has(q.id));
    (form.querySelector(`#${fieldId(first)}`)?.matches('input, textarea') ? form.querySelector(`#${fieldId(first)}`) : form.querySelector(`input[name="${first.id}"]`))?.focus();
  }
}
