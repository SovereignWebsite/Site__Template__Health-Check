// data/storage.json (v0.5): the published list of what the API writes in live mode. Every name storeFiles(prefix)
// returns must be listed, so a new app data file cannot be added without being listed here too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { storeFiles, sheetFile, answersTitle, painsTitle, sheetTitle, ANSWERS_TITLE, PAIN_TITLE } from '../site/api/latest/store.mjs';
import { ENTRY_SHEET } from '../site/api/latest/entry-log.mjs';
import { DEVICE_KEYS_DATABASE } from '../site/api/latest/device-key.mjs';
import { TAB_KEYS_DATABASE, DEVICE_SIGN_IN_PREFIX, SIGNED_IN_FLAG } from '../site/api/latest/device.mjs';

const doc = JSON.parse(readFileSync(new URL('../site/api/latest/data/storage.json', import.meta.url), 'utf8'));
const fill = (name, prefix) => name.replaceAll('<prefix>', prefix);

test('storage.json lists every name storeFiles(prefix) returns, under its key, for any prefix', () => {
  assert.equal(doc.kind, 'health-check/storage/v1');
  for (const prefix of ['health-check', 'mykneescore', 'a1-b2']) {
    const files = storeFiles(prefix);
    for (const [key, name] of Object.entries(files)) {
      const listed = doc.files.filter(f => f.storeFiles === key);
      assert.equal(listed.length, 1, `${key} listed once`);
      assert.equal(fill(listed[0].name, prefix), name, key);
      assert.equal(listed[0].where, 'app data');
      assert.equal(listed[0].kind, 'app data file');
    }
    for (const f of doc.files.filter(x => x.storeFiles)) assert.ok(Object.hasOwn(files, f.storeFiles), `${f.storeFiles} is a storeFiles key`);
    assert.ok(doc.files.some(f => fill(f.name, prefix) === sheetFile(ENTRY_SHEET, prefix)), 'the change log pointer');
  }
});

test('storage.json: every entry says where, what kind, clear or sealed, about answers, when and what turns it on', () => {
  const kinds = { 'app data': ['app data file'], 'My Drive': ['spreadsheet', 'drive file'], 'this browser': ['browser database', 'browser storage'] };
  for (const f of doc.files) {
    assert.ok(Object.hasOwn(kinds, f.where) && kinds[f.where].includes(f.kind), `${f.name}: ${f.where} / ${f.kind}`);
    assert.ok(['clear', 'sealed', 'clear and sealed'].includes(f.contents), f.name);
    assert.ok(['never', 'encrypted', 'clear'].includes(f.answers), f.name);
    assert.ok(['first save', 'first connection', "on a person's action", 'on opening a page'].includes(f.created), f.name);
    for (const k of ['holds', 'turnedOnBy']) assert.ok(typeof f[k] === 'string' && f[k].length > 10, `${f.name}: ${k}`);
  }
  const grants = doc.files.find(f => f.storeFiles === 'grants');
  assert.match(grants.turnedOnBy, /Created only with config\.agentAccess true \(default false\)/);
  assert.match(grants.turnedOnBy, /Read and revocable when off/);
});

// Review HC68-4: the browser's store names come from the code, not from a hand-picked list. Every key a source file
// reads or writes in localStorage or sessionStorage, and every IndexedDB database it opens, is found by reading the
// source; each must be listed under "this browser", and each listed entry must be one of them.
const src = (path) => readFileSync(new URL('../site/' + path, import.meta.url), 'utf8');
const noComments = (text) => text.replace(/^\s*\/\/.*$/gm, '');
// Only what is read or written (getItem, setItem, an IndexedDB open): device.mjs also removes what earlier versions
// kept, which this version never writes. The literal start of a key: a quoted literal, or a constant (const NAME = '...' or `...${), followed to its literal part.
function keyNames(text) {
  const names = new Set();
  // A constant, or a parameter whose default is a constant (name = DEVICE_KEYS_DATABASE), followed to its literal.
  const constant = (id, depth = 0) => {
    const m = text.match(new RegExp('\\b' + id + "\\s*=\\s*(['`])([^'`$]*)"));
    if (m) return m[2];
    const alias = depth < 2 && text.match(new RegExp('\\b' + id + '\\s*=\\s*([A-Z_][A-Z0-9_]+)\\b'));
    return alias ? constant(alias[1], depth + 1) : null;
  };
  for (const m of text.matchAll(/\.(?:getItem|setItem)\(\s*(?:'([^']+)'|([A-Za-z_$][\w$]*))/g)) {
    const name = m[1] ?? constant(m[2]);
    assert.ok(name, `a storage key the test can read: ${m[0]}`);
    names.add(name);
  }
  for (const m of text.matchAll(/\.open\(\s*(?:'([^']+)'|([A-Za-z_$][\w$]*))\s*,\s*\d/g)) names.add(m[1] ?? constant(m[2]));
  return names;
}
const API = 'api/latest/';
const BROWSER_SOURCES = [
  API + 'device-key.mjs', API + 'device.mjs', API + 'g17/v0.10.0/tabseal.mjs',
  ...readdirSync(new URL('../site/js/', import.meta.url)).filter(f => f.endsWith('.mjs')).map(f => 'js/' + f),
];

test('storage.json: every browser key and database the code uses is listed, and nothing else (review HC68-4)', () => {
  const found = new Map(); // name -> source file
  for (const file of BROWSER_SOURCES) for (const n of keyNames(noComments(src(file)))) found.set(n, file);
  // G17's kept sign-in: token.mjs names it in one expression (persist 'device', the only persist the store asks for).
  const token = noComments(src(API + 'g17/v0.10.0/token.mjs'));
  const device = token.match(/persist === 'device' \? `([^`$]+)\$\{clientId\}`/);
  assert.ok(device, "G17's persist 'device' key");
  found.set(device[1], API + 'g17/v0.10.0/token.mjs');
  const store = noComments(src(API + 'store.mjs'));
  assert.match(store, /persist: 'device'/);
  assert.doesNotMatch(store, /persist: 'tab'|remember:/, "the store never asks G17 for 'tab' or remember, so their keys are never written");
  // The constants the API exports agree with what the code was read to use.
  for (const n of [DEVICE_KEYS_DATABASE, TAB_KEYS_DATABASE, DEVICE_SIGN_IN_PREFIX, SIGNED_IN_FLAG]) assert.ok(found.has(n), n);
  // The page keys the review named are among them.
  for (const n of ['health.layout.v1', 'health.balance.v1', 'hc.view.', 'health.mapping.v1']) assert.ok(found.has(n), n);
  const browser = doc.files.filter(f => f.where === 'this browser');
  const quoted = (f) => f.name.match(/"([^"]+)"/)[1].replace(/<[^>]+>$/, '');
  const listed = new Set(browser.map(quoted));
  for (const [n, file] of found) assert.ok(listed.has(n), `${n} (from ${file}) is listed under "this browser"`);
  for (const n of listed) assert.ok(found.has(n), `${n} is listed and the code uses it`);
  // Each says which file writes it; a page's own key says what it holds and that no health value is in it.
  for (const f of browser) {
    assert.ok(typeof f.by === 'string' && existsSync(new URL('../site/' + f.by, import.meta.url)), `${f.name}: by ${f.by}`);
    assert.equal(found.get(quoted(f)), f.by, `${f.name} is written by ${f.by}`);
    if (f.by.startsWith('js/')) assert.match(f.holds, /[Nn]ever (a|an) [^.]*(health value|answer)/, f.name);
  }
  // The token in the kept sign-in is sent to Google's API hosts as the bearer token: said precisely, not "never sent".
  assert.match(doc.where['this browser'], /sent to Google's API hosts .* as the bearer token/);
  assert.match(browser.find(f => f.name.includes(device[1])).holds, /bearer token/);
});

// Review HC68-4: the spreadsheet titles listed are the store's own title functions, for the defaults and a site's config.
test("storage.json: the spreadsheet titles are the store's title functions", () => {
  const sheets = doc.files.filter(f => f.kind === 'spreadsheet').map(f => f.name);
  const defaultOf = (start) => {
    const name = sheets.find(n => n.startsWith(start));
    assert.ok(name, start);
    return name.match(/\(default "([^"]+)"\)/)?.[1];
  };
  assert.equal(defaultOf('<config.spreadsheetTitle>'), answersTitle({}));
  assert.equal(answersTitle({}), ANSWERS_TITLE);
  assert.equal(defaultOf('<config.painTitle>'), painsTitle({}));
  assert.equal(painsTitle({}), PAIN_TITLE);
  assert.equal(defaultOf('<config.productName> ' + ENTRY_SHEET), sheetTitle(ENTRY_SHEET, undefined, {}));
  const site = { spreadsheetTitle: 'Knee scores', painTitle: 'Knee pains', productName: 'Knee check' };
  assert.equal(answersTitle(site), 'Knee scores');
  assert.equal(painsTitle(site), 'Knee pains');
  const fill = (n, name) => n.split(' (default')[0].replace('<config.productName>', site.productName).replace('<name>', name);
  assert.equal(fill(sheets.find(n => n.startsWith('<config.productName> ' + ENTRY_SHEET)), ENTRY_SHEET), sheetTitle(ENTRY_SHEET, undefined, site));
  assert.equal(fill(sheets.find(n => n.startsWith('<config.productName> <name>')), 'sleep').split(',')[0], sheetTitle('sleep', undefined, site));
  // The store uses them: no title of its own beside them.
  const store = noComments(src(API + 'store.mjs'));
  assert.match(store, /this\.#sheets\.create\(answersTitle\(this\.config\)/);
  assert.match(store, /this\.painTitle = painsTitle\(config\)/);
});

test('the API page and the guide link the list', () => {
  assert.match(readFileSync(new URL('../site/api/index.html', import.meta.url), 'utf8'), /href="latest\/data\/storage\.json"/);
  const guide = readFileSync(new URL('../docs/api-guide.md', import.meta.url), 'utf8');
  assert.match(guide, /^## What the API writes in your Drive$/m);
  for (const f of doc.files.filter(x => x.storeFiles)) assert.ok(guide.includes('`' + f.name + '`'), `the guide names ${f.name}`);
});
