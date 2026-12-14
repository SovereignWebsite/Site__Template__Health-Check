// patches/v0.5.1: the v0.5-release visit.mjs plus only the Checking your sign-in hunk, for sites staying on API v0.5.
// Checks the sha256 values its README gives, that the diff touches only the resume region, and runs the patched page
// against the v0.5-era page files (from git: commit 23cc418) with API v0.5 (still in this tree), with the same stubs
// as the template's own tests (tests/visit.test.mjs, Checking your sign-in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installDeviceStorage } from './helpers.mjs';
import { createRehearsal } from '../site/api/v0/v0.5/rehearsal.mjs';
import { SIGNED_IN_FLAG } from '../site/api/v0/v0.5/device.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIR = join(ROOT, 'patches/v0.5.1');
const BASE_COMMIT = '23cc41806d3ef921d8466c9d8a3bfaf155e9967a';
const sha256 = b => createHash('sha256').update(b).digest('hex');
const readme = readFileSync(join(DIR, 'README.md'), 'utf8');
const patched = readFileSync(join(DIR, 'visit.mjs'));
const diff = readFileSync(join(DIR, 'visit.diff'), 'utf8');
const shaIn = label => {
  const row = readme.split('\n').find(line => line.startsWith('| ' + label));
  assert.ok(row, 'README row ' + label);
  return /`([0-9a-f]{64})`/.exec(row)[1];
};
// The base file from git, or null where this clone does not hold that commit (a shallow clone, or no git).
function git(args) {
  try { return execFileSync('git', args, { cwd: ROOT, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}
const base = git(['show', BASE_COMMIT + ':site/js/visit.mjs']);
const noBase = base ? false : 'commit ' + BASE_COMMIT + ' is not in this clone (fetch the full history)';
const START = '  let resumed = false;\n';
const END = '  // One consent (Dinis, 13 Dec 2026: "let\'s just ask what is needed once")';

test('v0.5.1 patch: the README gives the sha256 of the patched file and of the v0.5-release base', { skip: noBase }, () => {
  assert.equal(shaIn('patched'), sha256(patched));
  assert.equal(shaIn('base'), sha256(base));
  assert.notEqual(shaIn('base'), shaIn('patched'));
  assert.match(readme, new RegExp(BASE_COMMIT));
  assert.ok(!(readme + patched + diff).includes(String.fromCharCode(0x2014)), 'no em dashes');
});

test('v0.5.1 patch: the diff is one hunk in the resume region, and everything else is the v0.5 file byte for byte', { skip: noBase }, () => {
  const b = base.toString('utf8'), p = patched.toString('utf8');
  const [bs, be, ps, pe] = [b.indexOf(START), b.indexOf(END), p.indexOf(START), p.indexOf(END)];
  assert.ok(bs > 0 && be > bs && ps >= bs && pe > ps);
  assert.equal(p.slice(0, bs), b.slice(0, bs), 'the same up to the region');
  assert.equal(p.slice(pe), b.slice(be), 'the same from signIn() on');
  // The committed diff: one hunk, its changed lines all inside the region of the base and of the patched file.
  const hunks = [...diff.matchAll(/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/gm)];
  assert.equal(hunks.length, 1, 'one hunk');
  const lineOf = (text, at) => text.slice(0, at).split('\n').length;
  const region = { base: [lineOf(b, bs), lineOf(b, be)], patched: [lineOf(p, bs), lineOf(p, pe)] };
  let bl = Number(hunks[0][1]), pl = Number(hunks[0][3]);
  for (const line of diff.slice(hunks[0].index).split('\n').slice(1)) {
    if (line.startsWith('-')) { assert.ok(bl >= region.base[0] && bl < region.base[1], 'removed line ' + bl); bl++; }
    else if (line.startsWith('+')) { assert.ok(pl >= region.patched[0] && pl < region.patched[1], 'added line ' + pl); pl++; }
    else if (line.startsWith(' ')) { bl++; pl++; }
  }
  // And it is what diff -u gives today, where diff is installed.
  const tmp = mkdtempSync(join(tmpdir(), 'patch-v051-'));
  try {
    writeFileSync(join(tmp, 'base.mjs'), base);
    let fresh = null;
    try { execFileSync('diff', ['-u', '--label', 'a/js/visit.mjs', '--label', 'b/js/visit.mjs', join(tmp, 'base.mjs'), join(DIR, 'visit.mjs')]); }
    catch (err) { if (err.status === 1) fresh = err.stdout.toString(); }
    if (fresh !== null) assert.equal(diff, fresh);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  // What the hunk says: the page shows Checking your sign-in, bounds resume() at 8 s and clears the timer.
  const hunk = diff.slice(hunks[0].index);
  assert.match(hunk, /^\+.*Checking your sign-in in this browser\. This takes a few seconds\./m);
  assert.match(hunk, /^\+  const RESUME_SECONDS = 8;/m);
  assert.match(hunk, /^\+.*Promise\.race\(\[asked, late\]\).*clearTimeout\(timer\)/m);
  assert.match(hunk, /^-    login\(\);\n/m, 'login() is no longer drawn first');
});

// Run the patched page: the v0.5-release page files from git, the patched visit.mjs over its own, and API v0.5 from
// this tree, with api.mjs pinned to it (as a family site on v0.5 has it).
let page = null;
async function patchedPage() {
  if (page) return page;
  const tmp = mkdtempSync(join(tmpdir(), 'patch-v051-site-'));
  process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
  const files = git(['ls-tree', '-r', '--name-only', BASE_COMMIT, 'site/js']).toString().trim().split('\n');
  for (const file of files) {
    mkdirSync(dirname(join(tmp, file)), { recursive: true });
    writeFileSync(join(tmp, file), git(['show', BASE_COMMIT + ':' + file]));
  }
  const api = join(tmp, 'site/js/api.mjs');
  writeFileSync(api, readFileSync(api, 'utf8').replaceAll('../api/latest/', '../api/v0/v0.5/'));
  cpSync(join(ROOT, 'site/api/v0/v0.5'), join(tmp, 'site/api/v0/v0.5'), { recursive: true });
  writeFileSync(join(tmp, 'site/js/visit.mjs'), patched);
  assert.equal(sha256(readFileSync(join(tmp, 'site/js/visit.mjs'))), shaIn('patched'));
  const at = f => pathToFileURL(join(tmp, f)).href;
  const [visit, config] = await Promise.all([import(at('site/js/visit.mjs')), import(at('site/js/visit-config.mjs'))]);
  const questions = JSON.parse(readFileSync(join(ROOT, 'site/api/v0/v0.5/data/questions.json'), 'utf8')).questions;
  page = { ...visit, ...config, questions };
  return page;
}

// The small DOM of tests/visit.test.mjs: controls and events only.
class Element {
  children = [];
  attributes = new Map();
  handlers = new Map();
  disabled = false;
  value = '';
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  setAttribute(key, value) {
    this.attributes.set(key, String(value));
    if (['type', 'value', 'name', 'id'].includes(key)) this[key] = String(value);
    if (['checked', 'disabled', 'hidden', 'inert'].includes(key)) this[key] = true;
  }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(String(value)); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  focus() {}
  addEventListener(type, fn) { this.handlers.set(type, fn); }
  emit(type) { return this.handlers.get(type)?.({ target: this, currentTarget: this }); }
  controls() {
    if (this.hidden || this.inert) return [];
    return [this, ...this.children.flatMap(child => child instanceof Element ? child.controls() : [])];
  }
}
async function open(t) {
  const { mountVisit, visitLogs, questions, liveOrigin } = await patchedPage();
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  const win = { handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } };
  const doc = { location: { origin: liveOrigin, search: '' }, getElementById: id => boxes[id], createElement: tag => new Element(tag),
    createElementNS: (ns, tag) => new Element(tag), defaultView: win };
  t.after(async () => { const log = visitLogs.get(doc); if (log) { await log.flush(); await log.settle(); } });
  const mounted = mountVisit(doc, questions, true);
  const name = e => !(e instanceof Element) ? String(e) : e.attributes.get('aria-label') || e.children.map(name).join('').trim();
  const buttons = () => Object.values(boxes).flatMap(box => box.controls()).filter(e => e.tagName === 'BUTTON');
  const find = label => buttons().find(b => name(b) === label);
  const click = async label => { const b = find(label); assert.ok(b, 'Missing ' + label); await b.emit('click'); };
  return { ...boxes, mounted, find, click };
}
// Google, as tests/visit.test.mjs mockGoogle: the rehearsal's token client and Drive, automatic sign-in refused, and
// `state.userinfo` a promise every userinfo request waits for first.
async function google(t) {
  const { driveClientId } = await patchedPage();
  const sim = createRehearsal(), state = { userinfo: null }, ids = { prompt: 0 };
  const prior = globalThis.google;
  t.after(() => { if (prior) globalThis.google = prior; else delete globalThis.google; });
  globalThis.google = { accounts: {
    id: { initialize(config) { this.config = config; }, cancel() {}, disableAutoSelect() {},
      prompt(listener) { ids.prompt++; return listener({ isSkippedMoment: () => true, isDismissedMoment: () => false }); } },
    oauth2: {
      revoke(token, done) { sim.driveEnv.gis.revoke(token, done); },
      initTokenClient(options) {
        assert.ok([driveClientId, sim.driveClientId].includes(options.client_id));
        return sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
      },
    } } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (state.userinfo && /userinfo/.test(url)) await state.userinfo;
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') url = 'https://www.googleapis.com/oauth2/v3/userinfo';
    if (url.endsWith('/oauth2/v3/userinfo')) {
      return sim.driveEnv.fetch(url, init).then(async res => res.ok ? Response.json({ ...(await res.json()), email_verified: true }) : res);
    }
    return sim.driveEnv.fetch(url, init);
  });
  return { state, ids };
}
const SIGN_IN_CARD = /Sign in with Google|Continue as before/;
async function until(check, what) {
  for (let i = 0; i < 2000; i++) { if (check()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.fail('Timed out waiting for ' + what);
}
async function keptSignIn(t) {
  const device = installDeviceStorage(t);
  const g = await google(t);
  const first = await open(t);
  await first.mounted;
  await first.click('Sign in with Google');
  const { driveClientId } = await patchedPage();
  assert.ok(device.items.has(SIGNED_IN_FLAG) && device.items.has('g17.device.v1.' + driveClientId));
  return { device, ...g };
}
const run = { skip: noBase };

test('v0.5.1 patch, run on API v0.5: with the flag and a slow Google, no sign-in card until the kept sign-in answers', run, async t => {
  const { state } = await keptSignIn(t);
  let answer;
  state.userinfo = new Promise(resolve => { answer = resolve; });
  const ui = await open(t);
  await until(() => /Checking for a session/.test(ui.status.textContent), 'the resume step');
  assert.match(ui.screen.textContent, /Checking your sign-in in this browser\. This takes a few seconds\./);
  assert.match(ui.screen.textContent, /Use sample data/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  answer();
  await ui.mounted;
  assert.match(ui.session.textContent, /Signed in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
});

test('v0.5.1 patch, run on API v0.5: with the flag, nothing kept and the silent sign-in refused, the sign-in card appears', run, async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids } = await google(t);
  const ui = await open(t);
  await until(() => ui.screen.children.length, 'the first screen');
  assert.match(ui.screen.textContent, /Checking your sign-in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  await ui.mounted;
  assert.equal(ids.prompt, 1);
  assert.ok(ui.find('Continue as before'));
  assert.equal(ui.session.textContent, '');
});

test('v0.5.1 patch, run on API v0.5: with no flag the sign-in card is drawn at once', run, async t => {
  installDeviceStorage(t);
  const { ids } = await google(t);
  const ui = await open(t);
  await until(() => ui.screen.children.length, 'the first screen');
  assert.match(ui.screen.textContent, /Sign in with Google/);
  assert.doesNotMatch(ui.screen.textContent, /Checking your sign-in/);
  await ui.mounted;
  assert.equal(ids.prompt, 0);
});

test('v0.5.1 patch, run on API v0.5: no answer in 8 seconds gives the sign-in card; the late answer signs nobody in', run, async t => {
  const { state, ids } = await keptSignIn(t);
  const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  const held = new Map(), cleared = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    if (ms !== 8000) return realSet(fn, ms, ...args);
    const id = { held: held.size + 1 };
    held.set(id, fn);
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => {
    if (id && typeof id === 'object' && 'held' in id) { cleared.push(id.held); held.delete(id); return; }
    return realClear(id);
  });
  let answer;
  state.userinfo = new Promise(resolve => { answer = resolve; });
  const ui = await open(t);
  await until(() => held.size === 1, 'the 8 second bound');
  assert.match(ui.screen.textContent, /Checking your sign-in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  const fns = [...held.values()];
  for (const fn of fns) fn();
  await ui.mounted;
  assert.deepEqual(cleared, [1], 'the bound is cleared once');
  assert.equal(ids.prompt, 1, 'then the silent sign-in, refused here');
  assert.ok(ui.find('Continue as before'));
  state.userinfo = null;
  answer();
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.session.textContent, '', 'a late answer signs nobody in');
  assert.ok(ui.find('Continue as before'));
});
