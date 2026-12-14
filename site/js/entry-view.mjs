// What the person sees of the change log (plan item B14): a small live save status beside a control, and "Every
// change", the audit trail of every answer and rating, newest first. The log itself is the API's entry-log.mjs.
import { formatValue, fromCheck, measureById, formatMeasure, observedAt } from './api.mjs';

const KIND = { pain: 'Pain', stiff: 'Stiffness', weak: 'Weakness' };
const SOURCE = { 'digital-me': 'Digital Me', check: 'Saved check', edit: 'Changed answer', import: 'Import', undo: 'Undo' };
const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const longDay = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// A measurement's value and date (plan item B7): "82.4 kg (imported, 3 Jan 2026)".
export const measureValue = e => {
  const m = measureById(e.target);
  return (m ? formatMeasure(m, e.value ?? null) : String(e.value)) + ' (' + (e.source === 'import' ? 'imported, ' : '') + longDay(observedAt(e)) + ')';
};
// "Weight 82.4 kg (imported, 3 Jan 2026)".
export const measureText = e => (measureById(e.target)?.label ?? e.target) + ' ' + measureValue(e);
const stamp = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// The words for a status from the log (entry-log.mjs onStatus), in Google mode or the rehearsal (memory).
// signedIn(): Drive is connected, so entries go to the person's spreadsheet.
export function statusText(s, { live, signedIn = () => true } = {}) {
  // Google mode saves to the person's own Drive: the words say so (Dinis, 14 Dec 2026, who read "Record in this tab"
  // as a save to Drive). The rehearsal never does, and says that too.
  if (s.state === 'saving') return live ? 'Saving to your Google Drive…' : 'Saving in this tab…';
  // unreadable (review HC56-2): the spreadsheet was set up again elsewhere, and the one used before could not be read.
  if (s.state === 'saved' && s.at) return (live ? 'Saved to your Google Drive ' + clock(s.at) : 'Kept in this tab ' + clock(s.at) + ' (rehearsal: not saved to Drive)') +
    (s.unreadable > 0 ? '. Some earlier changes are in a spreadsheet that could not be read.' : '');
  if (s.state === 'error') return 'Not saved to your Google Drive.';
  if (s.state === 'local' || (live && !signedIn())) return s.pending ? 'Not saved yet. Sign in to save.' : 'Sign in to save your changes.';
  return '';
}

// One status line (aria-live polite) with a Retry after a failure. Several can be on a page; each follows the log
// until it leaves the page.
export function saveStatus(doc, h, log, { live, signedIn } = {}) {
  const text = h('span', {});
  const retry = h('button', { type: 'button', class: 'quiet', hidden: true, onclick: () => { log.retry(); } }, 'Retry');
  retry.setAttribute('aria-label', 'Retry saving your changes');
  const root = h('p', { class: 'save-status', 'aria-live': 'polite' }, text, ' ', retry);
  const paint = s => {
    const words = statusText(s, { live, signedIn });
    text.textContent = words;
    root.setAttribute('data-state', s.state);
    retry.hidden = s.state !== 'error';
    root.hidden = !words;
  };
  paint(log.status);
  // A status that has left the page (or was never put on it) stops listening. The test DOM has no isConnected: there
  // it keeps listening.
  let wasOn = false, settled = false;
  setTimeout(() => { settled = true; }, 0);
  const stop = log.onStatus(s => {
    if (root.isConnected === false && (wasOn || settled)) return stop();
    if (root.isConnected) wasOn = true;
    paint(s);
  });
  return root;
}

// The rows to show: every entry in the log, and the saved checks the log has no entries for (checks saved before the
// log, or by an earlier version), read from the checks themselves. Each with `from`: the value before it, as the
// entry recorded it, or, for a check read this way, the value just before in this list. Newest first.
export function changeRows({ entries = [], checks = [], pains = {} }) {
  const inLog = new Set(entries.filter(e => e.source === 'check').map(e => e.checkId));
  const derived = checks.filter(c => !inLog.has(c.id)).flatMap(c => fromCheck(c, pains[c.id] || []));
  const all = [...derived, ...entries].map((e, i) => [e, i])
    .sort(([a, i], [b, j]) => Date.parse(a.savedAt) - Date.parse(b.savedAt) || i - j).map(([e]) => e);
  const running = new Map();
  const key = e => e.kind === 'answer' ? 'answer:' + e.target : e.kind === 'measure' ? 'measure:' + e.target : 'pain:' + e.target + ':' + e.symptom;
  return all.map(e => {
    const from = e.derived ? (running.get(key(e)) ?? null) : (e.previous ?? null);
    running.set(key(e), e.value ?? null);
    return { ...e, from };
  }).reverse();
}

// The filter for a row: one question ("answer:<id>"), or one body area with every symptom ("area:<id>").
const filterOf = e => e.kind === 'answer' ? 'answer:' + e.target : e.kind === 'measure' ? 'measure:' + e.target : 'area:' + e.target;

// "Every change": a filter, the list (newest first) and, with a limit, a link to the whole list.
//   entries, checks, pains: the log, the saved checks and their ratings; questions, areas: for the names.
//   limit: how many rows (0: all, 30 at a time); all(): open the whole list; target: a filter to start with.
//   failed: the log could not be read; memory: the rehearsal (kept in this tab only).
//   skipped: how many rows of the log were left out as not valid entries (entry-log.mjs log.skipped, review HC56-3).
//   undo(entry): put back the value before this entry, as a new entry. Offered on the newest entry of each answer or
//   area and symptom, when it is still the latest value.
export function changeLog(doc, h, { entries, checks, pains, questions, areas, limit = 0, all = null, target = '',
  failed = false, memory = false, live = false, undo = null, skipped = 0 }) {
  const rows = changeRows({ entries, checks, pains });
  const newest = new Set();
  for (const key of new Set(rows.map(e => e.kind + ':' + e.target + ':' + e.symptom))) {
    const top = rows.find(e => e.kind + ':' + e.target + ':' + e.symptom === key);
    // A measurement (an import) has no undo here: it is a dated reading, not the latest value of an answer.
    if (!top.derived && top.kind !== 'measure' && top.source !== 'check' && (top.from ?? null) !== (top.value ?? null)) newest.add(top);
  }
  const q = id => questions.find(x => x.id === id);
  const area = id => areas.find(a => a.id === id)?.label ?? id;
  // An answer to a question of the person's own whose wording is not known here (their questions file could not be
  // read just now): named as such, with its value as saved (review HC62-2).
  const what = e => e.kind === 'answer' ? (q(e.target)?.text ?? (/^my-/.test(e.target) ? 'Your own question (' + e.target + ')' : e.target)) : e.kind === 'measure' ? (measureById(e.target)?.label ?? e.target) :
    area(e.target) + ' · ' + (KIND[e.symptom] ?? e.symptom);
  const value = (e, v) => v === null || v === undefined ? null : e.kind === 'answer' ? (q(e.target) ? formatValue(q(e.target), v) : String(v)) : v + '/10';
  const delta = e => {
    if (e.kind === 'measure') return e.value === null || e.value === undefined ? 'cleared (' + longDay(observedAt(e)) + ')' : [h('b', {}, measureValue(e).replace(/ \(.*$/, '')), measureValue(e).replace(/^[^(]*/, ' ')];
    const to = value(e, e.value), from = value(e, e.from);
    if (to === null) return from === null ? 'cleared' : ['cleared (was ', h('b', {}, from), ')'];
    if (from === null) return ['set to ', h('b', {}, to)];
    if (from === to) return [h('b', {}, to), ' (unchanged)'];
    return ['from ', h('b', {}, from), ' to ', h('b', {}, to)];
  };
  const item = e => h('li', { class: 'change' },
    h('time', { datetime: e.savedAt }, stamp(e.savedAt)),
    h('span', { class: 'change-what' }, what(e)),
    h('span', { class: 'change-delta' }, delta(e)),
    h('span', { class: 'change-source' }, (SOURCE[e.source] ?? e.source) + (e.derived ? ' (read from the check)' : '')),
    undo && newest.has(e) ? h('button', { type: 'button', class: 'quiet', 'aria-label': 'Undo: ' + what(e) + ', back to ' + (value(e, e.from) ?? 'no value'),
      onclick: () => undo(e) }, 'Undo') : h('span', {}));
  // The filter: each question and area that has an entry, in the order of the questionnaire and the map.
  const seen = new Set(rows.map(filterOf));
  const options = [
    ...questions.filter(x => seen.has('answer:' + x.id)).map(x => ['answer:' + x.id, x.text]),
    ...areas.filter(a => seen.has('area:' + a.id)).map(a => ['area:' + a.id, a.label]),
    ...[...seen].filter(v => v.startsWith('measure:')).map(v => [v, measureById(v.slice(8))?.label ?? v.slice(8)]),
  ];
  let chosen = options.some(([v]) => v === target) ? target : '', shown = limit || 30;
  const list = h('ol', { class: 'change-list' });
  const count = h('p', { class: 'hint', 'aria-live': 'polite' });
  const more = h('button', { type: 'button', class: 'secondary', onclick: () => { shown += 30; paint(); } }, 'Show 30 more');
  const pick = h('select', { id: 'change-filter', onchange: e => { chosen = e.target.value; shown = limit || 30; paint(); } },
    h('option', { value: '' }, 'Everything'), options.map(([v, label]) => h('option', { value: v }, label)));
  pick.value = chosen;
  function paint() {
    const picked = chosen ? rows.filter(e => filterOf(e) === chosen) : rows;
    list.replaceChildren(...picked.slice(0, shown).map(item));
    count.textContent = picked.length ? (picked.length === 1 ? '1 change' : picked.length + ' changes') +
      (picked.length > shown ? ', newest ' + shown + ' shown' : '') : 'No changes yet.';
    more.hidden = limit > 0 || picked.length <= shown;
  }
  paint();
  const fromChecks = rows.filter(e => e.derived).length;
  return h('section', { class: 'change-log', 'aria-labelledby': 'every-change' },
    h('h3', { id: 'every-change' }, 'Every change'),
    h('p', { class: 'hint' }, 'Each answer and rating you change, and each measurement you import, is saved as its own encrypted entry' +
      (memory ? ', kept in this tab only in the rehearsal' : live ? ' in a spreadsheet in your Drive' : '') +
      ', with the value before it, when it was made and where it came from. Nothing here is ever changed or deleted: a correction is a new entry.'),
    failed && h('p', { class: 'warning' }, 'Your change log could not be read just now. Your checks are not affected. Refresh to try again.'),
    skipped > 0 && h('p', { class: 'hint change-skipped' }, (skipped === 1 ? '1 older or edited row' : skipped + ' older or edited rows') +
      ' in your change log could not be checked and ' + (skipped === 1 ? 'is' : 'are') + ' not shown.'),
    rows.length > 0 && h('label', { class: 'field change-filter', for: 'change-filter' }, 'Show changes to', pick),
    count, list,
    limit > 0 && rows.length > 0 && all ? h('button', { type: 'button', class: 'secondary', onclick: all }, 'See every change') : more,
    fromChecks > 0 && h('p', { class: 'hint' }, 'Rows marked "read from the check" come from checks saved before the change log, so their earlier value is the one in the check before.'));
}
