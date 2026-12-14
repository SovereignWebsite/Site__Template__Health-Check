// Review HC61 (B7, CSV import): worst-case cells parse in linear time (HC61-1); an import of more values than one
// recordMany() takes goes in chunks (HC61-2); the import waits until the change log has been read (HC61-3); entries
// carried to a spreadsheet set up again are queued when an append fails part way (HC61-4); the messages say what
// happened (HC61-5); a long number cell and an unterminated quote are refused with their reason (HC61-6).
// Fictional data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planImport, parseCsv, guessMeasure, ImportError, MAX_NUMBER_CHARS } from '../site/api/latest/import-csv.mjs';
import { createEntryLog, memorySheet, toItem, MAX_APPEND, MAX_RECORD } from '../site/api/latest/entry-log.mjs';
import { importEntries, importSummary, importPanel, ImportRefused } from '../site/js/import-view.mjs';

const now = new Date('2026-12-14T10:00:00Z');
const N = 200000;
// Runs fn and returns how long it took, in milliseconds.
const timed = fn => { const t = performance.now(); fn(); return performance.now() - t; };
const LIMIT = 200;

test('HC61-1: worst-case cells of 200 000 characters parse in well under 200 ms', () => {
  const spaces = ' '.repeat(N);
  const cases = {
    'a number, spaces, then a bang': 'Date,Weight\n2026-01-03,1' + spaces + '!\n',
    'a number, spaces, then a unit': 'Date,Weight\n2026-01-03,1' + spaces + 'kg\n',
    'digits and separators': 'Date,Steps\n2026-01-03,' + '1,'.repeat(N / 2) + 'x\n',
    'dots and digits': 'Date,Weight\n2026-01-03,' + '1.'.repeat(N / 2) + '!\n',
    'letters only': 'Date,Weight\n2026-01-03,' + 'k'.repeat(N) + '\n',
    'a long date cell': 'Date,Weight\n' + '2026-01-03T07:30:00.' + '1'.repeat(N) + '!,82\n',
    'a long slash date cell': 'Date,Weight\n' + '03/01/2026' + ' '.repeat(N) + '7:30x,82\n',
    'a long header': 'Date,' + 'weight '.repeat(N / 7) + '!\n2026-01-03,82\n',
    'quotes after text in a cell': 'Date,Weight\n2026-01-03,x' + '"'.repeat(N) + '\n',
    'spaces then quotes': 'Date,Weight\n2026-01-03,' + spaces + '""\n',
    'a million-character file of separators': 'Date,Weight\n' + ','.repeat(N * 5) + '\n',
  };
  for (const [name, text] of Object.entries(cases)) {
    let plan;
    const ms = timed(() => { plan = planImport(text, { now }); });
    assert.ok(ms < LIMIT, name + ' took ' + ms.toFixed(1) + ' ms');
    assert.ok(plan.entries.every(e => Number.isFinite(e.value)), name);
  }
  const header = timed(() => guessMeasure('weight '.repeat(N / 7) + '!'));
  assert.ok(header < LIMIT, 'a long header guessed in ' + header.toFixed(1) + ' ms');
  // The rewrite reads the same numbers as before.
  const p = planImport('Date,Weight,Steps,Sleep (min)\n2026-01-03,82.4 kg,"10,000",450\n2026-01-04,181lb,10 000,7 h\n', { now });
  assert.deepEqual(p.entries.map(e => [e.target, e.value]),
    [['weight_kg', 82.4], ['steps_per_day', 10000], ['sleep_hours', 7.5], ['weight_kg', 82.1], ['steps_per_day', 10000], ['sleep_hours', 7]]);
  assert.match(planImport('Date,Weight\n2026-01-03,82 bpm\n', { now }).skipped[0].reason, /"82 bpm" is not in a unit for weight\./);
});

test('HC61-6: a number cell longer than 32 characters is refused with its reason; an unterminated quote stops the import', () => {
  const p = planImport('Date,Weight\n2026-01-03,' + '8'.repeat(1024 * 1024) + '\n2026-01-04,82\n', { now });
  assert.equal(p.entries.length, 1);
  assert.equal(p.skipped.length, 1);
  assert.match(p.skipped[0].reason, new RegExp('is too long to be a number \\(more than ' + MAX_NUMBER_CHARS + ' characters\\)\\.'));
  assert.doesNotMatch(p.skipped[0].reason, /Infinity/);
  assert.equal(planImport('Date,Weight\n2026-01-03,' + '8'.repeat(MAX_NUMBER_CHARS) + '\n', { now }).skipped[0].reason.includes('outside'), true,
    'a cell of exactly 32 characters is read, and is out of range');
  // A quote that opens a cell and never closes: an error naming its line, and nothing imported.
  const text = 'Date,Weight\n2026-01-03,82\n2026-01-04,"81\n2026-01-05,80\n2026-01-06,79\n';
  assert.throws(() => parseCsv(text), e => e instanceof ImportError && /^Line 3: a quote \(\"\) opens a cell that is never closed/.test(e.message));
  const q = planImport(text, { now });
  assert.match(q.error, /^Line 3: a quote/);
  assert.match(q.error, /Nothing was imported\./);
  assert.equal(q.entries.length, 0);
  // A quoted cell over two lines counts both lines.
  assert.throws(() => parseCsv('Date,Note\n2026-01-03,"a\nb"\n2026-01-04,"c\n'), e => /^Line 4:/.test(e.message));
  // Closed quotes are still fine, and a quote inside text is literal.
  assert.deepEqual(parseCsv('a,"b\nc",d"e\n').rows, [['a', 'b\nc', 'd"e']]);
});

// A CSV of rows with weight and steps: two values a row.
const twoPerRow = rows => 'Date,Weight,Steps\n' + Array.from({ length: rows }, (_, i) => {
  const d = new Date(Date.UTC(2010, 0, 1) + i * 86400000).toISOString().slice(0, 10);
  return d + ',' + (60 + (i % 40)) + ',' + (5000 + i) + '\n';
}).join('');

test('HC61-2: 3000 rows of weight and steps (6000 values) import in chunks of at most 5000, all saved', async () => {
  const plan = planImport(twoPerRow(3000), { now });
  assert.equal(plan.entries.length, 6000);
  const sheet = memorySheet({ delayMs: 0 });
  const sizes = [];
  const counting = { ...sheet, append: items => { sizes.push(items.length); return sheet.append(items); } };
  let n = 0;
  const log = createEntryLog({ id: () => 'hc61-a-' + (++n), debounceMs: 60000 });
  log.attach(counting);
  const recorded = [];
  const spy = log.recordMany.bind(log);
  log.recordMany = list => { recorded.push(list.length); return spy(list); };
  const progress = [];
  const r = await importEntries(log, plan.entries, { onProgress: p => progress.push(p) });
  assert.deepEqual(recorded, [MAX_RECORD, 1000], 'two calls to recordMany');
  assert.ok(sizes.every(s => s <= MAX_APPEND));
  assert.equal(sizes.reduce((a, b) => a + b, 0), 6000);
  assert.deepEqual([r.made.length, r.saved, r.unsaved, r.notRecorded], [6000, 6000, 0, 0]);
  assert.deepEqual(progress.map(p => [p.recorded, p.saved, p.total]), [[5000, 5000, 6000], [6000, 6000, 6000]]);
  assert.equal(new Set((await sheet.list()).map(i => i.id)).size, 6000);
  assert.equal(importSummary(r, { live: true }), 'Imported 6000 values. They are saved, encrypted, in your Drive.');
});

test('HC61-2/5: a save that fails in the second chunk stops the import and says how many are saved, unsaved and not imported', async () => {
  const plan = planImport(twoPerRow(3500), { now });
  assert.equal(plan.entries.length, 7000);
  const sheet = memorySheet({ delayMs: 0 });
  let appends = 0;
  const failing = { ...sheet, append: items => {
    if (++appends === 12) return Promise.reject(Object.assign(new Error('The network is not reachable.'), { code: 'network' }));
    return sheet.append(items);
  } };
  let n = 0;
  const log = createEntryLog({ id: () => 'hc61-b-' + (++n), debounceMs: 60000 });
  log.attach(failing);
  const r = await importEntries(log, plan.entries, { size: 3000 });
  // Chunk 1 (3000) saved in 6 appends; chunk 2 (3000): appends 7 to 11 save 2500, the 12th fails; chunk 3 never recorded.
  assert.deepEqual([r.made.length, r.saved, r.unsaved, r.notRecorded], [6000, 5500, 500, 1000]);
  assert.equal(r.saveError.message, 'The network is not reachable.');
  const words = importSummary(r, { live: true });
  assert.equal(words, '5500 values are saved in your Drive, encrypted. 500 values are recorded in this page but not saved (The network is not reachable): use Retry to save them. 1000 values were not imported. To add them, choose the file again: values already in your data are left out.');
  assert.doesNotMatch(words, /Nothing was imported/);
  // Retry saves the rest; the file chosen again imports only the 1000 not recorded.
  await log.retry(); await log.settle();
  while (log.pending) { await log.flush(); await log.settle(); }
  assert.equal((await sheet.list()).length, 6000);
  assert.equal(planImport(twoPerRow(3500), { now, existing: log.list() }).entries.length, 1000);
});

test('HC61-2/5: a chunk refused by recordMany: the earlier chunks stay imported, and the summary names the rest', async () => {
  const plan = planImport(twoPerRow(3000), { now });
  const bad = [...plan.entries.slice(0, 5500), { ...plan.entries[0], value: -1 }, ...plan.entries.slice(5500)];
  let n = 0;
  const log = createEntryLog({ id: () => 'hc61-c-' + (++n), debounceMs: 60000 });
  log.attach(memorySheet({ delayMs: 0 }));
  const r = await importEntries(log, bad);
  assert.deepEqual([r.made.length, r.saved, r.notRecorded], [5000, 5000, 1001]);
  assert.match(importSummary(r), /^5000 values are saved in this tab\. 1001 values were not imported \(Weight: a value is a number from 20 to 300 kg, in steps of 0\.1\)\./);
  // Nothing recorded at all: the old words.
  const none = await importEntries(log, [{ ...plan.entries[0], value: -1 }]);
  assert.match(importSummary(none), /^Nothing was imported: Weight: a value is a number/);
});

test('HC61-5: values recorded while no sheet is attached say they are not saved yet', async () => {
  const log = createEntryLog({ id: (() => { let n = 0; return () => 'hc61-d-' + (++n); })() });
  const plan = planImport(twoPerRow(2), { now });
  const r = await importEntries(log, plan.entries);
  assert.deepEqual([r.made.length, r.saved, r.unsaved, r.attached], [4, 0, 4, false]);
  assert.match(importSummary(r, { live: true }), /^Recorded 4 values in this page only: they are not saved yet, because Google Drive is not connected\./);
  assert.doesNotMatch(importSummary(r, { live: true }), /saved, encrypted, in your Drive/);
});

test('HC61-4: carried entries not sent when an append fails part way are queued, and Retry sends them to the new spreadsheet', async () => {
  let n = 0;
  const id = () => 'hc61-e-' + (++n);
  const sheets = { old: [], fresh: [] };
  let current = 'old', changed = false, failNext = 0;
  const sheet = {
    list: async () => sheets[current].map(i => JSON.parse(JSON.stringify(i))),
    append: async items => {
      if (changed) throw Object.assign(new Error('Set up again elsewhere.'), { code: 'sheet_changed' });
      if (failNext && --failNext === 0) throw Object.assign(new Error('The network is not reachable.'), { code: 'network' });
      sheets[current].push(...items.map(i => JSON.parse(JSON.stringify(i))));
      return { created: items.length };
    },
    reopen: async () => { changed = false; current = 'fresh'; },
    former: async () => ({ items: sheets.old.map(i => JSON.parse(JSON.stringify(i))), unreadable: 0 }),
  };
  const log = createEntryLog({ id, debounceMs: 60000 });
  log.attach(sheet);
  const plan = planImport(twoPerRow(600), { now });
  log.recordMany(plan.entries);
  while (log.pending) { await log.flush(); await log.settle(); }
  assert.equal(sheets.old.length, 1200);
  // Another device sets the spreadsheet up again; this tab records one more value. Its flush follows the pointer and
  // carries 1200 + 1 rows in three appends: the second fails.
  changed = true;
  failNext = 2;
  log.record({ kind: 'measure', target: 'weight_kg', value: 70, source: 'import', observedAt: '2026-12-01T12:00:00.000Z' });
  await log.flush(); await log.settle();
  assert.equal(log.status.state, 'error');
  assert.equal(sheets.fresh.length, MAX_APPEND, 'the first append reached the new spreadsheet');
  assert.equal(log.pending, 1201 - MAX_APPEND, 'every row not sent is queued: 700 carried and the new one');
  assert.equal(log.list().length, 1201, 'each entry listed once');
  await log.retry(); await log.settle();
  while (log.pending && log.status.state !== 'error') { await log.flush(); await log.settle(); }
  assert.equal(log.status.state, 'saved');
  const ids = sheets.fresh.map(i => i.id);
  assert.equal(ids.length, 1201);
  assert.equal(new Set(ids).size, 1201, 'no row twice');
  assert.deepEqual(new Set(ids), new Set(sheets.old.map(i => i.id).concat(log.list().at(-1).id)));
  assert.equal(log.list().length, 1201);
});

// A small DOM: controls and text only.
class El {
  children = []; attributes = new Map(); handlers = new Map(); value = '';
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  setAttribute(k, v) { this.attributes.set(k, String(v)); if (['id', 'type'].includes(k)) this[k] = String(v); }
  get textContent() { return this.children.map(c => c?.textContent ?? c).join(''); }
  set textContent(v) { this.children = [String(v)]; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  all() { return [this, ...this.children.flatMap(c => (c instanceof El ? c.all() : []))]; }
}
function h(tag, attrs = {}, ...kids) {
  const el = new El(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.handlers.set(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}

test('HC61-3: the import waits until the change log is read: the reason and a Retry, then the file is read', async () => {
  let n = 0;
  const log = createEntryLog({ id: () => 'hc61-f-' + (++n), debounceMs: 60000 });
  log.attach(memorySheet({ delayMs: 0 }));
  let loaded = false, reads = 0;
  const prepare = async () => {
    if (!loaded) throw new ImportRefused('Your change log could not be read, so values already in it could not be left out and might be imported twice. Nothing has been imported. Use Retry to read it again.');
  };
  const panel = importPanel({}, h, { log, live: true, prepare, readFile: async () => { reads++; return twoPerRow(3); } });
  const input = panel.all().find(e => e.id === 'import-file');
  input.files = [{ name: 'fictional.csv', size: 100 }];
  await input.handlers.get('change')();
  assert.match(panel.textContent, /Your change log could not be read[^]*Nothing has been imported\. Use Retry/);
  assert.equal(reads, 0, 'the file is not read');
  const retry = () => panel.all().find(e => e.tagName === 'BUTTON' && e.textContent === 'Retry');
  assert.ok(retry());
  assert.ok(!panel.all().some(e => e.tagName === 'BUTTON' && /^Import /.test(e.textContent)));
  // Retry while still failing: the same reason. Then the log loads, and Retry reads the file.
  await retry().handlers.get('click')();
  assert.equal(reads, 0);
  loaded = true;
  await retry().handlers.get('click')();
  assert.equal(reads, 1);
  assert.match(panel.textContent, /6 values to import from 3 rows\./);
  // Any other failure to prepare: plain words, and a Retry.
  const other = importPanel({}, h, { log, live: true, prepare: async () => { throw new Error('quota'); }, readFile: async () => '' });
  const input2 = other.all().find(e => e.id === 'import-file');
  input2.files = [{ name: 'fictional.csv', size: 100 }];
  await input2.handlers.get('change')();
  assert.match(other.textContent, /Your saved data could not be read, so nothing can be imported yet\. Nothing has been imported\. Use Retry/);
  assert.doesNotMatch(other.textContent, /quota/);
});
