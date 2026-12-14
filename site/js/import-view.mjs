// Import measurements (plan item B7, Dinis, 13 Dec 2026: "import data (weight)"): the person chooses a CSV file, it
// is read in this browser (FileReader; nothing is uploaded), the API's import-csv.mjs maps its columns to measures,
// the page shows the mapping, the first rows, what will be imported and what is skipped, and Import records the values
// as entries in the change log (entry-log.mjs recordMany, saved MAX_APPEND rows an append). Also each measure's chart,
// from the timeline (one point per observed day).
import { planImport, MEASURES, measureById, formatMeasure, IMPORT_UNITS, MAX_RECORD } from './api.mjs';
import { saveStatus } from './entry-view.mjs';
export { measureText } from './entry-view.mjs';

const longDay = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDay = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const UNIT_NAMES = { kg: 'kg', lb: 'lb, converted to kg', bpm: 'bpm', hours: 'hours', min: 'minutes, converted to hours', steps: 'steps a day' };
const FORMAT_NAMES = [['dmy', 'Day/month/year (03/01/2026)'], ['mdy', 'Month/day/year (01/03/2026)'], ['iso', 'Year-month-day (2026-01-03)']];


// prepare() throws this when an import must wait (review HC61-3: the change log not read yet); its message is shown
// as it is, with a Retry.
export class ImportRefused extends Error {
  constructor(message) { super(message); this.name = 'ImportRefused'; }
}

const values = n => (n === 1 ? '1 value' : n + ' values');

// Record entries in the log in chunks of at most MAX_RECORD (review HC61-2: a file's rows can give up to four values
// each, more than one recordMany() takes). Each chunk is all or none (recordMany), and is saved before the next is
// recorded, so a failure stops the import with a clear count. onProgress({ recorded, saved, total }) after each chunk.
// -> { total, made, saved, unsaved, notRecorded, error, saveError, attached }
//    made: the entries recorded (in this page); saved: of them, how many the sheet has; unsaved: recorded, still
//    queued (Retry saves them); notRecorded: never recorded (a chunk refused, or the import stopped after a failed
//    save); error: why a chunk was refused; saveError: the log's error when a save failed.
export async function importEntries(log, entries, { size = MAX_RECORD, onProgress = () => {} } = {}) {
  const total = entries.length, made = [];
  let error = null, saveError = null;
  const unsavedNow = () => (log.attached ? Math.min(made.length, log.pending) : made.length);
  for (let i = 0; i < total && !saveError; i += size) {
    try { made.push(...log.recordMany(entries.slice(i, i + size))); }
    catch (err) { error = err; break; }
    if (log.attached) {
      // Save now, every append in turn, rather than wait for the pause.
      let guard = 0;
      while (log.pending && log.status.state !== 'error' && guard++ < 100) { await log.flush(); await log.settle(); }
      if (log.status.state === 'error') saveError = log.status.error || { message: 'The values could not be saved.' };
    }
    onProgress({ recorded: made.length, saved: log.attached ? made.length - unsavedNow() : 0, total });
  }
  const unsaved = unsavedNow();
  return { total, made, saved: made.length - unsaved, unsaved, notRecorded: total - made.length, error, saveError, attached: log.attached };
}

// What happened, in plain words (review HC61-5). live: Google mode; else the rehearsal (this tab's memory).
export function importSummary(r, { live = false } = {}) {
  const where = live ? 'in your Drive, encrypted' : 'in this tab';
  if (!r.made.length) return 'Nothing was imported: ' + (r.error?.message || 'a value was refused.');
  const parts = [];
  if (!r.attached) {
    parts.push((r.notRecorded ? 'Recorded ' + r.made.length + ' of ' + r.total + ' values' : 'Recorded ' + values(r.made.length)) +
      ' in this page only: they are not saved yet, because ' + (live ? 'Google Drive is not connected. They are saved when you connect it again with the same account; closing this tab before then loses them.' : 'nothing is attached to save them.'));
  } else if (!r.unsaved && !r.notRecorded) {
    return 'Imported ' + values(r.made.length) + (live ? '. They are saved, encrypted, in your Drive.' : '. In this rehearsal they are kept in this tab only.');
  } else {
    parts.push(r.saved ? values(r.saved) + (r.saved === 1 ? ' is' : ' are') + ' saved ' + where + '.' : 'No value is saved ' + where + ' yet.');
    if (r.unsaved) parts.push(values(r.unsaved) + (r.unsaved === 1 ? ' is' : ' are') + ' recorded in this page but not saved' +
      (r.saveError?.message ? ' (' + r.saveError.message.replace(/\.$/, '') + ')' : '') + ': use Retry to save ' + (r.unsaved === 1 ? 'it.' : 'them.'));
  }
  if (r.notRecorded) parts.push(values(r.notRecorded) + (r.notRecorded === 1 ? ' was' : ' were') + ' not imported' +
    (r.error?.message ? ' (' + r.error.message.replace(/\.$/, '') + ')' : '') + '. To add ' + (r.notRecorded === 1 ? 'it' : 'them') + ', choose the file again: values already in your data are left out.');
  return parts.join(' ');
}

// The file's text, read in this browser.
export function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

// The panel. log: the entry log; live: Google mode (else the rehearsal or an example, kept in this tab's memory);
// prepare(): make sure the log is attached and loaded (for de-duplication) before a file is read; readFile(file) ->
// text; sample: { url, text() } the fictional sample file (offered in the rehearsal and the examples);
// onImported(entries): after the values are recorded and saved; signedIn(): for the status words.
export function importPanel(doc, h, { log, live = false, prepare = async () => {}, readFile = readFileText, sample = null,
  onImported = () => {}, signedIn } = {}) {
  let text = null, name = '', mapping = {}, dateFormat = null, plan = null, busy = false;
  const body = h('div', { class: 'import-body' });
  const live1 = h('p', { class: 'hint import-message', 'aria-live': 'polite' });
  const file = h('input', { type: 'file', id: 'import-file', accept: '.csv,text/csv,text/plain', onchange: () => choose(file.files?.[0]) });
  // The log made ready first (prepare). If it is not (review HC61-3), nothing is read or imported: the reason, and a
  // Retry that tries the same again. -> true when ready.
  async function ready(again) {
    try { await prepare(); return true; }
    catch (err) {
      plan = null;
      live1.textContent = err instanceof ImportRefused ? err.message :
        'Your saved data could not be read, so nothing can be imported yet. Nothing has been imported. Use Retry to try again.';
      body.replaceChildren(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: again }, 'Retry')));
      return false;
    }
  }
  async function choose(f) {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { live1.textContent = 'That file is larger than 2 MB. Choose a smaller file, or split it.'; return; }
    live1.textContent = 'Reading ' + f.name + ' in this browser…';
    if (!(await ready(() => choose(f)))) return;
    try { load(await readFile(f), f.name); }
    catch { live1.textContent = 'The file could not be read. Choose a CSV file (comma, semicolon or tab separated).'; }
  }
  async function useSample() {
    if (!(await ready(useSample))) return;
    try { load(await sample.text(), 'the fictional sample file'); }
    catch { live1.textContent = 'The sample file could not be read.'; }
  }
  function load(t, n) {
    text = t; name = n; mapping = {}; dateFormat = null;
    replan();
  }
  function replan() {
    try { plan = planImport(text, { mapping, dateFormat, existing: log.list() }); }
    catch (err) { plan = null; live1.textContent = err?.message || 'The file could not be read.'; body.replaceChildren(); return; }
    live1.textContent = name ? 'Read ' + name + ' in this browser. Nothing has been imported yet.' : '';
    paint();
  }
  const option = (value, label, chosen) => h('option', { value, ...(chosen ? { selected: true } : {}) }, label);
  function paint() {
    const p = plan;
    const parts = [];
    if (p.dateColumn >= 0) {
      const id = 'import-date-format';
      const pick = h('select', { id, onchange: e => { dateFormat = e.target.value || null; replan(); } },
        p.ambiguous && !dateFormat ? option('', 'Choose the date format', true) : null,
        FORMAT_NAMES.filter(([f]) => p.formats.includes(f) || f === dateFormat || p.ambiguous || !p.formats.length)
          .map(([f, label]) => option(f, label, f === p.dateFormat)));
      parts.push(h('div', { class: 'import-map' },
        h('p', {}, 'Dates from the column ', h('b', {}, p.header[p.dateColumn] || 'column ' + (p.dateColumn + 1)), '.'),
        h('label', { class: 'field', for: id }, 'Date format', pick),
        p.columns.map(c => {
          const cid = 'import-col-' + c.index;
          const current = c.measure ? c.measure + ':' + c.unit : '';
          return h('label', { class: 'field', for: cid }, 'Column "' + (c.header || 'column ' + (c.index + 1)) + '"',
            h('select', { id: cid, onchange: e => { mapping = { ...mapping, [c.index]: e.target.value }; replan(); } },
              option('', 'Do not import', !current),
              MEASURES.flatMap(m => (IMPORT_UNITS[m.id] || []).map(([u]) => option(m.id + ':' + u, m.label + ' (' + UNIT_NAMES[u] + ')', current === m.id + ':' + u)))));
        })));
    }
    if (p.error) parts.push(h('p', { class: 'warning' }, p.error));
    const used = p.columns.filter(c => c.measure);
    if (!p.error && p.preview.length) {
      // Scrolls sideways on a phone, within its own box: focusable, so a keyboard can scroll it too.
      parts.push(h('div', { class: 'import-preview-wrap', tabindex: '0', role: 'region', 'aria-label': 'The first rows of the file' }, h('table', { class: 'import-preview' },
        h('caption', {}, 'The first rows, as they will be imported'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), used.map(c => h('th', { scope: 'col' }, measureById(c.measure).label)))),
        h('tbody', {}, p.preview.map(r => h('tr', {}, h('th', { scope: 'row' }, longDay(r.date)),
          r.values.map(v => h('td', {}, v ? formatMeasure(measureById(v.measure), v.value) + (v.duplicate ? ' (already there)' : '') : 'none'))))))));
    }
    if (!p.error) {
      const n = p.entries.length;
      parts.push(h('p', { class: 'import-count' }, h('b', {}, n === 1 ? '1 value' : n + ' values'), ' to import from ' + p.rows + (p.rows === 1 ? ' row' : ' rows') + '.',
        p.duplicates ? ' ' + p.duplicates + (p.duplicates === 1 ? ' value is' : ' values are') + ' already in your data (same measure, day and value), or repeated in the file, and left out.' : '',
        p.rounded ? ' ' + p.rounded + (p.rounded === 1 ? ' value was' : ' values were') + ' rounded to the measure\'s step.' : '',
        p.capped ? ' Only the first 5000 rows were read.' : ''));
    }
    if (p.skipped.length) {
      parts.push(h('details', { class: 'import-skipped' },
        h('summary', {}, p.skipped.length === 1 ? '1 row or value skipped' : p.skipped.length + ' rows or values skipped'),
        h('ul', {}, p.skipped.slice(0, 50).map(s => h('li', {}, 'Line ' + s.line + (s.column ? ', ' + s.column : '') + ': ' + s.reason))),
        p.skipped.length > 50 ? h('p', { class: 'hint' }, 'And ' + (p.skipped.length - 50) + ' more.') : null));
    }
    if (!p.error && p.entries.length) {
      parts.push(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: run },
        'Import ' + (p.entries.length === 1 ? '1 value' : p.entries.length + ' values'))));
    }
    body.replaceChildren(...parts);
  }
  async function run() {
    const entries = plan?.entries || [];
    if (!entries.length || busy) return;
    busy = true;
    live1.textContent = 'Importing ' + values(entries.length) + '…';
    body.replaceChildren(saveStatus(doc, h, log, { live, signedIn }));
    let result;
    try {
      result = await importEntries(log, entries, { onProgress: ({ saved, recorded, total }) => {
        live1.textContent = 'Importing: ' + (log.attached ? saved + ' of ' + total + ' values saved' : recorded + ' of ' + total + ' values recorded') + '…';
      } });
    } finally { busy = false; }
    text = null; plan = null;
    file.value = '';
    live1.textContent = importSummary(result, { live });
    if (result.made.length) onImported(result.made);
  }
  return h('section', { class: 'import', 'aria-labelledby': 'import-title' },
    h('h3', { id: 'import-title' }, 'Import measurements'),
    h('p', {}, 'Add weight, resting heart rate, sleep or steps from a CSV file, for example one exported from a scale or a fitness app: one row per date, with a header row.'),
    h('p', { class: 'hint' }, 'The file is read in your browser only: it is not uploaded or kept. ' +
      (live ? 'The values you import are saved as encrypted entries in your Google Drive, in your change log.' :
        'This is the rehearsal: imported values stay in this tab\'s memory only, and are gone when you close it.')),
    h('label', { class: 'field', for: 'import-file' }, 'Choose a CSV file', file),
    sample && h('p', { class: 'import-sample' },
      !live && h('button', { type: 'button', class: 'secondary', onclick: useSample }, 'Use the fictional sample file'), ' ',
      h('a', { href: sample.url, download: 'sample-measurements.csv' }, 'Download the fictional sample file')),
    live1, body);
}

// One series per measure: the last value of each observed day, oldest first. points: the timeline (entry-log.mjs).
export function measureSeries(points, { measures = MEASURES } = {}) {
  const out = new Map();
  for (const pt of points) {
    for (const r of pt.measures || []) {
      if (!measureById(r.measure, measures)) continue;
      const days = out.get(r.measure) || new Map();
      const t = new Date(pt.at);
      const day = t.getFullYear() + '-' + (t.getMonth() + 1) + '-' + t.getDate();
      if (r.value === null || r.value === undefined) days.delete(day);
      else { days.delete(day); days.set(day, { at: pt.at, value: r.value, source: pt.source }); }
      out.set(r.measure, days);
    }
  }
  return measures.filter(m => out.get(m.id)?.size).map(m => ({ measure: m,
    points: [...out.get(m.id).values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) }));
}

// A simple line chart per measure, with each reading's value on hover (its title) and a table of every reading.
export function measureCharts(doc, h, points, { measures = MEASURES } = {}) {
  const series = measureSeries(points, { measures });
  if (!series.length) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}, text) => {
    const el = doc.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const W = 640, H = 200, L = 56, R = 12, T = 14, B = 30;
  const chart = ({ measure: m, points: pts }) => {
    const vs = pts.map(p => p.value);
    let lo = Math.min(...vs), hi = Math.max(...vs);
    if (hi - lo < m.step * 4) { lo -= m.step * 2; hi += m.step * 2; }
    const pad = (hi - lo) * 0.1;
    lo = Math.max(m.min, lo - pad); hi = Math.min(m.max, hi + pad);
    const t0 = Date.parse(pts[0].at), t1 = Date.parse(pts.at(-1).at);
    const x = at => pts.length === 1 ? L + (W - L - R) / 2 : L + (W - L - R) * (Date.parse(at) - t0) / (t1 - t0);
    const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo || 1));
    const first = pts[0], last = pts.at(-1);
    const label = m.label + ' from ' + formatMeasure(m, first.value) + ' on ' + longDay(first.at) + ' to ' + formatMeasure(m, last.value) +
      ' on ' + longDay(last.at) + ', ' + pts.length + (pts.length === 1 ? ' reading' : ' readings') + '.';
    // The drawing (a test DOM without SVG gets the caption and the table only).
    const svg = doc.createElementNS ? drawing() : null;
    function drawing() {
      const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'measure-svg', role: 'img', 'aria-label': label });
      const fmt = v => (m.step >= 1 ? Math.round(v).toLocaleString('en-GB') : (Math.round(v * 10) / 10).toString());
      for (const v of [lo, (lo + hi) / 2, hi]) {
        svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'measure-grid' }));
        svg.append(svgEl('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'measure-axis' }, fmt(v)));
      }
      svg.append(svgEl('text', { x: L, y: H - 8, 'text-anchor': 'start', class: 'measure-axis' }, shortDay(first.at)));
      if (pts.length > 1) svg.append(svgEl('text', { x: W - R, y: H - 8, 'text-anchor': 'end', class: 'measure-axis' }, shortDay(last.at)));
      if (pts.length > 1) svg.append(svgEl('polyline', { points: pts.map(p => x(p.at).toFixed(1) + ',' + y(p.value).toFixed(1)).join(' '), class: 'measure-line' }));
      for (const p of pts) {
        const dot = svgEl('circle', { cx: x(p.at).toFixed(1), cy: y(p.value).toFixed(1), r: pts.length > 60 ? 2.5 : 4, class: 'measure-dot' });
        dot.append(svgEl('title', {}, longDay(p.at) + ': ' + formatMeasure(m, p.value) + (p.source === 'import' ? ' (imported)' : '')));
        svg.append(dot);
      }
      return svg;
    }
    return h('figure', { class: 'measure-chart' },
      h('figcaption', {}, h('b', {}, m.label), ' ', h('span', { class: 'hint' }, 'Latest ' + formatMeasure(m, last.value) + ', ' + longDay(last.at) +
        ' · ' + pts.length + (pts.length === 1 ? ' reading' : ' readings'))),
      svg,
      h('details', { class: 'measure-table' }, h('summary', {}, 'Every reading of ' + m.label.toLowerCase()),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, m.label + ' (' + m.unit + ')'))),
          h('tbody', {}, pts.slice().reverse().map(p => h('tr', {}, h('td', {}, longDay(p.at)), h('td', {}, (m.step >= 1 ? Math.round(p.value).toLocaleString('en-GB') : String(p.value)) + (p.source === 'import' ? ' (imported)' : ''))))))));
  };
  return h('section', { class: 'measure-charts', 'aria-labelledby': 'measure-charts' },
    h('h3', { id: 'measure-charts' }, 'Your measurements'),
    h('p', { class: 'hint' }, 'One point per day a reading was taken, by its own date (an imported value sits on the day it was measured).'),
    series.map(chart));
}
