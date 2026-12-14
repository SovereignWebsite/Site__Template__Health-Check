// A plain summary of one response and of the history, and export as JSON or CSV (made in the page, no network).
// For reflection, not advice: the summary counts and averages, and lists answers outside the ranges this form
// itself calls typical. Those ranges are the template's own, not clinical thresholds; there is no diagnosis here.

export const REFLECTION = 'For reflection, not advice. The typical ranges are this form\'s own, not clinical thresholds.';

const isNum = (q) => q.type === 'number' || q.type === 'scale';
const answered = (v) => v !== undefined && v !== null && v !== '';

export function formatValue(q, v) {
  if (!answered(v)) return 'no answer';
  if (q.type === 'boolean') return v ? 'Yes' : 'No';
  if (q.type === 'choice') return q.options.find((o) => o.value === v)?.label ?? String(v);
  // On screen a rating reads "3 out of 5", not "3 1 to 5" (round 1, R1-02). The shared report keeps its own
  // wording (reportValue in visit-model.mjs) until Dinis decides what that file says.
  if (q.type === 'scale') return `${v} out of ${q.max}`;
  // A text answer (v0.8), in full and as given: the caller shows it as text (textContent), never as HTML.
  if (q.type === 'text') return String(v);
  return q.unit ? `${v} ${q.unit}` : String(v);
}

export function outsideTypical(questions, answers) {
  const out = [];
  for (const q of questions) {
    const v = answers[q.id];
    if (!q.typical || !isNum(q) || typeof v !== 'number') continue;
    if (v < q.typical.min || v > q.typical.max) out.push({ id: q.id, text: q.text, value: v, unit: q.unit, typical: { ...q.typical } });
  }
  return out;
}

export function summarise(questions, resp) {
  const a = resp.answers || {};
  const bySection = [];
  for (const q of questions) {
    let s = bySection.find((x) => x.section === q.section);
    if (!s) bySection.push(s = { section: q.section, answered: 0, total: 0 });
    s.total++; if (answered(a[q.id])) s.answered++;
  }
  return {
    total: questions.length,
    answered: questions.filter((q) => answered(a[q.id])).length,
    confidential: questions.filter((q) => q.confidential).length,
    bySection,
    outside: outsideTypical(questions, a),
  };
}

export function summariseHistory(questions, responses) {
  const dates = responses.map((r) => r.savedAt).filter(Boolean).sort();
  const averages = [];
  for (const q of questions.filter(isNum)) {
    const vals = responses.map((r) => r.answers?.[q.id]).filter((v) => typeof v === 'number');
    if (vals.length) averages.push({ id: q.id, text: q.text, unit: q.unit, n: vals.length, mean: Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10 });
  }
  return { count: responses.length, first: dates[0] || null, last: dates[dates.length - 1] || null, averages };
}

// CSV with the sheet's columns, answers in clear (this is the person's own copy, made on their own device).
// A text cell that starts with = + - or @ gets a leading apostrophe, so a spreadsheet does not run it as a formula.
const csvCell = (v) => {
  if (v === undefined || v === null) return '';
  let s = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCSV(questions, responses) {
  const header = ['response_id', 'saved_at', 'label', ...questions.map((q) => q.id)];
  const lines = [header.map(csvCell).join(',')];
  for (const r of responses) lines.push([r.id, r.savedAt, r.label, ...questions.map((q) => r.answers?.[q.id])].map(csvCell).join(','));
  return lines.join('\r\n') + '\r\n';
}
export function toJSON(questions, responses) {
  return JSON.stringify({
    kind: 'health-check-export', version: 1, exported: new Date().toISOString(), note: REFLECTION,
    questions: questions.map((q) => ({ id: q.id, text: q.text, unit: q.unit, confidential: q.confidential })),
    responses: responses.map((r) => ({ id: r.id, savedAt: r.savedAt, label: r.label, answers: r.answers })),
  }, null, 2) + '\n';
}

// Save text as a file on this device: a Blob and a temporary object URL, no network.
export function download(doc, filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = doc.createElement('a');
  a.href = url; a.download = filename; a.hidden = true;
  doc.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const el = (doc, tag, text, attrs = {}) => {
  const e = doc.createElement(tag);
  if (text !== undefined) e.textContent = text;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

export function renderSummary(box, questions, resp) {
  const doc = box.ownerDocument;
  const s = summarise(questions, resp);
  box.replaceChildren();
  box.append(el(doc, 'p', REFLECTION, { class: 'reflect' }));
  const ul = el(doc, 'ul');
  ul.append(el(doc, 'li', `Answered ${s.answered} of ${s.total} questions.`));
  ul.append(el(doc, 'li', `${s.confidential} confidential answers were encrypted with your key before saving.`));
  for (const x of s.bySection) ul.append(el(doc, 'li', `${x.section}: ${x.answered} of ${x.total} answered.`));
  box.append(ul);
  box.append(el(doc, 'h3', 'Answers outside this form\'s typical ranges'));
  if (!s.outside.length) box.append(el(doc, 'p', 'None: every answer is inside the ranges this form calls typical.'));
  else {
    const list = el(doc, 'ul');
    for (const o of s.outside) list.append(el(doc, 'li', `${o.text} You answered ${o.value}${o.unit ? ` ${o.unit}` : ''}; this form's typical range is ${o.typical.min} to ${o.typical.max}.`));
    box.append(list);
  }
  return s;
}

export function renderHistory(box, questions, responses) {
  const doc = box.ownerDocument;
  const h = summariseHistory(questions, responses);
  box.replaceChildren();
  if (!h.count) { box.append(el(doc, 'p', 'No saved responses yet.')); return h; }
  // R6-04: dates as the rest of the site writes them ("13 Dec 2026", "13 Dec 2026, 06:14"), not "2026-12-13 06:14".
  // Display only: savedAt as stored, the summary and the exports are unchanged.
  const span = checkDay(h.first) === checkDay(h.last)
    ? `on ${checkDay(h.first)}` : `from ${checkDay(h.first)} to ${checkDay(h.last)}`;
  box.append(el(doc, 'p', `${h.count} saved response${h.count === 1 ? '' : 's'}, ${span}.`));
  const wrap = el(doc, 'div', undefined, { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Saved responses' });
  const table = el(doc, 'table');
  table.append(el(doc, 'caption', 'Saved responses'));
  const head = el(doc, 'tr');
  for (const t of ['Saved', 'Label', 'Answered', 'Outside typical range']) head.append(el(doc, 'th', t, { scope: 'col' }));
  table.append(el(doc, 'thead')); table.tHead.append(head);
  const body = el(doc, 'tbody');
  for (const r of responses) {
    const s = summarise(questions, r);
    const tr = el(doc, 'tr');
    for (const t of [checkDate(r.savedAt), r.label || '', `${s.answered} of ${s.total}`, String(s.outside.length)]) tr.append(el(doc, 'td', t));
    body.append(tr);
  }
  table.append(body); wrap.append(table); box.append(wrap);
  box.append(el(doc, 'h3', 'Averages'));
  const ul = el(doc, 'ul');
  for (const a of h.averages) ul.append(el(doc, 'li', `${a.text} Average ${a.mean}${a.unit ? ` ${a.unit}` : ''} (${a.n} answer${a.n === 1 ? '' : 's'}).`));
  box.append(ul);
  return h;
}

// When a check was saved, for every list and heading on screen: "12 Dec 2026 at 09:30". The numeric "12/12/2026,
// 00:00:00" was read month first by some readers and its seconds were noise (R3-02). Display only: savedAt as
// stored is unchanged.
// The day alone, in the same words: "13 Dec 2026".
export const checkDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const checkDate = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
