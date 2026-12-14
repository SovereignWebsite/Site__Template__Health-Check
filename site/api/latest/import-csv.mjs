// Import measurements from a CSV file the person chooses (plan item B7, Dinis, 13 Dec 2026: "import data (weight)").
// Pure: it takes the file's text (the page reads the file in the browser with FileReader; nothing is uploaded) and
// returns what would be imported, as entries ready for the entry log (entry-log.mjs, kind 'measure', source 'import').
// Every cell is read as text and only ever parsed as a date or a number: nothing in the file is evaluated, and no cell's
// text goes into an entry. A cell such as =HYPERLINK(...) is not a number, so its row is skipped with that reason.
//
//   const plan = planImport(text, { existing: log.list() });
//   plan.columns     [{ index, header, measure, unit, auto }]   every column but the date, with what it maps to
//   plan.dateColumn  the index of the date column (-1: none found)
//   plan.dateFormat  'iso' | 'dmy' | 'mdy' (null while the dates are ambiguous or unreadable)
//   plan.ambiguous   true when every date reads both as day/month and month/day: the person picks (dateFormat option)
//   plan.entries     [{ kind: 'measure', target, value, previous: null, source: 'import', observedAt }]
//   plan.preview     the first rows: [{ line, date, values: [{ measure, value } | null] }]
//   plan.skipped     [{ line, column, reason }]   rows or cells not imported, and why
//   plan.duplicates  how many values are already in the person's data (same measure, same day, same value) or repeat
//                    in the file; they are left out of entries
//   plan.rows, plan.capped   data rows read, and true when the file had more than maxRows (the rest are not read)
//   plan.error       a reason nothing can be imported (no date column, no measure, an empty file), or null
//
// Options: mapping { [column index]: 'weight_kg' | 'weight_kg:lb' | ... | '' } chooses (or, with '', leaves out) a
// column's measure and unit instead of the guess from its header; dateFormat 'iso' | 'dmy' | 'mdy' chooses the dates'
// format; existing: the entries already in the log, for de-duplication; maxRows (5000); now (a Date: a date after
// tomorrow is refused); measures (the catalogue).
import { MEASURES, measureById, toStep, measureValueOk } from './measures.mjs';

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_CHARS = 2 * 1024 * 1024;
export const DATE_FORMATS = Object.freeze(['iso', 'dmy', 'mdy']);
const LB = 0.45359237;
// The units each measure can be read in, with the factor to its own unit. The first is the measure's own.
export const IMPORT_UNITS = Object.freeze({
  weight_kg: Object.freeze([['kg', 1], ['lb', LB]]),
  resting_heart_rate_bpm: Object.freeze([['bpm', 1]]),
  sleep_hours: Object.freeze([['hours', 1], ['min', 1 / 60]]),
  steps_per_day: Object.freeze([['steps', 1]]),
});

export class ImportError extends Error {
  constructor(message) { super(message); this.name = 'ImportError'; this.code = 'invalid_import'; }
}

// The file's text as rows of cells: commas, semicolons or tabs (whichever the first line has most of), double quotes
// around a cell that holds the separator, a quote or a line break ("" is a quote). A byte order mark is dropped.
export function parseCsv(text) {
  if (typeof text !== 'string') throw new ImportError('The file could not be read as text.');
  if (text.length > MAX_IMPORT_CHARS) throw new ImportError('The file is larger than 2 MB. Choose a smaller file, or split it.');
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const count = ch => first.split(ch).length - 1;
  const sep = [';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
  const rows = [];
  let row = [], cell = '', quoted = false, i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; i++; continue; }
    if (ch === sep) { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = '';
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { sep, rows: rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== '')) };
}

// A column's header as words: "Weight (lbs)" -> "weight lbs".
const words = h => ' ' + String(h).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const DATE_HEADER = /\s(date|day|time|timestamp|when|recorded|measured)\s/;
// The guess from a header: [measure id, unit] or null.
export function guessMeasure(header) {
  const w = words(header);
  if (/\s(weight|mass|kg|kgs|kilos?|lb|lbs|pounds?|body ?weight)\s/.test(w)) return ['weight_kg', /\s(lb|lbs|pounds?)\s/.test(w) ? 'lb' : 'kg'];
  if (/\s(heart|pulse|bpm|hr|rhr)\s/.test(w)) return ['resting_heart_rate_bpm', 'bpm'];
  if (/\ssteps?\s/.test(w)) return ['steps_per_day', 'steps'];
  if (/\s(sleep|slept|asleep)\s/.test(w)) return ['sleep_hours', /\s(min|mins|minutes)\s/.test(w) ? 'min' : 'hours'];
  return null;
}

// A date cell, read in one format. -> { y, m, d, hh, mm } or null. iso: 2026-01-03, 2026-01-03T07:30, 2026-01-03 07:30
// (seconds and a zone allowed); dmy and mdy: 03/01/2026, 3-1-2026 or 03.01.2026, with an optional HH:MM.
const ISO = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/;
function readDate(cell, format) {
  let y, m, d, hh = null, mm = null, zone = null;
  if (format === 'iso') {
    const x = ISO.exec(cell);
    if (!x) return null;
    [y, m, d] = [x[1], x[2], x[3]].map(Number);
    if (x[4] !== undefined) { hh = Number(x[4]); mm = Number(x[5]); }
    zone = x[7] ?? null;
  } else {
    const x = SLASH.exec(cell);
    if (!x) return null;
    const [a, b] = [Number(x[1]), Number(x[2])];
    [d, m] = format === 'dmy' ? [a, b] : [b, a];
    y = Number(x[3]);
    if (x[4] !== undefined) { hh = Number(x[4]); mm = Number(x[5]); }
  }
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || (hh !== null && (hh > 23 || mm > 59))) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1) return null; // 31/02
  return { y, m, d, hh, mm, zone };
}
// The observed time: a date alone is noon on that day, a time without a zone is local time.
function toObserved(r) {
  if (r.zone) return new Date(`${r.y}-${String(r.m).padStart(2, '0')}-${String(r.d).padStart(2, '0')}T${String(r.hh).padStart(2, '0')}:${String(r.mm).padStart(2, '0')}:00${r.zone === 'Z' ? 'Z' : r.zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`);
  return new Date(r.y, r.m - 1, r.d, r.hh ?? 12, r.hh === null ? 0 : r.mm);
}
// Which formats every date cell in the column fits. -> { formats: [...], read: count of cells some format reads }
function dateFormats(cells) {
  const fits = DATE_FORMATS.filter(f => cells.some(c => readDate(c, f)));
  // A format fits the column when it reads every cell that any format reads.
  const readable = cells.filter(c => DATE_FORMATS.some(f => readDate(c, f)));
  const all = fits.filter(f => readable.every(c => readDate(c, f)));
  if (all.length || !fits.length) return { formats: all, read: readable.length };
  // Mixed formats: the one that reads most cells (the rows it cannot read are skipped, each with its reason).
  const score = f => cells.filter(c => readDate(c, f)).length;
  const best = Math.max(...fits.map(score));
  return { formats: fits.filter(f => score(f) === best), read: readable.length };
}

// A number cell: 82.4, 82,4 (when the separator is not a comma), 10,000 or 10 000 (thousands, a measure in whole
// numbers), an optional unit after it (82.4 kg, 181 lb). -> { n, unit } or null. Anything else is not a number.
function readNumber(cell, sep, whole) {
  const x = /^([0-9][0-9 ,.]*)\s*([a-z]*)$/i.exec(cell);
  if (!x) return null;
  let t = x[1].trim();
  if (whole && /^\d{1,3}([, ]\d{3})+$/.test(t)) t = t.replace(/[, ]/g, '');
  else if (sep !== ',' && /^\d+,\d+$/.test(t)) t = t.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return { n: Number(t), unit: x[2].toLowerCase() };
}
const UNIT_WORDS = { kg: 'kg', kgs: 'kg', lb: 'lb', lbs: 'lb', bpm: 'bpm', h: 'hours', hr: 'hours', hrs: 'hours', hours: 'hours', min: 'min', mins: 'min', steps: 'steps' };

// The local day of a time, for de-duplication: "2026-01-03".
const dayOf = iso => { const t = new Date(iso); return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`; };
const short = c => (c.length > 24 ? c.slice(0, 24) + '…' : c);

export function planImport(text, { mapping = {}, dateFormat = null, existing = [], maxRows = MAX_IMPORT_ROWS, now = new Date(), measures = MEASURES } = {}) {
  const out = { header: [], columns: [], dateColumn: -1, dateFormat: null, formats: [], ambiguous: false, entries: [], preview: [],
    skipped: [], duplicates: 0, rounded: 0, rows: 0, capped: false, error: null };
  const stop = message => Object.freeze({ ...out, error: message });
  if (dateFormat !== null && !DATE_FORMATS.includes(dateFormat)) throw new ImportError('Choose a date format of ' + DATE_FORMATS.join(', ') + '.');
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > MAX_IMPORT_ROWS) throw new ImportError('At most ' + MAX_IMPORT_ROWS + ' rows can be imported at a time.');
  let parsed;
  try { parsed = parseCsv(text); } catch (err) { if (err instanceof ImportError) return stop(err.message); throw err; }
  const [header = [], ...all] = parsed.rows;
  if (!header.length || !all.length) return stop('The file has no rows to import: it needs a header row, then one row per date.');
  out.header = header.slice(0, 50);
  out.capped = all.length > maxRows;
  const data = all.slice(0, maxRows);
  out.rows = data.length;
  const width = out.header.length;
  const column = i => data.map(r => r[i] ?? '').filter(c => c !== '');
  // The date column: the first whose header says date, else the first whose cells read as dates.
  const dated = out.header.map((h, i) => dateFormats(column(i)));
  let dc = out.header.findIndex((h, i) => DATE_HEADER.test(words(h)) && dated[i].read > 0);
  if (dc < 0) dc = dated.findIndex((x, i) => x.read > 0 && x.read >= column(i).length / 2);
  if (dc < 0) return stop('No column of dates was found. The file needs a column of dates, such as 2026-01-03 or 03/01/2026.');
  out.dateColumn = dc;
  out.formats = dated[dc].formats;
  if (dateFormat) out.dateFormat = dateFormat;
  else if (out.formats.length === 1) out.dateFormat = out.formats[0];
  else if (out.formats.includes('dmy') && out.formats.includes('mdy')) out.ambiguous = true;
  else if (out.formats.length) out.dateFormat = out.formats[0];
  // The measure columns: the guess from each header, or the person's choice.
  for (let i = 0; i < width; i++) {
    if (i === dc) continue;
    const chosen = Object.hasOwn(mapping, i) ? mapping[i] : undefined;
    let pair = null, auto = false;
    if (chosen === undefined) { pair = guessMeasure(out.header[i]); auto = Boolean(pair); }
    else if (chosen) {
      const [id, unit] = String(chosen).split(':');
      const units = IMPORT_UNITS[id];
      if (!measureById(id, measures) || !units) throw new ImportError('No measure has the id ' + id + '.');
      const u = unit ?? units[0][0];
      if (!units.some(([name]) => name === u)) throw new ImportError(id + ' is not read in ' + u + '.');
      pair = [id, u];
    }
    if (pair && !measureById(pair[0], measures)) pair = null;
    out.columns.push({ index: i, header: out.header[i], measure: pair?.[0] ?? null, unit: pair?.[1] ?? null, auto });
  }
  const used = out.columns.filter(c => c.measure);
  if (new Set(used.map(c => c.measure)).size !== used.length) return stop('Two columns are set to the same measure. Choose one measure per column.');
  if (!used.length) return stop('No column was recognised as a measure. Choose a measure for at least one column.');
  if (out.ambiguous) return stop('The dates could be day/month or month/day (for example 03/04/2026). Choose the date format.');
  if (!out.dateFormat) return stop('The dates could not be read. Use dates such as 2026-01-03, 03/01/2026 or 2026-01-03 07:30.');
  // Already in the person's data: a measure, a day and a value.
  const key = (measure, at, v) => measure + '|' + dayOf(at) + '|' + v;
  const have = new Set(existing.filter(e => e?.kind === 'measure' && e.value !== null && e.value !== undefined)
    .map(e => key(e.target, e.observedAt || e.savedAt, e.value)));
  const latest = now.getTime() + 36 * 3600 * 1000;
  data.forEach((r, n) => {
    const line = n + 2; // the header is line 1
    const cell = r[dc] ?? '';
    const read = cell ? readDate(cell, out.dateFormat) : null;
    const when = read && toObserved(read);
    if (!read || !Number.isFinite(when?.getTime())) {
      out.skipped.push({ line, column: out.header[dc], reason: cell ? 'The date "' + short(cell) + '" could not be read.' : 'No date.' });
      return;
    }
    if (when.getTime() > latest) { out.skipped.push({ line, column: out.header[dc], reason: 'The date is in the future.' }); return; }
    const observedAt = when.toISOString();
    const values = [];
    for (const c of out.columns) {
      if (!c.measure) continue;
      const m = measureById(c.measure, measures);
      const raw = r[c.index] ?? '';
      if (raw === '') { values.push(null); continue; }
      const num = readNumber(raw, parsed.sep, m.step >= 1);
      const unitWord = num?.unit ? UNIT_WORDS[num.unit] : null;
      if (!num || (num.unit && !unitWord)) { out.skipped.push({ line, column: c.header, reason: '"' + short(raw) + '" is not a number.' }); values.push(null); continue; }
      const units = IMPORT_UNITS[c.measure];
      const unit = unitWord && units.some(([u]) => u === unitWord) ? unitWord : c.unit;
      if (unitWord && unit !== unitWord) { out.skipped.push({ line, column: c.header, reason: '"' + short(raw) + '" is not in a unit for ' + m.label.toLowerCase() + '.' }); values.push(null); continue; }
      const factor = units.find(([u]) => u === unit)[1];
      const exact = num.n * factor, value = toStep(m, exact);
      if (!measureValueOk(m, value)) {
        out.skipped.push({ line, column: c.header, reason: m.label + ' ' + num.n + (unit !== units[0][0] ? ' ' + unit : '') + ' is outside ' + m.min + ' to ' + m.max + ' ' + m.unit + '.' });
        values.push(null);
        continue;
      }
      if (Math.abs(value - exact) > 1e-9) out.rounded++;
      const k = key(c.measure, observedAt, value);
      if (have.has(k)) { out.duplicates++; values.push({ measure: c.measure, value, duplicate: true }); continue; }
      have.add(k);
      out.entries.push(Object.freeze({ kind: 'measure', target: c.measure, value, previous: null, source: 'import', observedAt }));
      values.push({ measure: c.measure, value });
    }
    if (values.every(v => v === null) && !out.skipped.some(s => s.line === line)) out.skipped.push({ line, column: '', reason: 'No values in this row.' });
    if (out.preview.length < 5) out.preview.push({ line, date: observedAt, timed: read.hh !== null, values });
  });
  return Object.freeze(out);
}
