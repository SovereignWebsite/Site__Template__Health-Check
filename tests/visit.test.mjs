import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { driveClientId, liveOrigin } from '../site/js/visit-config.mjs';
import { questions, installDeviceStorage, readJSON } from './helpers.mjs';
import { SIGNED_IN_FLAG } from '../site/api/latest/device.mjs';
import { mountVisit, visitLogs, visitQuestions, TIMELINE_PAGES } from '../site/js/visit.mjs';
import { safeText, TIMELINE_KEY, OFF_KEY } from '../site/js/timeline-recorder.mjs';
import { sections } from '../site/api/latest/questionnaire.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createUserKey } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { ENTRY_SHEET, ENTRY_QUESTIONS } from '../site/api/latest/entry-log.mjs';
import { formatValue } from '../site/api/latest/results.mjs';
import { getConfig, configure } from '../site/api/latest/site-config.mjs';
import { memoryDeviceStore } from '../site/api/latest/device-key.mjs';
import { createAgentKey } from '../site/api/latest/agent-grants.mjs';
import { decodePayload, fromHash, AREA_MAP } from '../site/api/latest/doctor-link.mjs';
// What sign-in asks for, in one consent (Dinis, 13 Dec 2026): who you are, drive.appdata and drive.file.
const ONE_CONSENT = 'openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';

// Exercise the page controller with its real stores and the in-memory Google rehearsal.
// This small DOM models controls and events only. Layout needs a separate browser check.
class Element {
  children = [];
  attributes = new Map();
  handlers = new Map();
  disabled = false;
  checked = false;
  value = '';
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  setAttribute(key, value) {
    this.attributes.set(key, String(value));
    if (['type', 'value', 'name', 'id'].includes(key)) this[key] = String(value);
    if (['checked', 'disabled', 'hidden', 'inert'].includes(key)) this[key] = true;
  }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(value) { this.replaceChildren(String(value)); }
  append(...children) {
    this.children.push(...children);
    if (this.tagName === 'TEXTAREA') this.value = this.textContent;
  }
  replaceChildren(...children) { this.children = children; }
  focus() {}
  addEventListener(type, fn) {
    assert.ok(!this.handlers.has(type), 'Duplicate listener on a test control');
    this.handlers.set(type, fn);
  }
  emit(type) { return this.handlers.get(type)?.({ target: this, currentTarget: this }); }
  controls() {
    if (this.hidden || this.inert) return [];
    return [this, ...this.children.flatMap(child => child instanceof Element ? child.controls() : [])];
  }
}

// hold: return at once, before the page has finished opening (mounted: its promise), to look at it while it waits.
// qs: the questions to mount with (default the template's), e.g. with a text question added (v0.8).
async function visit(t, live = false, origin = liveOrigin, search = '', { hold = false, mark, qs = questions } = {}) {
  if (!live) {
    const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
    t.after(() => assert.equal(network.mock.callCount(), 0));
  }
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  // The window: only the listeners the visit adds (pagehide, beforeunload), so a test can close the tab.
  const win = { handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } };
  const document = { location: { origin, search }, getElementById: id => boxes[id], createElement: tag => new Element(tag),
    createElementNS: (ns, tag) => new Element(tag), defaultView: win };
  // Entries still waiting for the pause are saved before the test ends, not into the next test's stand-in (B14).
  t.after(async () => { const log = visitLogs.get(document); if (log) { await log.flush(); await log.settle(); } });
  const mounted = mountVisit(document, qs, live, ...(mark ? [{ mark }] : []));
  if (!hold) await mounted;
  const controls = () => Object.values(boxes).flatMap(box => box.controls());
  const buttons = () => controls().filter(e => e.tagName === 'BUTTON');
  function name(e) {
    if (!(e instanceof Element)) return String(e);
    if (e.attributes.get('aria-hidden') === 'true') return '';
    return e.attributes.get('aria-label') || e.children.map(name).join('').trim();
  }
  const find = label => buttons().find(b => typeof label === 'string' ? name(b) === label : label.test(name(b)));
  function button(label) {
    const result = find(label);
    assert.ok(result, 'Missing ' + label + '. Visible buttons: ' + buttons().map(name).join(', ') + '. ' + boxes.status.textContent);
    return result;
  }
  async function click(label) {
    const b = button(label);
    assert.equal(b.disabled, false, name(b) + ' is disabled');
    assert.ok(b.handlers.has('click'));
    await b.emit('click');
  }
  // A tap as Safari sees it: state.inClick is true only while the click handler runs synchronously, and false from
  // its first await (the next microtask) on.
  async function tap(label, state) {
    const b = button(label);
    state.inClick = true;
    let pending;
    try { pending = b.emit('click'); } finally { state.inClick = false; }
    await pending;
  }
  function checks() { return boxes.screen.controls().filter(e => e.type === 'checkbox'); }
  function tick(box) {
    assert.ok(box && !box.disabled && !box.checked);
    box.checked = true;
    box.emit('input');
    box.emit('change');
  }
  function enter(value, type = 'text', index = 0) {
    const input = controls().filter(e => e.tagName === 'INPUT' && e.type === type)[index];
    assert.ok(input && !input.attributes.has('readonly'));
    input.value = value;
    input.emit('input');
    input.emit('change'); // a typed value is complete when the field is left (a change event)
  }
  return { ...boxes, doc: document, win, find, button, click, tap, checks, tick, enter, mounted };
}

test('Visit: a blank assessment cannot be saved or shared', async t => {
  const ui = await visit(t);
  await ui.click('Add information');
  await ui.click('Continue');
  assert.match(ui.status.textContent, /Please answer this question/);
  assert.ok(ui.status.textContent.includes(questions[0].text));
  await ui.click('Review');
  assert.match(ui.screen.textContent, /To answer · 18/);
  assert.ok(questions.every(q => ui.screen.controls().some(e => e.tagName === 'INPUT' && e.name === q.id)), 'each question answerable in its row');
  assert.match(ui.screen.textContent, /needs the 18 still unanswered/);
  assert.ok(!ui.find('Save encrypted check'));
  await ui.click('Sharing');
  assert.ok(!ui.find('Choose answers to share'));
  assert.ok(!ui.find('Grant read access'));
});

test('Visit: manually complete all sections, including zero and No', async t => {
  const ui = await visit(t);
  await ui.click('Add information');
  const groups = sections(questions);
  for (const [i, group] of groups.entries()) {
    const fields = ui.screen.controls().filter(e => e.tagName === 'INPUT');
    for (const q of group.questions) {
      const options = fields.filter(e => e.name === q.id);
      assert.ok(options.length, q.text);
      if (q.type === 'number') {
        options[0].value = String(q.min);
        options[0].emit('input');
      } else {
        ui.tick(q.type === 'boolean' ? options.find(e => e.value === 'false') : options[0]);
      }
    }
    await ui.click(i < groups.length - 1 ? 'Continue' : 'Review answers');
  }
  assert.ok(ui.button('Save encrypted check'));
  assert.match(ui.screen.textContent, /All answers current\. Save a check to share these updates\./, 'T-18: nothing asked, but no check holds these answers yet');
  assert.match(ui.screen.textContent, /Your answers · 18/);
  assert.match(ui.screen.textContent, /0 hours/);
  const yesNo = questions.find(q => q.type === 'boolean').text;
  assert.match(ui.screen.textContent, new RegExp(yesNo.replace(/[?.()]/g, '\\$&') + 'Latest · [^]{0,40}?No'));
});

// Round 1, R1-03: the homepage card says "8 checks" (24 Oct to 12 Dec) but the example opened with the last three.
test('Example: opens with the same eight fictional checks the homepage card draws', async t => {
  const { samples } = await import('../site/js/dashboard.mjs');
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=1');
  assert.equal(samples.length, 8);
  for (let n = 1; n <= samples.length; n++) ui.button('Open check ' + n);
  assert.ok(!ui.find('Open check ' + (samples.length + 1)));
  assert.match(ui.screen.textContent, /8 checks/);
  assert.match(ui.session.textContent, /Example visit/);
  await ui.click('Open check 1');
  const { checkDate } = await import('../site/api/latest/results.mjs');
  assert.ok(ui.screen.textContent.includes('Saved · ' + checkDate(samples[0].savedAt)));
  assert.doesNotMatch(ui.screen.textContent, /\d\d\/\d\d\/\d{4}, \d\d:\d\d:\d\d/, 'no numeric date with seconds (R3-02)');
});

// R5-05: each History row says what the check held, from the answers already read; nothing is written.
test('Example: each History row has a one-line summary of sleep, activity and energy, and saves nothing', async t => {
  const { samples } = await import('../site/js/dashboard.mjs');
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=1');
  const text = ui.screen.textContent;
  for (const { answers: a } of samples)
    assert.ok(text.includes('Sleep ' + a.sleep_hours + ' h · Activity ' + a.exercise_days + ' days a week · Energy ' + a.energy + '/5'));
  const order = [...text.matchAll(/Sleep ([\d.]+) h · Activity \d+ days a week · Energy \d\/5Open check (\d)/g)].map(m => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(order, samples.map((s, i) => [s.answers.sleep_hours, i + 1]).reverse(), 'each summary sits beside its own check');
  // Row details shows the latest row's cells exactly as stored, ciphertext and the ISO time included.
  await ui.click('My data');
  await ui.click('Row details');
  const cells = () => ui.screen.textContent.split('Select a saved row')[1].split('Local copies')[0];
  const stored = cells();
  assert.match(stored, /saved_atClear.*2026-12-12T00:00:00\.000Z/);
  assert.match(stored, /enc2:/);
  await ui.click('History');
  await ui.click('My data');
  await ui.click('Row details');
  assert.equal(cells(), stored, 'stored cells unchanged');
});

// Round 1, R1-09: on a phone the example opened about 550 px down, because focus moved to the first screen at load.
test('Example: the first screen does not take focus at load; a screen the person opens does', async t => {
  const focus = t.mock.method(Element.prototype, 'focus');
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=1');
  const onScreen = () => focus.mock.calls.filter(call => call.this === ui.screen).length;
  assert.match(ui.screen.textContent, /8 checks/);
  assert.equal(onScreen(), 0);
  await ui.click('Open check 1');
  assert.equal(onScreen(), 1);
});

// R6-01: on a phone a check opened from the foot of History kept the scroll position, its heading 474 px above the
// screen, because a focused element already partly in view is not scrolled. A new screen now starts at its heading.
test('Example: a screen opened from below its top scrolls to its start; one in view stays put', async t => {
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=1');
  const focus = t.mock.method(ui.screen, 'focus');
  const scroll = ui.screen.scrollIntoView = t.mock.fn();
  let top = -474;
  ui.screen.getBoundingClientRect = () => ({ top });
  await ui.click('Open check 2');
  assert.deepEqual(focus.mock.calls.at(-1).arguments, [{ preventScroll: true }]);
  assert.deepEqual(scroll.mock.calls.map(c => c.arguments), [[{ block: 'start' }]]);
  top = 120;
  await ui.click('All checks');
  assert.equal(focus.mock.callCount(), 2);
  assert.equal(scroll.mock.callCount(), 1, 'a screen whose top is in view is not moved');
});

test('Visit: save, select one answer, confirm access, inspect the file and revoke', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Choose answers to share');
  assert.equal(ui.checks().length, questions.length + 1, 'Select all, then one per answer');
  assert.ok(ui.checks().every(e => !e.checked));
  assert.match(ui.screen.textContent, /What happens when you share/);
  assert.match(ui.screen.textContent, /The link is not encrypted: anyone who gets it/, "review HC83-1: say plainly the link is readable by whoever has it");
  await ui.click('Preview report');
  assert.match(ui.status.textContent, /Choose one or more answers/);
  assert.ok(!ui.find('Grant read access'));
  ui.tick(ui.checks()[1]);
  await ui.click('Preview report');
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Grant read access');
  assert.match(ui.status.textContent, /Confirm the test address/);
  await ui.click('Sharing');
  assert.ok(!ui.find('Revoke access'));
  await ui.click('Preview report');
  // The review screen's ticks: one check saved, so no history tick; R9-02: this check has no entry for where it
  // hurts, so the ratings tick is not offered either and the words say so. The confirmation tick is the only one.
  assert.deepEqual(ui.checks().map(e => e.checked), [false]);
  assert.doesNotMatch(ui.screen.textContent, /Include your ratings for where it hurts/);
  assert.doesNotMatch(ui.screen.textContent, /Include your history/);
  assert.match(ui.screen.textContent, /link carries your 1 ticked answer from this check .*and nothing about where it hurts; no earlier checks\. Nothing else\./);
  assert.ok(ui.screen.textContent.includes('#d='));
  ui.tick(ui.checks().at(-1));
  await ui.click('Grant read access');
  assert.match(ui.screen.textContent, /link carries your 1 ticked answer from this check .*no earlier checks/);
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Revoke access');
  assert.ok(!ui.find('Revoke access'));
  assert.match(ui.screen.textContent, /The reader can no longer open the report/);
  assert.ok(!ui.screen.textContent.includes(questions[0].text));
});

// Exercise the actual setup and account prompts, intercepting all Google calls locally.
// `silent` records the prompt option of each token request (always none set: no silent sign-in). popupBlocked answers
// the next token request through error_callback, as GIS does when the browser blocks its pop-up.
// `id` adds a stand-in for google.accounts.id (G17 identity): 'success' answers with an ID token signed by a key made
// here (its certs served at Google's certs address), 'reject' with a skipped moment; `ids` records the calls. `sub`
// replaces the subject in the userinfo answer, as Google gives the same numeric sub to both.
const ID_SUB = '1100000000000000001';
const PHOTO = 'https://lh3.googleusercontent.com/a/synthetic-photo=s96-c';
function mockGoogle(t, { picture = null, id = null, sub = null } = {}) {
  const sim = createRehearsal(), prompts = [], writes = [], urls = [], silent = [], revoked = [];
  // Safari: `inClick` is true only while a click handler runs synchronously (tap()); with `safari` set, a token
  // request made after that (after any await) is blocked, as WebKit blocks window.open without the tap's activation.
  // `requests` records inClick at each requestAccessToken. `closed` answers the next request as a closed window,
  // `declineDrive` as a consent with Drive unticked.
  // `userinfo`: a promise every userinfo request waits for first (a slow Google, for the kept sign-in at page load).
  const state = { popupBlocked: false, safari: false, inClick: false, requests: [], closed: false, declineDrive: false, userinfo: null };
  const ids = { initialize: [], prompt: 0, disableAutoSelect: 0 };
  const prior = globalThis.google;
  t.after(() => { if (prior) globalThis.google = prior; else delete globalThis.google; });
  const keyPair = id && crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  async function idToken(nonce) {
    const now = Math.floor(Date.now() / 1000);
    const head = enc({ alg: 'RS256', typ: 'JWT', kid: 'k1' });
    const body = enc({ iss: 'https://accounts.google.com', aud: driveClientId, azp: driveClientId, sub: ID_SUB,
      email: 'patient@example.org', email_verified: true, name: 'Test Person', picture: PHOTO, iat: now - 5, exp: now + 3600, nonce });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', (await keyPair).privateKey, Buffer.from(head + '.' + body));
    return head + '.' + body + '.' + Buffer.from(sig).toString('base64url');
  }
  const accountsId = {
    initialize(config) { ids.initialize.push(config); this.config = config; },
    async prompt(listener) {
      ids.prompt++;
      if (id === 'success') return this.config.callback({ credential: await idToken(this.config.nonce), select_by: 'auto' });
      return listener({ isSkippedMoment: () => true, isDismissedMoment: () => false });
    },
    cancel() {},
    disableAutoSelect() { ids.disableAutoSelect++; },
  };
  globalThis.google = { accounts: { ...(id ? { id: accountsId } : {}), oauth2: {
    revoke(token, done) { revoked.push(token); sim.driveEnv.gis.revoke(token, done); },
    initTokenClient(options) {
      prompts.push(options.scope);
      silent.push(options.prompt ?? null);
      assert.ok([driveClientId, sim.driveClientId].includes(options.client_id));
      const client = sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
      return { requestAccessToken: (...a) => {
        state.requests.push(state.inClick);
        if (state.popupBlocked || (state.safari && !state.inClick)) {
          state.popupBlocked = false;
          return options.error_callback({ type: 'popup_failed_to_open' });
        }
        if (state.closed) { state.closed = false; return options.error_callback({ type: 'popup_closed' }); }
        if (state.declineDrive) {
          state.declineDrive = false;
          return options.callback({ access_token: 'drive-unticked', expires_in: 3600, scope: 'openid email profile' });
        }
        return client.requestAccessToken(...a);
      } };
    },
  } } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const host = new URL(url).hostname;
    assert.ok(['sheets.googleapis.com', 'www.googleapis.com', 'openidconnect.googleapis.com'].includes(host));
    if (init.method === 'POST') writes.push(host);
    urls.push(url);
    if (id && url === 'https://www.googleapis.com/oauth2/v3/certs') {
      assert.equal(init.credentials, 'omit');
      const jwk = await crypto.subtle.exportKey('jwk', (await keyPair).publicKey);
      return Response.json({ keys: [{ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'k1', n: jwk.n, e: jwk.e }] });
    }
    // Google's userinfo says whether the email address is verified; the live store (account: 'verified', G17 v0.10.0
    // persist 'device') checks it with each token.
    // G17 checks the account at Google's OpenID userinfo address; the rehearsal answers at the OAuth one, the same answer.
    if (state.userinfo && /userinfo/.test(url)) await state.userinfo;
    // `drive`: a promise every Drive app data request waits for first (a slow Drive while the person's data opens).
    if (state.drive && /\/drive\/v3\/files/.test(url)) await state.drive;
    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') url = 'https://www.googleapis.com/oauth2/v3/userinfo';
    if (url.endsWith('/oauth2/v3/userinfo')) {
      return sim.driveEnv.fetch(url, init).then(async res => res.ok ? Response.json({ ...(await res.json()), email_verified: true,
        ...(picture ? { picture } : {}), ...(sub ? { sub } : {}) }) : res);
    }
    return sim.driveEnv.fetch(url, init);
  });
  return { sim, prompts, writes, urls, silent, state, ids, revoked };
}

test('Google: sign-in asks once, from a click, for identity and Drive; History opens with no second consent', async t => {
  const { prompts, writes } = mockGoogle(t);
  const wrong = await visit(t, true, 'https://example.org');
  await wrong.click('Sign in with Google');
  assert.match(wrong.status.textContent, /available only/);
  assert.equal(prompts.length, 0);
  const ui = await visit(t, true);
  assert.equal(prompts.length, 0, 'nothing is requested at page load');
  assert.equal(ui.checks().length, 0, 'no Remember me');
  assert.match(ui.screen.textContent, /shared or public computer/);
  await ui.click('Sign in with Google');
  assert.deepEqual(prompts, [ONE_CONSENT]);
  await ui.click('History');
  assert.equal(prompts.length, 1, 'History asks Google for no second consent');
  assert.match(ui.screen.textContent, /No checks saved/);
  assert.deepEqual(writes, []);
});

test('Google: an account with an older passphrase-wrapped key saves straight away, with no passphrase screen', async t => {
  const { sim } = mockGoogle(t);
  // An account from before passphrases were removed: a wrapped key and one row only that key opens.
  const check = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await check.signIn();
  await check.grantDrive();
  const [{ person, response }] = syntheticUsers(questions, 1, 2026);
  const { key, wrapped } = await createUserKey(person.passphrase, check.keyOwner);
  await check.saveKey(wrapped);
  check.useKey(key);
  await check.saveResponse(response);
  await check.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  assert.doesNotMatch(ui.screen.textContent, /passphrase/i);
  assert.match(ui.screen.textContent, /Your saved check/);
  assert.ok(ui.find('Choose answers to share'));
  await ui.click('All checks');
  assert.match(ui.screen.textContent, /Locked \(older format\)/);
  assert.ok(ui.find('Open check 1'));
  assert.ok(!ui.find('Open check 2'));
  assert.ok(!ui.find('Unlock older checks with your passphrase'));
  // A new data key now sits beside the older wrapped key, which is kept.
  const after = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await after.signIn();
  await after.grantDrive();
  assert.ok(await after.loadDataKey());
  assert.equal((await after.loadKey()).wrappedKey, wrapped.wrappedKey);
  // Remove older checks: a confirmation screen, nothing deleted until the box is ticked, then History has no locked
  // rows and no remove button; the newer check still opens, and the wrapped key is gone.
  await ui.click('Remove older checks');
  assert.match(ui.screen.textContent, /Remove 1 older check saved with a passphrase\? They cannot be opened without it\. This deletes those rows from your Health check spreadsheet and the old passphrase key from your Drive app data\. Your newer checks are not touched\. This cannot be undone here\. For a time, deleted rows can be restored from the spreadsheet's version history in Google Sheets \(File, Version history\), but they will stay locked: the old key is removed with them\./);
  assert.ok(ui.find('Cancel'));
  await ui.click('Remove older checks');
  assert.match(ui.status.textContent, /Tick the box to confirm first/);
  assert.match(ui.screen.textContent, /Remove 1 older check/);
  ui.tick(ui.checks()[0]);
  await ui.click('Remove older checks');
  assert.match(ui.screen.textContent, /Your checks/);
  assert.doesNotMatch(ui.screen.textContent, /Locked \(older format\)/);
  assert.ok(!ui.find('Remove older checks'));
  assert.ok(ui.find('Open check 1'));
  assert.ok(!ui.find('Open check 2'));
  const gone = new GoogleStore({ clientId: sim.driveClientId }, { questions, env: sim.driveEnv });
  await gone.signIn();
  await gone.grantDrive();
  assert.equal(await gone.loadKey(), null);
  gone.useKey(await gone.loadDataKey());
  const left = await gone.listResponses();
  assert.equal(left.length, 1);
  assert.ok(left.every(r => !r.locked.length && r.id !== response.id));
});

test('Configured client: save without a passphrase, reopen in a clean tab straight to history, grant one reader and revoke', async t => {
  const { sim, writes } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  await first.click('Fill with sample answers');
  assert.equal(writes.length, 0);
  await first.click('Save encrypted check');
  assert.doesNotMatch(first.screen.textContent, /recovery phrase|passphrase/i);
  assert.ok(first.find('Choose answers to share'));
  assert.ok(writes.length > 0);
  const count = writes.length;
  await first.click('End session');
  assert.doesNotMatch(first.screen.textContent, /recovery phrase/i);
  await first.click('End and clear');
  assert.ok(first.find('Sign in with Google'));
  const second = await visit(t, true);
  await second.click('Sign in with Google');
  await second.click('History');
  assert.ok(!second.find('Unlock saved checks'));
  await second.click('Open check 1');
  assert.ok(questions.every(q => second.screen.textContent.includes(q.text)));
  assert.equal(writes.length, count);
  await second.click('Choose answers to share');
  // R8-09: no address yet, so Preview report says why beside the button, not only in the status line at the top.
  await second.click('Preview report');
  assert.match(second.screen.textContent, /Enter the test doctor’s email address above/);
  assert.ok(!second.find('Grant read access'));
  second.enter(sim.recipient, 'email');
  await second.click('Preview report');
  assert.doesNotMatch(second.screen.textContent, /Enter the test doctor’s email address/);
  assert.match(second.status.textContent, /Choose one or more answers/);
  second.tick(second.checks()[1]);
  await second.click('Preview report');
  assert.ok(!second.screen.textContent.includes(questions[1].text));
  second.tick(second.checks().at(-1));
  await second.click('Grant read access');
  const link = second.screen.controls().find(e => e.tagName === 'INPUT' && e.attributes.has('readonly')).value;
  const id = new URL(link).pathname.split('/')[3];
  assert.ok(sim.readerCopy(id).includes(questions[0].text));
  assert.ok(!sim.readerCopy(id).includes(questions[1].text));
  await second.click('Copy report link');
  assert.match(second.status.textContent, /Select and copy/);
  await second.click('Revoke access');
  assert.equal(sim.readerCopy(id), null);
  assert.ok(!second.find('Copy report link'));
  await second.click('History');
  assert.ok(second.find('Open check 1'));
  assert.ok(!second.find('Open check 2'));
});

test('My data opens straight after sign-in and can inspect again without saving or repeating consent', async t => {
  const { prompts, writes } = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('My data');
  assert.match(ui.screen.textContent, /No spreadsheet found/);
  await ui.click('Refresh stored data');
  await ui.click('History');
  assert.match(ui.screen.textContent, /No checks saved/);
  await ui.click('My data');
  assert.match(ui.screen.textContent, /No saved rows/);
  assert.equal(prompts.length, 1);
  assert.deepEqual(writes, []);
});

test('My data compares a saved row with its local previews and clears on exit; no automatic formatting', async t => {
  const { prompts, writes, urls } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  const count = writes.length;
  assert.ok(!urls.some(url => url.includes(':batchUpdate')), 'the first save does not format the sheet');
  await first.click('See how it is saved');
  assert.match(first.screen.textContent, /Verified all 18/);
  assert.ok(first.find('Format Google Sheet'));
  await first.click('Row details');
  assert.match(first.screen.textContent, /Preview CSV/);
  await first.click('End session');
  await first.click('End and clear');
  assert.doesNotMatch(first.screen.textContent, /enc2|Preview CSV|Verified all/);
  const next = await visit(t, true);
  await next.click('Sign in with Google');
  await next.click('My data');
  assert.match(next.screen.textContent, /18 encrypted/);
  assert.match(next.screen.textContent, /Open in Google Sheets/);
  await next.click('Open history');
  await next.click('My data');
  await next.click('Row details');
  assert.match(next.screen.textContent, /Preview JSON/);
  assert.equal(prompts.length, 2, 'one consent per sign-in');
  assert.equal(writes.length, count);
});

// A refresh remembers sign-in (Dinis, 13 Dec 2026: "when I refresh the page/site it should remember me"), with a
// button, not a sign-in at load ("Both: button now, silent later", after cl-1.google.dev's review S1).
test('Refresh: after a sign-in, a later visit once the kept sign-in is gone offers Continue as before and asks Google for nothing until the click', async t => {
  const device = installDeviceStorage(t);
  const { prompts, silent, writes } = mockGoogle(t);
  const first = await visit(t, true);
  assert.equal(prompts.length, 0, 'no flag: nothing is requested at page load');
  assert.ok(!first.find('Continue as before'));
  await first.click('Sign in with Google');
  const kept = 'g17.device.v1.' + driveClientId;
  assert.deepEqual([...device.items.keys()].sort(), [kept, SIGNED_IN_FLAG].sort());
  const flag = device.items.get(SIGNED_IN_FLAG);
  assert.match(flag, /^\d+$/, 'a time only: no email, name or token');
  assert.ok(!/@|example|token|simulation/i.test(flag));
  // Later than the token's hour: G17 no longer has a sign-in to take back (within the hour: see Stay signed in).
  device.items.delete(kept);
  device.tab.clear();
  const reload = await visit(t, true);
  assert.equal(prompts.length, 1, 'no sign-in is attempted at load');
  assert.ok(reload.find('Continue as before'));
  assert.ok(!reload.find('Sign in with Google'), 'one primary button');
  assert.match(reload.screen.textContent, /signed in on this browser before/);
  await reload.click('Continue as before');
  assert.deepEqual(prompts, [ONE_CONSENT, ONE_CONSENT]);
  assert.deepEqual(silent, [null, null], 'no prompt none anywhere');
  assert.ok(reload.find('Fill with sample answers'));
  assert.match(reload.session.textContent, /Signed in/);
  assert.deepEqual(writes, [], 'no Drive call until a Drive action');
  await reload.click('End session');
  await reload.click('End and clear');
  assert.deepEqual(device.leftovers(), []);
  assert.ok(reload.find('Sign in with Google'));
  const after = await visit(t, true);
  assert.ok(after.find('Sign in with Google'));
  assert.ok(!after.find('Continue as before'));
  assert.equal(prompts.length, 2);
});

// Stay signed in, in this browser, for the token's hour (Dinis, 13 Dec 2026: sign in once; a refresh must not need a
// tap; 14 Dec 2026: "Keep it in local storage, I think"; config.staySignedIn, G17 v0.10.0 persist 'device'). A new
// visit() on the same device storage is a reload; with the tab's session storage cleared, a browser restart.
test('Stay signed in: a reload or a browser restart is signed in with no tap and no token request, and lands on the data', async t => {
  const device = installDeviceStorage(t);
  const { prompts, ids, writes } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  assert.equal(prompts.length, 1);
  const saved = writes.length;
  assert.ok(device.items.has('g17.device.v1.' + driveClientId), 'kept in this browser\'s local storage');
  device.tab.clear(); // the browser closed and opened again: session storage is gone, local storage stays
  const reload = await visit(t, true);
  assert.deepEqual(prompts, [ONE_CONSENT], 'no token request, so no pop-up, at the reload');
  assert.equal(ids.prompt, 0, 'and no automatic sign-in: the browser\'s own sign-in came first');
  assert.match(reload.session.textContent, /Signed in/);
  assert.match(reload.session.textContent, /patient@example\.org/);
  assert.match(reload.screen.textContent, /What we know about you/, 'the saved check is there at once');
  assert.ok(!reload.find('Continue as before') && !reload.find('Sign in with Google'));
  assert.equal(writes.length, saved, 'nothing written at load');
  await reload.click('End session');
  await reload.click('End and clear');
  assert.ok(!device.items.has('g17.device.v1.' + driveClientId), 'End session removes the g17.device.v1 entry');
  // This device's own key (B2) is its identity, not a sign-in: End session keeps it; only Forget this device removes it.
  // So is what this browser has seen of the signed device list (review HC65-1: revision and removals, public facts).
  assert.deepEqual(device.leftovers(), ['health-check-device-keys/keys/device', 'health-check-device-keys/keys/seen'], 'End session removes the kept sign-in and its key pair');
  const after = await visit(t, true);
  assert.ok(after.find('Sign in with Google'));
  assert.equal(after.session.textContent, '');
  assert.equal(prompts.length, 1);
});

test('Stay signed in: a new account with no checks lands on the start page; a kept entry that will not open is removed quietly', async t => {
  const device = installDeviceStorage(t);
  const { prompts } = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  const reload = await visit(t, true);
  assert.equal(prompts.length, 1);
  assert.match(reload.session.textContent, /Signed in/);
  assert.match(reload.screen.textContent, /No entries yet/);
  const key = 'g17.device.v1.' + driveClientId;
  device.items.set(key, 's1.' + 'A'.repeat(87) + '.' + 'A'.repeat(16) + '.' + 'A'.repeat(22));
  const broken = await visit(t, true);
  assert.ok(!device.items.has(key), 'removed');
  assert.equal(broken.session.textContent, '', 'nobody signed in');
  assert.equal(broken.status.textContent, '', 'no error for the person');
  assert.ok(broken.find('Continue as before'), 'the sign-in flag still offers its button');
  assert.equal(prompts.length, 1);
});

test('Refresh: a blocked pop-up (error_callback popup_failed_to_open) leaves a clean signed-out state', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { state, writes } = mockGoogle(t);
  const ui = await visit(t, true);
  state.popupBlocked = true;
  await ui.click('Continue as before');
  assert.match(ui.status.textContent, /Google's window was blocked\. Tap Continue with Google to open it\./);
  assert.doesNotMatch(ui.status.textContent, /cancelled/);
  assert.equal(ui.session.textContent, '', 'nobody shown as signed in');
  assert.ok(!ui.find('Fill with sample answers'));
  assert.ok(!ui.find('Open history'));
  assert.ok(!ui.find('Continue as before'), 'there is only one retry');
  assert.ok(ui.find('Continue with Google'));
  assert.ok(device.items.has(SIGNED_IN_FLAG), 'a blocked pop-up removes nothing');
  assert.deepEqual(writes, []);
  await ui.click('Continue with Google');
  assert.ok(ui.find('Fill with sample answers'));
});

test('Refresh: no Continue button after seven idle days, away from the live origin, and the rehearsal leaves the flag', async t => {
  const device = installDeviceStorage(t);
  const { prompts } = mockGoogle(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 8 * 24 * 60 * 60 * 1000));
  const idle = await visit(t, true);
  assert.ok(idle.find('Sign in with Google'));
  assert.ok(!idle.find('Continue as before'));
  assert.ok(!device.items.has(SIGNED_IN_FLAG), 'an expired flag is removed');
  device.items.set(SIGNED_IN_FLAG, String(Date.now()));
  const away = await visit(t, true, 'https://example.org');
  assert.ok(!away.find('Continue as before'));
  const rehearsal = await visit(t);
  await rehearsal.click('Fill with sample answers');
  await rehearsal.click('Save encrypted check');
  assert.ok(device.items.has(SIGNED_IN_FLAG), 'a rehearsal sign-in leaves the Google sign-in flag');
  assert.equal(prompts.length, 0);
});

// The silent part ("Both: button now, silent later"): G17 v0.6.0 identity at page load, only while the flag is present.
test('Return visit: no flag, no automatic sign-in; Google is asked for nothing at load', async t => {
  installDeviceStorage(t);
  const { ids, prompts, urls } = mockGoogle(t, { id: 'success' });
  const ui = await visit(t, true);
  assert.equal(ids.initialize.length, 0, 'google.accounts.id is not used');
  assert.equal(ids.prompt, 0);
  assert.deepEqual(prompts, []);
  assert.deepEqual(urls, []);
  assert.ok(ui.find('Sign in with Google'));
  assert.equal(ui.session.textContent, '');
});

test('Return visit: with the flag, Google confirms who is signed in, shown from memory with no Drive token', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids, prompts, urls, writes } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  const ui = await visit(t, true);
  assert.equal(ids.prompt, 1);
  const cfg = ids.initialize[0];
  assert.equal(cfg.client_id, driveClientId);
  assert.equal(cfg.auto_select, true);
  assert.deepEqual(prompts, [], 'no token client, so no pop-up and no access token');
  assert.deepEqual(urls, ['https://www.googleapis.com/oauth2/v3/certs'], 'only Google\'s keys, to check the ID token');
  assert.match(ui.session.textContent, /Signed in/);
  assert.match(ui.session.textContent, /Test Person/);
  assert.match(ui.session.textContent, /patient@example\.org/);
  assert.equal(ui.session.controls().find(e => e.tagName === 'IMG').attributes.get('src'), PHOTO);
  assert.ok(ui.find('Open history'), 'Drive is offered from a click');
  assert.ok(!ui.find('Continue as before'));
  assert.deepEqual([...device.items.keys()], [SIGNED_IN_FLAG]);
  assert.ok(![...device.items.values()].some(v => /Test Person|patient|googleusercontent|eyJ/.test(v)), 'nothing identifying is stored');
  await ui.click('Open history');
  assert.equal(prompts.length, 1, 'Drive is asked for from the click');
  assert.match(prompts[0], /^openid email profile .*drive\.appdata .*drive\.file/);
  assert.match(ui.screen.textContent, /No checks saved/);
  assert.deepEqual(writes, []);
});

test('Return visit: when Google cannot sign in without asking, the Continue as before button is offered', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids, prompts, urls } = mockGoogle(t, { id: 'reject' });
  const ui = await visit(t, true);
  assert.equal(ids.prompt, 1);
  assert.deepEqual(prompts, []);
  assert.deepEqual(urls, []);
  assert.ok(ui.find('Continue as before'));
  assert.equal(ui.session.textContent, '', 'nobody shown as signed in');
  assert.equal(ui.status.textContent, '', 'no error for a quiet refusal');
  assert.ok(device.items.has(SIGNED_IN_FLAG));
  await ui.click('Continue as before');
  assert.deepEqual(prompts, [ONE_CONSENT]);
  assert.ok(ui.find('Fill with sample answers'));
});

test('Return visit: Drive granted by another account than the identity is revoked and the session ends', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids, revoked, writes } = mockGoogle(t, { id: 'success', sub: '1100000000000000002' });
  const ui = await visit(t, true);
  assert.match(ui.session.textContent, /patient@example\.org/);
  await ui.click('Open history');
  assert.equal(revoked.length, 1, 'the other account\'s token is revoked');
  assert.match(ui.status.textContent, /Account changed/);
  assert.equal(ui.session.textContent, '', 'signed out');
  assert.ok(ui.find('Sign in with Google'));
  assert.ok(!device.items.has(SIGNED_IN_FLAG), 'the flag is cleared');
  assert.equal(ids.disableAutoSelect, 1, 'automatic sign-in turned off');
  assert.deepEqual(writes, []);
});

test('Return visit: End session turns automatic sign-in off and clears the flag', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  const ui = await visit(t, true);
  assert.match(ui.session.textContent, /Signed in/);
  await ui.click('End session');
  await ui.click('End and clear');
  assert.equal(ids.disableAutoSelect, 1);
  assert.deepEqual(device.leftovers(), []);
  assert.ok(!device.items.has(SIGNED_IN_FLAG));
  assert.ok(ui.find('Sign in with Google'));
  assert.equal(ui.session.textContent, '');
  const next = await visit(t, true);
  assert.equal(ids.prompt, 1, 'no automatic sign-in on the next visit');
  assert.ok(next.find('Sign in with Google'));
});

// Review HC88-1 (Semgrep, info): End session also clears the visit timeline kept in this browser (health.timeline.v1),
// and keeps the off switch (health.timeline.off): a preference, not data. Live and in the rehearsal.
test('HC88-1: End session clears the visit timeline in this browser and keeps the off switch', async t => {
  // One subtest each, so each restores its own stand-in storage.
  for (const live of [true, false]) await t.test(live ? 'live' : 'rehearsal', async t => {
    const device = installDeviceStorage(t);
    if (live) mockGoogle(t);
    const ui = await visit(t, live);
    if (live) await ui.click('Sign in with Google');
    device.items.set(TIMELINE_KEY, JSON.stringify({ v: 1, visits: [{ id: 1, events: [{ kind: 'mark', name: 'sign-in done', start: 1 }] }] }));
    device.items.set(OFF_KEY, '1');
    await ui.click('End session');
    assert.ok(device.items.has(TIMELINE_KEY), 'nothing cleared before End and clear');
    await ui.click('End and clear');
    assert.ok(!device.items.has(TIMELINE_KEY), (live ? 'live' : 'rehearsal') + ': the timeline is cleared');
    assert.equal(device.items.get(OFF_KEY), '1', 'the off switch stays');
  });
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.match(src, /^import \{ clearTimeline \} from '\.\/timeline-recorder\.mjs';$/m);
  const privacy = readFileSync(new URL('../site/privacy/index.html', import.meta.url), 'utf8');
  assert.ok(privacy.includes('End session on the visit clears it as well'));
});

test('Signed in: the session panel shows the name, photo with alt text and email, from memory only', async t => {
  const device = installDeviceStorage(t);
  const photo = 'https://lh3.googleusercontent.com/a/synthetic-photo=s96-c';
  const { prompts } = mockGoogle(t, { picture: photo });
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  assert.deepEqual(prompts, [ONE_CONSENT], 'the one consent, nothing more');
  const img = ui.session.controls().find(e => e.tagName === 'IMG');
  assert.ok(img);
  assert.equal(img.attributes.get('src'), photo);
  assert.equal(img.attributes.get('alt'), 'Your Google profile photo');
  assert.equal(img.attributes.get('referrerpolicy'), 'no-referrer');
  assert.match(ui.session.textContent, /Test Person/);
  assert.match(ui.session.textContent, /patient@example\.org/);
  // The flag, and the sign-in G17 keeps sealed (config.staySignedIn): nothing in clear.
  assert.deepEqual([...device.items.keys()].sort(), ['g17.device.v1.' + driveClientId, SIGNED_IN_FLAG].sort());
  assert.ok(![...device.items.values()].some(v => /Test Person|patient|googleusercontent/.test(v)), 'nothing identifying is stored');
  await ui.click('End session');
  await ui.click('End and clear');
  assert.doesNotMatch(ui.session.textContent, /Test Person|patient@/);
  assert.ok(!ui.session.controls().some(e => e.tagName === 'IMG'));
});

test('Signed in: the name and email carry their full value in a title, and the email splits only before the @', async t => {
  installDeviceStorage(t);
  mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  const email = ui.session.controls().find(e => e.attributes.get('class') === 'email');
  assert.equal(email.attributes.get('title'), 'patient@example.org');
  assert.deepEqual(email.children.map(c => c.textContent), ['patient', '@example.org']);
  const name = ui.session.controls().find(e => e.attributes.get('class') === 'name');
  assert.equal(name.attributes.get('title'), 'Test Person');
});

test('Signed in: no photo in the rehearsal, and none from a host the CSP does not allow', async t => {
  mockGoogle(t, { picture: 'https://evil.example/photo.png' });
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  assert.ok(!ui.session.controls().some(e => e.tagName === 'IMG'));
  assert.match(ui.session.textContent, /patient@example\.org/);
});

// The first screen is a dashboard (Dinis, 13 Dec 2026). Its numbers come only from checks this tab has read.
test('Dashboard: sign-in opens the person\'s data at once, with no second consent; a new account starts with no checks', async t => {
  installDeviceStorage(t);
  const { prompts } = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  assert.deepEqual(prompts, [ONE_CONSENT], 'Drive opens on the one consent, with no second request');
  assert.match(ui.screen.textContent, /No entries yet/);
  assert.match(ui.screen.textContent, /Save your first check/);
  assert.doesNotMatch(ui.screen.textContent, /Open your history to see your stats|Your results/);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Questionnaire');
  assert.match(ui.screen.textContent, /Your check-ups at a glance/);
  assert.match(ui.screen.textContent, /1 check/);
  assert.match(ui.screen.textContent, /Your Google Drive/);
  for (const label of ['What we know about you', 'Add information', 'Open history', 'Share latest check']) assert.ok(ui.find(label), label);
  await ui.click('Share latest check');
  assert.match(ui.screen.textContent, /What can the reader see\?/);
});

test('What we know about you: a returning account lands on its latest values; a change is saved at once as an entry (B14)', async t => {
  installDeviceStorage(t);
  const { prompts, sim } = mockGoogle(t);
  const before = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await before.signIn(); await before.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await before.save(response);
  await before.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  assert.equal(prompts.length, 1);
  assert.match(ui.screen.textContent, /What we know about you/);
  await ui.click('What we know about you');
  const q = questions.find(x => x.type === 'number');
  assert.ok(ui.screen.textContent.includes(q.text));
  for (const x of questions) assert.ok(ui.find('Change: ' + x.text), 'one Change per answer, named by it: ' + x.id);
  await ui.click('Change: ' + q.text);
  assert.match(ui.screen.textContent, /Change one value/);
  assert.match(ui.screen.textContent, /saved as soon as you choose it/);
  assert.ok(!ui.find('Save this change'), 'no separate save: the change saves itself');
  const next = response.answers[q.id] === q.max ? q.min : q.max;
  ui.enter(String(next), 'number');
  assert.match(ui.screen.textContent, /Saving to your Google Drive…/);
  const log = visitLogs.get(ui.doc);
  await log.flush();
  await log.settle();
  assert.match(ui.screen.textContent, /Saved to your Google Drive \d\d:\d\d/);
  await ui.click('Done');
  assert.match(ui.screen.textContent, /What we know about you/);
  assert.match(ui.screen.textContent, /from 1 saved check and every change since/);
  assert.ok(ui.screen.textContent.includes('was ' + formatValue(q, response.answers[q.id])));
  // No new check: the change is one encrypted entry in the entries spreadsheet, beside the answers.
  const after = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await after.signIn(); await after.grantDrive();
  assert.equal((await after.history()).length, 1);
  const entries = await after.sheet(ENTRY_SHEET, ENTRY_QUESTIONS).list();
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].answers, { kind: 'answer', target: q.id, symptom: null, value: next, previous: response.answers[q.id], source: 'edit', check_id: null });
  // The change log in History shows it, from the old value to the new.
  await ui.click('History');
  assert.match(ui.screen.textContent, /Every change/);
  assert.ok(ui.screen.textContent.includes(q.text));
  assert.match(ui.screen.textContent, /Changed answer/);
  assert.match(ui.screen.textContent, /read from the check/);
  await ui.click('See every change');
  assert.match(ui.screen.textContent, /Every change/);
  // Undo is a new entry that puts the value before back; nothing is deleted.
  await ui.click(/^Undo: /);
  await log.flush(); await log.settle();
  const again = await after.sheet(ENTRY_SHEET, ENTRY_QUESTIONS).list();
  assert.equal(again.length, 2);
  assert.equal(again[1].answers.source, 'undo');
  assert.equal(again[1].answers.value, response.answers[q.id]);
});

test('B14: each answer changed in a check is saved as an entry, and a saved check records its 18 answers with its id', async t => {
  installDeviceStorage(t);
  const { sim } = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  const log = visitLogs.get(ui.doc);
  await ui.click('Add information');
  const first = sections(questions)[0].questions[0];
  ui.enter(String(first.min), 'number');
  assert.match(ui.screen.textContent, /Saving to your Google Drive…/);
  await log.flush(); await log.settle();
  assert.equal(log.status.state, 'saved');
  await ui.click('Back');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await log.flush(); await log.settle();
  const check = (await (async () => { const d = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
    await d.signIn(); await d.grantDrive(); return { d, rows: await d.history() }; })());
  const entries = (await check.d.sheet(ENTRY_SHEET, ENTRY_QUESTIONS).list()).map(r => r.answers);
  assert.equal(entries[0].source, 'edit');
  assert.equal(entries[0].target, first.id);
  const fromCheck = entries.filter(e => e.source === 'check');
  assert.equal(fromCheck.length, questions.length);
  assert.ok(fromCheck.every(e => e.check_id === check.rows[0].id));
  assert.equal(fromCheck.find(e => e.target === first.id).previous, first.min, 'the value before is the one entered earlier');
  await ui.click('History');
  assert.match(ui.screen.textContent, /Every change/);
  assert.match(ui.screen.textContent, /Saved check/);
});

test('Dashboard: the rehearsal draws its stats from the checks in this tab', async t => {
  const ui = await visit(t);
  assert.match(ui.screen.textContent, /No entries yet/);
  assert.doesNotMatch(ui.screen.textContent, /Your results/);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Questionnaire');
  assert.match(ui.screen.textContent, /1 check/);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Questionnaire');
  assert.match(ui.screen.textContent, /2 checks/);
  assert.match(ui.screen.textContent, /This tab \(simulated\)/);
  assert.match(ui.screen.textContent, /since/);
  await ui.click('Add information');
  assert.match(ui.screen.textContent, /Section 1 of 5/);
});

test('Rehearsal shortcuts take precedence over a loaded quick check, ordinary starts keep it', async () => {
  const map = readJSON('site/api/latest/data/body-map.json');
  async function open(hash, search = '', loaded = true) {
    const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
    const paper = { prepend() {}, classList: { add() {} } };
    class MapElement extends Element {
      querySelectorAll() { return []; }
    }
    const doc = {
      location: { origin: liveOrigin, protocol: 'https:', hash, search }, body: { dataset: { mode: 'rehearsal' } },
      getElementById: id => boxes[id], createElement: tag => new MapElement(tag), createElementNS: (_, tag) => new MapElement(tag),
      querySelector: selector => loaded && selector === '.paper' ? paper : null,
      defaultView: { fetch: async () => ({ ok: true, json: () => map }) },
    };
    await mountVisit(doc, questions, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(boxes.status.textContent, '');
    return boxes.screen;
  }
  for (const loaded of [false, true]) {
    assert.match((await open('#graph', '', loaded)).textContent, /Connected rules/);
    assert.match((await open('#decisions', '', loaded)).textContent, /Decision history/);
  }
  assert.doesNotMatch((await open('#graph', '?digitalMe=0')).textContent, /Graph studio|Explore Digital Me/);
  for (const [label, expected] of [['Add information', /All 18 questions/], ['Graph studio', /Connected rules/]]) {
    const screen = await open('#unknown');
    const button = screen.controls().find(el => el.tagName === 'BUTTON' && el.textContent === label);
    await button.emit('click');
    assert.match(screen.textContent, expected);
  }
});

test('Digital Me opens with no rating, distinguishes two adjacent targets, updates now, inspects earlier readings and carries into the quick check', async t => {
  const noCalls=t.mock.method(globalThis,'fetch',()=>{ throw Error('Unexpected network call'); });
  const map=readJSON('site/api/latest/data/body-map.json');
  class MapNode extends Element {
    querySelectorAll() { return []; }
    querySelector() { return null; }
  }
  const boxes=Object.fromEntries(['screen','status','steps','session'].map(k=>[k,new MapNode('div')]));
  const paper={prepend(node){ boxes.panel=node; },classList:{add(){}}};
  const doc={ location:{origin:liveOrigin,protocol:'https:',hash:'',search:'?story=sample'},
    body:{dataset:{mode:'rehearsal'}},getElementById:id=>boxes[id],createElement:tag=>new MapNode(tag),
    createElementNS:(_,tag)=>new MapNode(tag),querySelector:s=>s==='.paper'?paper:null,
    defaultView:{fetch:async url=>{
      assert.match(url.href,/body-map\.json$/);
      return {ok:true,json:()=>map};
    }} };
  await mountVisit(doc,questions,false);
  await new Promise(resolve=>setImmediate(resolve));
  const {screen,panel}=boxes;
  const controls=()=>screen.controls();
  const find=(key,value)=>controls().filter(el=>el.attributes.get(key)===value);
  const tap=async name=>{
    const b=controls().find(el=>el.tagName==='BUTTON' && el.textContent===name);
    assert.ok(b,'missing '+name+' '+boxes.status.textContent);
    assert.equal(b.disabled,false);
    await b.emit('click');
  };
  const rate=n=>find('data-intensity',String(n))[0].emit('click');
  // Left and right (B5): each knee is its own target.
  assert.equal(find('data-part','right_knee').length,1);
  assert.equal(find('data-part','left_knee').length,1);
  assert.equal(find('data-part','knees').length,0);
  find('data-part','right_elbow')[0].emit('click');
  assert.match(screen.textContent,/Right elbow · No rating yet/);
  find('data-part','left_knee')[0].emit('click');
  assert.match(screen.textContent,/Left knee · No rating yet/);
  find('data-part','right_knee')[0].emit('click');
  assert.match(screen.textContent,/Right knee · No rating yet/);
  rate(7);
  assert.match(screen.textContent,/2 points higher than 5\/10/);
  rate(2);
  // B14: the 7 was saved as an entry the moment it was chosen, so the 2 is compared with it.
  assert.match(screen.textContent,/5 points lower than 7\/10/);
  assert.match(screen.textContent,/Latest2 \/ 10saved in this tab/);
  assert.doesNotMatch(screen.textContent,/Record in this tab/);
  const older=controls().find(e=>e.attributes.get('aria-label')?.startsWith('Sample '));
  older.emit('click');
  // The strip shows the newest five: samples 6, 8 and 5, then the entries 7 and 2.
  assert.match(screen.textContent,/Right knee · 6\/10 · Stiffness/);
  assert.equal(find('data-intensity','2')[0].disabled,true);
  await tap('Return to now');
  rate(0);
  assert.match(screen.textContent,/2 points lower than 2\/10/);
  // B18: no Pain, Stiffness or Weakness switch; one number per area.
  assert.equal(controls().find(e=>e.tagName==='BUTTON'&&e.textContent==='Stiffness'),undefined);
  assert.match(screen.textContent,/Right knee · 0\/10 · Weakness · \d{1,2} \w{3}/, 'a saved 0 is a value, shown as 0');
  await tap('Clear rating');
  assert.match(screen.textContent,/Right knee · No rating yet/, 'cleared: no rating now, never 0');
  rate(7);
  await tap('Add information');
  assert.match(panel.textContent,/Right knee: 7 of 10, pain/);
  assert.match(screen.textContent,/Quick check \(9 questions\)/);
  await tap('Back');
  await tap('Hide sample history');
  await tap('Fill with sample answers');
  await tap('Save encrypted check');
  await tap('Open body timeline');
  assert.match(screen.textContent,/Right knee · 7\/10 · Pain · \d{1,2} \w{3}Add a rating/, 'T-18: the saved check leads, with a smaller Add a rating');
  assert.ok(controls().some(el=>/^Visit .*7 of 10$/.test(el.attributes.get('aria-label'))));
  assert.ok(controls().some(el=>/^Entry .*2 of 10$/.test(el.attributes.get('aria-label'))));
  rate(3);
  assert.match(screen.textContent,/4 points lower than 7\/10/);
  await tap('Add information');
  assert.match(panel.textContent,/Right knee: 3 of 10, stiffness/);
  assert.equal(noCalls.mock.callCount(),0);
});

// Review note (cl-1.google.dev, 13 Dec 2026): ratings from a draft that was begun and never saved must not carry into
// the next check unasked. A rating made on Digital Me before the first question of the same check is not asked about.
async function deskVisit(t) {
  const noCalls=t.mock.method(globalThis,'fetch',()=>{ throw Error('Unexpected network call'); });
  t.after(()=>assert.equal(noCalls.mock.callCount(),0));
  const map=readJSON('site/api/latest/data/body-map.json');
  class MapNode extends Element {
    querySelectorAll() { return []; }
    querySelector() { return null; }
    remove() {}
  }
  const boxes=Object.fromEntries(['screen','status','steps','session'].map(k=>[k,new MapNode('div')]));
  const paper={prepend(node){ boxes.panel=node; },classList:{add(){}}};
  const doc={ location:{origin:liveOrigin,protocol:'https:',hash:'',search:''},
    body:{dataset:{mode:'rehearsal'}},getElementById:id=>boxes[id],createElement:tag=>new MapNode(tag),
    createElementNS:(_,tag)=>new MapNode(tag),querySelector:s=>s==='.paper'?paper:null,
    defaultView:{fetch:async()=>({ok:true,json:()=>map}),addEventListener(){},removeEventListener(){}} };
  await mountVisit(doc,questions,false);
  await new Promise(resolve=>setImmediate(resolve));
  const all=()=>['screen','steps'].flatMap(k=>boxes[k].controls());
  const tap=async name=>{
    const b=all().find(el=>el.tagName==='BUTTON' && el.textContent===name);
    assert.ok(b,'missing '+name+' '+boxes.status.textContent);
    await b.emit('click');
  };
  const rate=async n=>{ await tap('01Digital Me'); boxes.screen.controls().find(el=>el.attributes.get('data-intensity')===String(n)).emit('click'); };
  const asked=()=>/Keep where it hurts from your last draft\?/.test(boxes.screen.textContent);
  return { ...boxes, tap, rate, asked };
}

test('Where it hurts: a rating before the first question carries into that check without a question', async t => {
  const ui=await deskVisit(t);
  await ui.rate(6);
  await ui.tap('Add information');
  assert.ok(!ui.asked());
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Right knee: 6 of 10, stiffness/);
});

test('Quick check retains the knee rating and explains why the mapped energy question was added', async t => {
  const ui = await deskVisit(t);
  await ui.rate(3);
  await ui.tap('Add information');
  assert.match(ui.panel.textContent, /Reported · Right knee 3\/10, stiffness/);
  assert.match(ui.panel.textContent, /Map · Right knee · Watch/);
  for (let i = 0; i < 6 && !ui.screen.textContent.includes('Where it hurts'); i++) {
    for (const input of ui.screen.controls().filter(el => el.tagName === 'INPUT')) {
      if (input.type === 'number') { input.value = '0'; input.emit('input'); }
      if (input.type === 'radio') input.emit('change');
    }
    await ui.tap('Continue');
  }
  assert.match(ui.screen.textContent, /Your rating for Right knee added this question.*daily energy without assuming a cause/);
  assert.match(ui.screen.textContent, /How would you rate your energy/);
  assert.match(ui.panel.textContent, /Reported · Right knee 3\/10, stiffness/);
});

test('R10-06 and R10-08: once the check starts the map asks for an answer, and the adaptive check-in sits below the questions', async t => {
  const ui=await deskVisit(t);
  assert.match(ui.panel.textContent,/Add information and watch it change as you answer\./);
  await ui.tap('Add information');
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Answer a question to see it change\./);
  assert.doesNotMatch(ui.panel.textContent,/Add information and watch/);
  // R12-01: the summary states the fact; only the line below it asks for an answer.
  assert.match(ui.panel.textContent,/No answers yet/);
  assert.doesNotMatch(ui.panel.textContent,/colour it/);
  const names=ui.screen.controls().filter(el=>el.tagName==='BUTTON').map(el=>el.textContent);
  assert.ok(!names.includes('Back to adaptive check-in'),'not "Back to" a check-in the patient never opened');
  assert.equal(names.at(-1),'Try the adaptive check-in instead');
  assert.ok(names.indexOf('Continue')<names.indexOf('Try the adaptive check-in instead'));
  // From the adaptive check-in into the full form, "Back to" is true, and it still sits below the questions.
  await ui.tap('Try the adaptive check-in instead');
  assert.match(ui.screen.textContent,/Check in/);
  await ui.tap('Full 18-question form');
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(ui.screen.textContent,/Section 1 of/);
  const back=ui.screen.controls().filter(el=>el.tagName==='BUTTON').map(el=>el.textContent);
  assert.equal(back.at(-1),'Back to adaptive check-in');
});

test('Where it hurts: an abandoned draft asks at New check; Keep keeps and Start fresh clears', async t => {
  const ui=await deskVisit(t);
  await ui.tap('Add information');
  await ui.rate(7);
  await ui.tap('Add information');
  assert.ok(ui.asked());
  assert.equal(ui.screen.controls().filter(el=>el.tagName==='BUTTON').map(el=>el.textContent).join('|'),'Keep|Start fresh');
  await ui.tap('Keep');
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Right knee: 7 of 10, pain/);
  assert.equal(ui.status.textContent,'Kept where it hurts from your last draft.');
  // The kept ratings belong to the draft just begun; leaving it unsaved asks again, here from History.
  await ui.tap('03History');
  await ui.tap('New check');
  assert.ok(ui.asked());
  await ui.tap('Start fresh');
  assert.equal(ui.status.textContent,'Started fresh: where it hurts is clear.');
  assert.doesNotMatch(ui.panel.textContent,/Right knee: \d+ of 10/);
  await ui.tap('Add information');
  assert.ok(!ui.asked());
});

test('Where it hurts: nothing is asked after a verified save', async t => {
  const ui=await deskVisit(t);
  await ui.tap('Add information');
  await ui.rate(5);
  await ui.tap('Fill with sample answers');
  await ui.tap('Save encrypted check');
  assert.match(ui.screen.textContent,/Your saved check/);
  await ui.rate(4);
  await ui.tap('Add information');
  assert.ok(!ui.asked());
  assert.match(ui.panel.textContent,/Right knee: 4 of 10, stiffness/);
});

// Safari on iPhone and iPad (v0.1.67, "Sign-in was cancelled or could not be verified"): WebKit opens Google's window
// only from the tap itself, so GIS requestAccessToken must be called synchronously in the click, before any await.
// No WebKit runs here: these tests rest on that synchronous call (state.safari blocks any later request).
test('Safari: Sign in with Google asks for the token synchronously in the tap, and signs in', async t => {
  const device = installDeviceStorage(t);
  const { state, prompts } = mockGoogle(t);
  state.safari = true;
  // What an earlier version kept on this device: removed by every sign-in, now after the request, in the same tap.
  device.items.set('health.return.v1', 'an-earlier-marker');
  device.databases.set('health-device-v1', new Map([['keys', new Map([['an-earlier-key', {}]])]]));
  const ui = await visit(t, true);
  await ui.tap('Sign in with Google', state);
  assert.deepEqual(state.requests, [true], 'requestAccessToken ran inside the click, before its first microtask');
  assert.deepEqual(prompts, [ONE_CONSENT]);
  assert.ok(ui.find('Fill with sample answers'), ui.status.textContent);
  assert.match(ui.session.textContent, /Signed in/);
  // Nothing an earlier version kept is left. The sign-in flag is set, and the sign-in is kept in this browser's local
  // storage, sealed to G17's key pair (config.staySignedIn; a key only in the database, the token only sealed).
  assert.deepEqual(device.leftovers(), ['g17.device.v1.' + driveClientId, SIGNED_IN_FLAG, 'g17-tabseal/keys/g17.device.v1.' + driveClientId]);
  assert.match(device.items.get('g17.device.v1.' + driveClientId), /^s1\.[\w-]+\.[\w-]+\.[\w-]+$/, 'sealed');
  assert.ok(![...device.items.values()].some(v => /simulation|patient|example/.test(v)), 'no token or email in clear');
});

test('Safari: Grant Drive access, after Drive was unticked, asks synchronously in the tap', async t => {
  installDeviceStorage(t);
  const { state } = mockGoogle(t);
  state.safari = true;
  state.declineDrive = true;
  const ui = await visit(t, true);
  await ui.tap('Sign in with Google', state);
  assert.match(ui.screen.textContent, /Drive access is needed/);
  await ui.tap('Grant Drive access', state);
  assert.deepEqual(state.requests, [true, true]);
  assert.ok(ui.find('Fill with sample answers'), ui.status.textContent);
});

test('Safari: after an automatic sign-in, the first Drive action asks for the token synchronously in the tap', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { state, prompts } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  state.safari = true;
  const ui = await visit(t, true);
  assert.deepEqual(prompts, []);
  await ui.tap('Open history', state);
  assert.deepEqual(state.requests, [true]);
  assert.match(ui.screen.textContent, /No checks saved/);
});

test('Safari: a blocked window offers Continue with Google, whose tap asks again in the click', async t => {
  installDeviceStorage(t);
  const { state } = mockGoogle(t);
  const ui = await visit(t, true);
  state.popupBlocked = true;
  await ui.tap('Sign in with Google', state);
  assert.match(ui.status.textContent, /^Google's window was blocked\. Tap Continue with Google to open it\./);
  assert.equal(ui.session.textContent, '');
  state.safari = true;
  await ui.tap('Continue with Google', state);
  assert.deepEqual(state.requests, [true, true]);
  assert.ok(ui.find('Fill with sample answers'), ui.status.textContent);
  assert.ok(!ui.find('Continue with Google'), 'the fallback goes once signed in');
});

test('Safari: a blocked window at the first Drive action offers Continue with Google, which opens it', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { state } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  const ui = await visit(t, true);
  state.popupBlocked = true;
  await ui.tap('Open history', state);
  assert.match(ui.status.textContent, /Google's window was blocked/);
  assert.match(ui.session.textContent, /Signed in/, 'still signed in');
  state.safari = true;
  await ui.tap('Continue with Google', state);
  assert.deepEqual(state.requests, [true, true]);
  assert.match(ui.screen.textContent, /No checks saved/);
});

test('Sign-in messages: a closed window is cancelled, not blocked or unverified; no Continue with Google', async t => {
  installDeviceStorage(t);
  const { state } = mockGoogle(t);
  const ui = await visit(t, true);
  state.closed = true;
  await ui.tap('Sign in with Google', state);
  assert.equal(ui.status.textContent, 'Sign-in was cancelled.');
  assert.ok(!ui.find('Continue with Google'));
  assert.ok(ui.find('Sign in with Google'));
});

test('Visit: delete chosen checks from History, nothing deleted until the box is ticked, the rest kept', async t => {
  const ui = await visit(t);
  for (let i = 0; i < 2; i++) {
    await ui.click(i ? 'History' : 'Fill with sample answers');
    if (i) { await ui.click('New check'); await ui.click('Fill with sample answers'); }
    await ui.click('Save encrypted check');
  }
  await ui.click('History');
  await ui.click('Delete checks');
  assert.match(ui.screen.textContent, /Which checks should go\?/);
  const boxes = ui.checks();
  assert.equal(boxes.length, 3, 'one per check, then the confirmation');
  await ui.click('Delete ticked checks');
  assert.match(ui.status.textContent, /Tick at least one check/);
  ui.tick(boxes[0]);
  await ui.click('Delete ticked checks');
  assert.match(ui.status.textContent, /Tick the box to confirm/);
  ui.tick(boxes[2]);
  await ui.click('Delete ticked checks');
  assert.match(ui.screen.textContent, /Your checks/);
  assert.ok(ui.find('Open check 1'));
  assert.ok(!ui.find('Open check 2'), 'one check left');
});

test('Synthetic Sam can update one answer, navigate a partial review and pick a check directly in Sharing', async t => {
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=sam');
  assert.match(ui.screen.textContent,/Latest check/);
  assert.match(ui.screen.textContent,/Right knee · rating/);
  assert.match(ui.screen.textContent,/Left knee · rating/);
  await ui.click('Sharing');
  await ui.click('Choose check 8');
  // Select all, the history tick (off until Select all or the person ticks it: review HC71-2), then one per answer.
  assert.equal(ui.checks().length,20);
  assert.deepEqual(ui.checks().map(c=>c.checked), [false, false, ...questions.map(() => false)]);
  await ui.click('Choose another check');
  assert.ok(ui.find('Choose check 1'));
  // Review asks only what has no recent answer: Sam's latest check has all 18, so nothing is asked and nothing is saved
  // again; "Your answers" holds the latest values, each with an inline Change (Dinis, 14 Dec 2026).
  await ui.click('Review');
  assert.match(ui.screen.textContent,/Nothing to answer/);
  assert.match(ui.screen.textContent,/Your answers · 18/);
  assert.match(ui.screen.textContent,/already holds these answers/);
  assert.ok(!ui.find('Save encrypted check'));
  const sleep = questions.find(q => q.id === 'sleep_hours');
  await ui.click('Change: ' + sleep.text);
  ui.enter('6.5','number');
  assert.match(ui.status.textContent,/Recorded · .*6.5 hours/);
  assert.match(ui.screen.textContent,/6.5 hours/);
  assert.ok(ui.find('Change: ' + sleep.text), 'the row folds back with its new value');
  // The change is an entry at once, and a full check of the latest values is offered, not needed.
  const log = visitLogs.get(ui.doc);
  assert.ok(log.list().some(e => e.target === 'sleep_hours' && e.value === 6.5 && e.source === 'edit'));
  assert.ok(ui.find('Save encrypted check'));
  await ui.click('History');
  await ui.click('Review');
  assert.match(ui.screen.textContent,/6.5 hours/);
  await ui.click('Save encrypted check');
  assert.match(ui.screen.textContent,/Your saved check/);
  assert.match(ui.screen.textContent,/6.5 hours/);
  await ui.click('History');
  assert.ok(ui.find('Open check 9'));
});

// Dinis, 14 Dec 2026: "yes select all should include the saved checks since it is important for the doctor to have
// the history". One Select all ticks every answer and the history; either can be unticked, and the review screen says
// what the link carries, including the ratings for where it hurts from the earlier checks.
test('Sharing: Select all includes the history and its ratings; the history can be unticked on either screen', async t => {
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=sam');
  await ui.click('Sharing');
  assert.match(ui.screen.textContent, /What happens when you share/);
  assert.match(ui.screen.textContent, /Select all also sends your history: .*the doctor needs the trend over time/);
  assert.match(ui.screen.textContent, /One link holds at most 60 checks and 32,000 characters/);
  await ui.click('Choose check 8');
  assert.match(ui.screen.textContent, /Select all: the 18 answers from this check and your history \(7 earlier checks, with your ratings for where it hurts\)/);
  assert.match(ui.screen.textContent, /Your history is not included: the link carries this check only\./, 'off until Select all (review HC71-2)');
  const [all, past, ...answers] = ui.checks();
  assert.equal(past.checked, false);
  ui.tick(all);
  assert.ok(answers.every(c => c.checked) && past.checked && all.checked);
  assert.match(ui.screen.textContent, /All 7 earlier checks go with it\./);
  // Unticking the history leaves the answers ticked and Select all part-ticked.
  past.checked = false; await past.emit('change');
  assert.equal(all.checked, false);
  assert.equal(all.indeterminate, true);
  assert.match(ui.screen.textContent, /Your history is not included: the link carries this check only\./);
  // Select all again puts the history back.
  all.checked = true; await all.emit('change');
  assert.ok(past.checked && all.checked);
  await ui.click('Preview report');
  const words = ui.screen.textContent;
  assert.match(words, /link carries your 18 ticked answers from this check \([^)]*\) and where it hurts: Right knee 3 of 10 \(stiffness\), Left knee 1 of 10 \(weakness\); from your 7 earlier checks, the same questions: /);
  // Review HC71-1: each earlier check, with its date, its answers and its ratings, in the words and in the list below.
  assert.match(words, /\(18 answers; where it hurts: Right knee 2 of 10 \(weakness\), Left knee 1 of 10 \(weakness\)\); /, 'the oldest check\'s own ratings');
  assert.match(words, /What each earlier check in the link carries \(7 checks, oldest first\):/);
  const steps = questions.find(q => q.id === 'steps_estimate');
  assert.ok(words.includes(steps.text + ': ' + formatValue(steps, 9000)), 'the oldest check\'s own answer, with its readable value');
  assert.ok(words.includes('Where it hurts: Right knee 6 of 10 (stiffness), Left knee 2 of 10 (weakness)'), 'the third check\'s ratings');
  assert.match(words, /Include your history \(earlier checks\)/);
  assert.match(words, /Include your ratings for where it hurts/);
  const pres = e => e.tagName === 'PRE' ? [e] : (e.children ?? []).flatMap(c => typeof c === 'object' ? pres(c) : []);
  const report = pres(ui.screen)[0].textContent;
  const link = report.slice(report.indexOf('#d=')).split('\n')[0];
  const data = decodePayload(fromHash(link), questions, AREA_MAP);
  assert.equal(data.c.length, 8);
  assert.ok(data.c.every(c => c.p.length === 2), 'each check carries its own ratings');
  // R9-01: the history tick on the review screen updates the words in place and clears the confirmation.
  const [earlier, ratings, confirmBox] = ui.checks(), heading = ui.screen.children[1];
  assert.deepEqual([earlier.checked, ratings.checked, confirmBox.checked], [true, true, false]);
  confirmBox.checked = true;
  earlier.checked = false; await earlier.emit('change');
  assert.equal(ui.checks()[0], earlier, 'the same tick, not a redrawn one');
  assert.equal(ui.screen.children[1], heading, 'the step was not redrawn');
  assert.equal(confirmBox.checked, false);
  assert.match(ui.screen.textContent, /and where it hurts: Right knee 3 of 10 \(stiffness\), Left knee 1 of 10 \(weakness\); no earlier checks\. Nothing else\./);
  assert.doesNotMatch(ui.screen.textContent, /What each earlier check/, 'the list goes with the history');
  ratings.checked = false; await ratings.emit('change');
  assert.match(ui.screen.textContent, /and nothing about where it hurts; no earlier checks\. Nothing else\./);
});

// The doctor link's payload, decoded from the report on the review screen.
function linkData(ui) {
  const pres = e => e.tagName === 'PRE' ? [e] : (e.children ?? []).flatMap(c => typeof c === 'object' ? pres(c) : []);
  const report = pres(ui.screen)[0].textContent;
  return decodePayload(fromHash(report.slice(report.indexOf('#d=')).split('\n')[0]), questions, AREA_MAP);
}
// Review HC71-2: the history goes with Select all, not with one ticked answer; the person can still tick it.
test('Sharing: one ticked answer does not send the history; Select all, or the history tick, does', async t => {
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=sam');
  await ui.click('Sharing');
  await ui.click('Choose check 8');
  let [all, past, first] = ui.checks();
  ui.tick(first);
  assert.equal(past.checked, false, 'one answer: the history stays off');
  assert.equal(all.indeterminate, true);
  await ui.click('Preview report');
  assert.match(ui.screen.textContent, /link carries your 1 ticked answer from this check .*; no earlier checks\. Nothing else\./);
  let data = linkData(ui);
  assert.equal(data.c.length, 1, 'the link carries this check only');
  // Back to the first screen: the person ticks the history themselves.
  await ui.click('Edit selection');
  [all, past, first] = ui.checks();
  assert.equal(past.checked, false);
  assert.equal(first.checked, true);
  ui.tick(past);
  assert.equal(past.checked, true);
  assert.match(ui.screen.textContent, /All 7 earlier checks go with it\./);
  await ui.click('Preview report');
  data = linkData(ui);
  assert.equal(data.c.length, 8);
  // Unticking Select all takes the history off again.
  await ui.click('Edit selection');
  [all, past] = ui.checks();
  all.checked = true; await all.emit('change');
  assert.equal(past.checked, true);
  all.checked = false; await all.emit('change');
  assert.equal(past.checked, false);
});

// Review HC71-2: the labels count the earlier checks that actually go, after fitPayload's limits, not every earlier
// check. Each encoded check is made to cost about 5000 characters here, so of Sam's 7 earlier checks only 5 fit
// beside this one under 32000 characters.
test('Sharing: the history labels count only the earlier checks that fit in the link', async t => {
  const ui = await visit(t, false, 'http://127.0.0.1:8000', '?example=sam');
  await ui.click('Sharing');
  const Real = globalThis.TextEncoder;
  class Heavy extends Real {
    encode(text) {
      const s = String(text);
      if (!s.startsWith('{"v":1,"c":[')) return super.encode(s);
      return new Uint8Array(3750 * (s.match(/"t":"/g) || []).length);
    }
  }
  globalThis.TextEncoder = Heavy;
  t.after(() => { globalThis.TextEncoder = Real; });
  await ui.click('Choose check 8');
  const text = ui.screen.textContent;
  assert.match(text, /Select all: the 18 answers from this check and your history \(5 earlier checks, with your ratings for where it hurts\)/);
  assert.match(text, /Include your history: the same questions from your 5 earlier checks, so the doctor sees the trend/);
  assert.doesNotMatch(text, /7 earlier checks, with|your 7 earlier checks, so/);
  ui.tick(ui.checks()[0]);
  assert.match(ui.screen.textContent, /so the 5 most recent of your 7 earlier checks go with it/);
});

for (const [id, expected] of [['jo',/Lower back · rating/],['alex',/Recent results/]]) {
  test('The '+id+' profile opens its fictional history without Google', async t => {
    const ui = await visit(t, false, 'http://127.0.0.1:8000','?example='+id);
    assert.match(ui.screen.textContent,expected);
    if (id==='alex') assert.doesNotMatch(ui.screen.textContent,/Right knee · rating/);
    await ui.click('History');
    assert.ok(ui.find('Refresh history'));
    await ui.click('Refresh history');
    assert.ok(ui.find('Open check 8'));
  });
}

test('Review after a verified save keeps a new body rating separate from the older check', async t => {
  const ui=await deskVisit(t);
  await ui.tap('Fill with sample answers');
  await ui.tap('Save encrypted check');
  await ui.rate(4);
  await ui.tap('02Review');
  assert.match(ui.screen.textContent,/All answers current\. Save a check to share these updates\./);
  assert.match(ui.screen.textContent,/Right knee · 4\/10 · Stiffness/);
  // The answers are the saved check's; the new rating is what a new check would add.
  assert.match(ui.screen.textContent,/with your new body ratings/);
  assert.match(ui.screen.textContent,/Save encrypted check/);
});

test('History and Sharing reuse the opening read until an explicit refresh', async t => {
  installDeviceStorage(t);
  const { sim, urls } = mockGoogle(t);
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn(); await seed.grantDrive();
  await seed.save(syntheticUsers(questions,1,2026)[0].response);
  await seed.signOut();
  const ui=await visit(t,true);
  await ui.click('Sign in with Google');
  const initial = urls.length;
  await ui.click('History');
  await ui.click('Sharing');
  assert.ok(ui.find('Choose check 1'));
  await ui.click('History');
  assert.equal(urls.length,initial);
  await ui.click('Refresh history');
  assert.ok(urls.length > initial);
});

// ---- Owner's feedback, 14 Dec 2026 (Dinis, signed in on the Google visit) ----

test('Review asks only what has no answer, each answered in its row and kept at once as an entry; answered ones fold away', async t => {
  const ui = await visit(t);
  await ui.click('Review');
  assert.match(ui.screen.textContent, /To answer · 18/);
  assert.doesNotMatch(ui.screen.textContent, /Your answers ·/);
  const log = visitLogs.get(ui.doc);
  const yesNo = questions.find(q => q.type === 'boolean');
  ui.tick(ui.screen.controls().find(e => e.name === yesNo.id && e.value === 'true'));
  assert.match(ui.status.textContent, /Recorded · .*Yes/);
  assert.match(ui.screen.textContent, /To answer · 17/);
  assert.match(ui.screen.textContent, /Your answers · 1/);
  assert.ok(ui.find('Change: ' + yesNo.text), 'the answer folds into Your answers with an inline Change');
  assert.ok(!ui.screen.controls().some(e => e.name === yesNo.id), 'no control until Change is pressed');
  assert.ok(log.list().some(e => e.kind === 'answer' && e.target === yesNo.id && e.value === true && e.source === 'edit'));
  // A number is kept when it is complete (on change), in its own row.
  const n = questions.find(q => q.type === 'number');
  const field = ui.screen.controls().find(e => e.name === n.id);
  field.value = String(n.min); field.emit('change');
  assert.match(ui.screen.textContent, /To answer · 16/);
  // Change opens the same control in the row; a new value is a new entry and the row folds again.
  await ui.click('Change: ' + yesNo.text);
  assert.ok(ui.find('Close: ' + yesNo.text));
  ui.tick(ui.screen.controls().find(e => e.name === yesNo.id && e.value === 'false'));
  assert.ok(ui.find('Change: ' + yesNo.text));
  const mine = log.list().filter(e => e.target === yesNo.id);
  assert.deepEqual(mine.map(e => [e.value, e.previous]), [[true, null], [false, true]]);
  // A full check is not needed to keep these answers, and is offered once every question has one.
  assert.match(ui.screen.textContent, /You do not need one to keep an answer/);
  assert.ok(!ui.find('Save encrypted check'));
});

test('Review asks again for an answer more than four weeks old; giving the same value confirms it as a new entry', async t => {
  installDeviceStorage(t);
  const { sim } = mockGoogle(t);
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn(); await seed.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  const old = new Date(Date.now() - 60 * 864e5).toISOString();
  await seed.save({ ...response, savedAt: old });
  await seed.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Review');
  assert.match(ui.screen.textContent, /To answer · 18/);
  assert.match(ui.screen.textContent, /Last given · .*more than four weeks ago/);
  const q = questions.find(x => x.type === 'boolean');
  ui.tick(ui.screen.controls().find(e => e.name === q.id && e.value === String(response.answers[q.id])));
  assert.match(ui.screen.textContent, /To answer · 17/);
  const log = visitLogs.get(ui.doc);
  const confirmed = log.list().find(e => e.target === q.id);
  assert.equal(confirmed.value, response.answers[q.id]);
  assert.equal(confirmed.previous, response.answers[q.id], 'the same value, given again now');
  await log.flush(); await log.settle();
});

test('Save encrypted check is not offered while any answer is more than four weeks old, or dated in the future (review HC56-V1)', async t => {
  installDeviceStorage(t);
  const { sim } = mockGoogle(t);
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn(); await seed.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await seed.save({ ...response, savedAt: new Date(Date.now() - 60 * 864e5).toISOString() });
  await seed.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Review');
  // Every question has a value, so nothing is missing; all 18 are old, so no check that would date them today.
  assert.ok(!ui.find('Save encrypted check'));
  assert.match(ui.screen.textContent, /first confirm or change the 18 answers asked again above/);
  const q = questions.find(x => x.type === 'boolean');
  ui.tick(ui.screen.controls().find(e => e.name === q.id && e.value === String(response.answers[q.id])));
  assert.match(ui.screen.textContent, /the 17 answers asked again above/);
  assert.ok(!ui.find('Save encrypted check'));
  const log = visitLogs.get(ui.doc);
  await log.flush(); await log.settle();
});

test('an answer dated in the future (a clock set wrong) is asked again, not taken as fresh', async t => {
  installDeviceStorage(t);
  const { sim } = mockGoogle(t);
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn(); await seed.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await seed.save({ ...response, savedAt: new Date(Date.now() + 5 * 864e5).toISOString() });
  await seed.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Review');
  assert.match(ui.screen.textContent, /To answer · 18/);
  assert.match(ui.screen.textContent, /Its date is not one this device can confirm/);
  assert.ok(!ui.find('Save encrypted check'));
});

test('Review draws where the person is now: the latest answers and ratings on the body map, not an empty draft', async t => {
  const ui = await deskVisit(t);
  await ui.rate(4);
  await ui.tap('Fill with sample answers');
  await ui.tap('Save encrypted check');
  await ui.tap('02Review');
  assert.match(ui.panel.textContent, /Where you are now: your latest answers and ratings\./);
  assert.match(ui.panel.textContent, /Right knee: [^(]*\(4 of 10, stiffness\)/);
  assert.doesNotMatch(ui.panel.textContent, /No answers yet/);
});

test('My data: delete one chosen check, confirmed by its date; the other check and the change log stay', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('History');
  await ui.click('New check');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  const log = visitLogs.get(ui.doc);
  const logged = log.list().length;
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Delete a check/);
  assert.match(ui.screen.textContent, /change log .* has no delete/);
  await ui.click('Choose checks to delete');
  assert.match(ui.screen.textContent, /Which checks should go\?/);
  assert.match(ui.screen.textContent, /nothing here deletes one/);
  const [newest, , confirmBox] = ui.checks();
  ui.tick(newest);
  const { checkDate } = await import('../site/api/latest/results.mjs');
  const name = newest.attributes.get('aria-label').replace('Delete the check of ', '');
  assert.ok(ui.screen.textContent.includes('I understand the check of ' + name + ' will be deleted.'));
  await ui.click('Delete ticked checks');
  assert.match(ui.status.textContent, /Tick the box to confirm/);
  ui.tick(confirmBox);
  await ui.click('Delete ticked checks');
  assert.match(ui.screen.textContent, /How your data is stored/, 'back on My data');
  assert.match(ui.status.textContent, new RegExp('Deleted the check of ' + name + '\\. 1 check is kept\\.'));
  assert.ok(checkDate);
  assert.equal(log.list().length, logged, 'no entry deleted');
  await ui.click('History');
  assert.ok(ui.find('Open check 1'));
  assert.ok(!ui.find('Open check 2'));
});

test('History: Delete checks removes only the ticked check, and changing the ticks asks for the confirmation again', async t => {
  const ui = await visit(t);
  for (let i = 0; i < 3; i++) {
    if (i) { await ui.click('History'); await ui.click('New check'); }
    await ui.click('Fill with sample answers');
    await ui.click('Save encrypted check');
  }
  await ui.click('History');
  await ui.click('Delete checks');
  const [a, b, c, confirmBox] = ui.checks();
  const kept = [a, c].map(x => x.attributes.get('aria-label'));
  ui.tick(b);
  ui.tick(confirmBox);
  ui.tick(a); // a new tick clears the confirmation, which named one check
  assert.equal(confirmBox.checked, false);
  a.checked = false; a.emit('change');
  ui.tick(confirmBox);
  await ui.click('Delete ticked checks');
  assert.match(ui.screen.textContent, /Your checks/);
  assert.ok(ui.find('Open check 2') && !ui.find('Open check 3'));
  await ui.click('Delete checks');
  assert.deepEqual(ui.checks().slice(0, -1).map(x => x.attributes.get('aria-label')), kept);
});

test('Sharing: one tick selects every answer, and the screen says what file is made, where, for whom and what cannot be recalled', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Choose answers to share');
  const text = ui.screen.textContent;
  assert.match(text, /A new, readable text file is created/);
  assert.match(text, /only the answers you tick/);
  assert.match(text, /read access to that one file, as a Drive reader/);
  assert.match(text, /No email is sent/);
  assert.match(text, /cannot recall a copy they already made/);
  const [all, ...each] = ui.checks();
  assert.equal(each.length, questions.length);
  ui.tick(all);
  assert.ok(each.every(x => x.checked));
  each[0].checked = false; each[0].emit('change');
  assert.equal(all.checked, false);
  assert.equal(all.indeterminate, true);
  each[0].checked = true; each[0].emit('change');
  assert.equal(all.checked, true);
  await ui.click('Preview report');
  assert.ok(questions.every(q => ui.screen.textContent.includes(q.text)));
  assert.match(ui.screen.textContent, /When you grant read access:/);
  assert.ok(ui.screen.textContent.includes('The Google account ' + createRehearsal().recipient + ' can read that one file'));
});

test('Closing the tab saves the change log at once, and asks first only in the Google visit while a change is waiting', async t => {
  const rehearsal = await visit(t);
  await rehearsal.click('Review');
  const q = questions.find(x => x.type === 'boolean');
  rehearsal.tick(rehearsal.screen.controls().find(e => e.name === q.id && e.value === 'true'));
  const log = visitLogs.get(rehearsal.doc);
  assert.equal(log.pending, 1);
  const quiet = { preventDefault() { this.asked = true; } };
  rehearsal.win.handlers.beforeunload(quiet);
  assert.ok(!quiet.asked, 'the rehearsal keeps nothing past the tab: no question');
  rehearsal.win.handlers.pagehide();
  await log.settle();
  assert.equal(log.pending, 0, 'saved at once, without waiting for the pause');

  installDeviceStorage(t);
  mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Review');
  ui.tick(ui.screen.controls().find(e => e.name === q.id && e.value === 'true'));
  const live = visitLogs.get(ui.doc);
  assert.equal(live.pending, 1);
  const leaving = { preventDefault() { this.asked = true; } };
  ui.win.handlers.beforeunload(leaving);
  assert.ok(leaving.asked);
  assert.equal(leaving.returnValue, '');
  ui.win.handlers.pagehide();
  await live.settle();
  assert.equal(live.pending, 0);
  const after = { preventDefault() { this.asked = true; } };
  ui.win.handlers.beforeunload(after);
  assert.ok(!after.asked, 'nothing waiting: no question');
});

// Review HC57-2: the visit hands the entry log a sheet that can follow a spreadsheet set up again elsewhere (reopen and
// former, through the same gate as append), and the number of rows the log left out reaches History.
test('HC57-2: the entry sheet the visit attaches can reopen and read former spreadsheets, through the drive store', async t => {
  installDeviceStorage(t);
  mockGoogle(t);
  const ui = await visit(t, true);
  const log = visitLogs.get(ui.doc);
  const attach = log.attach;
  const sinks = [];
  log.attach = sink => { sinks.push(sink); return attach.call(log, sink); };
  await ui.click('Sign in with Google');
  await ui.click('Add information');
  const first = sections(questions)[0].questions[0];
  ui.enter(String(first.min), 'number');
  await log.flush(); await log.settle();
  assert.equal(log.status.state, 'saved');
  assert.equal(sinks.length, 1);
  const [sink] = sinks;
  assert.equal(typeof sink.reopen, 'function', 'reopen is passed to the log');
  assert.equal(typeof sink.former, 'function', 'former is passed to the log');
  assert.deepEqual(await sink.reopen(), { changed: false }, 'the drive store\'s reopen: the pointer has not moved');
  assert.deepEqual(await sink.former(), { items: [], unreadable: 0 }, 'the drive store\'s former: no earlier spreadsheet');
});

test('HC57-2: History says how many rows of the change log were left out, from the entry log', async t => {
  installDeviceStorage(t);
  mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  const log = visitLogs.get(ui.doc);
  await ui.click('History');
  assert.doesNotMatch(ui.screen.textContent, /could not be checked/);
  Object.defineProperty(log, 'skipped', { configurable: true, get: () => [{ id: 'edited-row', message: 'not a valid entry' }, { id: 'old-row', message: 'not sealed' }] });
  await ui.click('Refresh history');
  assert.match(ui.screen.textContent, /2 older or edited rows in your change log could not be checked and are not shown\./);
});

// Review HC57 nit: Save encrypted check shown while every answer was recent, then pressed once one is more than four
// weeks old (the page left open): it saves nothing and asks again.
test('HC57: Save encrypted check pressed after an answer became old asks again and saves nothing', async t => {
  installDeviceStorage(t);
  const { sim } = mockGoogle(t);
  const day = 864e5, real = Date.now;
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn(); await seed.grantDrive();
  const [{ response }] = syntheticUsers(questions, 1, 2026);
  await seed.save({ ...response, savedAt: new Date(real() - 27 * day).toISOString() });
  await seed.signOut();
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Review');
  // A changed answer, today, so the latest values differ from the check and a new check is offered.
  const q = questions.find(x => x.type === 'number');
  await ui.click('Change: ' + q.text);
  ui.enter(String(response.answers[q.id] === q.max ? q.min : q.max), 'number');
  const log = visitLogs.get(ui.doc);
  await log.flush(); await log.settle();
  assert.ok(ui.find('Save encrypted check'), ui.screen.textContent.slice(0, 300));
  Date.now = () => real() + 2 * day; // two days later: the other 17 answers are now 29 days old
  try { await ui.click('Save encrypted check'); } finally { Date.now = real; }
  assert.match(ui.screen.textContent, /first confirm or change the 17 answers asked again above/);
  assert.ok(!ui.find('Save encrypted check'));
  const after = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await after.signIn(); await after.grantDrive();
  assert.equal((await after.history()).length, 1, 'no new check');
});

// Plan item B7: Import measurements in My data, in the rehearsal: the chosen file is read in this tab (FileReader),
// the dates are ambiguous until the person picks the format, Import records the values in the change log (in memory),
// and History shows them as a chart and in Every change. No network call (visit() checks).
test('My data: import measurements from a chosen CSV in the rehearsal; History charts them and Every change lists them', async t => {
  const prior = globalThis.FileReader;
  globalThis.FileReader = class { readAsText(f) { this.result = f.text; queueMicrotask(() => this.onload()); } };
  t.after(() => { if (prior === undefined) delete globalThis.FileReader; else globalThis.FileReader = prior; });
  const ui = await visit(t);
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Import measurements/);
  assert.match(ui.screen.textContent, /The file is read in your browser only: it is not uploaded or kept\./);
  assert.match(ui.screen.textContent, /imported values stay in this tab's memory only/);
  const file = ui.screen.controls().find(e => e.id === 'import-file');
  file.files = [{ name: 'weights.csv', size: 80, text: 'Date,Weight (kg),Note\n03/01/2026,82.4,=SUM(A1)\n04/01/2026,82.1,\n05/01/2026,n/a,\n' }];
  await file.emit('change');
  assert.match(ui.screen.textContent, /Choose the date format/);
  assert.ok(!ui.find(/^Import \d+ values?$/), 'nothing to import while the dates are ambiguous');
  const format = ui.screen.controls().find(e => e.id === 'import-date-format');
  format.value = 'dmy';
  await format.emit('change');
  assert.match(ui.screen.textContent, /2 values to import from 3 rows\./);
  assert.match(ui.screen.textContent, /1 row or value skipped/);
  assert.match(ui.screen.textContent, /Line 4, Weight \(kg\): "n\/a" is not a number\./);
  const log = visitLogs.get(ui.doc);
  const before = log.list().length;
  await ui.click('Import 2 values');
  const imported = log.list().filter(e => e.source === 'import');
  assert.equal(log.list().length, before + 2);
  assert.deepEqual(imported.map(e => [e.kind, e.target, e.value]), [['measure', 'weight_kg', 82.4], ['measure', 'weight_kg', 82.1]]);
  assert.match(ui.screen.textContent, /Imported 2 values\. In this rehearsal they are kept in this tab only\./);
  assert.equal(log.status.memory, true);
  // The same file again: both values are already there.
  await file.emit('change');
  const again = ui.screen.controls().find(e => e.id === 'import-date-format');
  again.value = 'dmy';
  await again.emit('change');
  assert.match(ui.screen.textContent, /0 values to import from 3 rows\. 2 values are already in your data/);
  await ui.click('History');
  assert.match(ui.screen.textContent, /Your measurements/);
  assert.match(ui.screen.textContent, /Weight Latest 82\.1 kg, 4 Jan 2026 · 2 readings/);
  assert.match(ui.screen.textContent, /Weight82\.4 kg \(imported, 3 Jan 2026\)Import/);
});

test('B10 Your questions in the rehearsal: hide, change and add, kept in this tab; Review asks the person\'s set; History shows the added answers', async t => {
  const ui = await visit(t);
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Your questions/);
  assert.match(ui.screen.textContent, /The template's questions, as they are\. Hide, change or add questions: kept in this tab only in the rehearsal\./);
  await ui.click('Change your questions');
  assert.match(ui.screen.textContent, /in this tab only \(rehearsal: nothing goes to Drive, and a reload clears them\)/);
  assert.doesNotMatch(ui.screen.textContent, /false|null/, 'no stray false or null written into the page');
  const caffeine = questions.find(q => q.id === 'caffeine_drinks'), sleep = questions.find(q => q.id === 'sleep_hours');
  await ui.click('Hide: ' + caffeine.text);
  assert.match(ui.status.textContent, /Hidden: .*Its answers so far are kept\./);
  // Change a template question: a narrower range is kept; a wider one is refused and nothing changes.
  await ui.click('Change: ' + sleep.text);
  const byId = prefix => ui.screen.controls().filter(e => e.tagName === 'INPUT' && String(e.id).startsWith(prefix));
  byId('yq-min')[0].value = '-1';
  await ui.click('Save change');
  assert.match(ui.status.textContent, /can be narrowed, from 0 to 16 at most/);
  byId('yq-text')[0].value = 'Hours of sleep on a usual night? (fictional)';
  byId('yq-min')[0].value = '4';
  byId('yq-max')[0].value = '12';
  await ui.click('Save change');
  assert.match(ui.status.textContent, /^Changed: Hours of sleep on a usual night\? \(fictional\)/);
  // Add a question of your own.
  await ui.click('Add a question');
  byId('yq-text')[0].value = 'How many flights of stairs did you climb today?';
  byId('yq-min')[0].value = '0';
  byId('yq-max')[0].value = '50';
  byId('yq-step')[0].value = '1';
  byId('yq-unit')[0].value = 'flights';
  // This test page has no body map (no fetch): no areas to offer. The browser check adds one.
  assert.ok(!ui.find('Add a body area'));
  await ui.click('Add question');
  assert.match(ui.status.textContent, /Added: How many flights of stairs did you climb today\?/);
  assert.match(ui.screen.textContent, /1 hidden, 1 changed, 1 of your own\./);
  const own = visitQuestions.get(ui.doc);
  await own.settle();
  assert.equal(own.status.state, 'saved');
  assert.equal(own.status.memory, true);
  assert.match(ui.screen.textContent, /Kept in this tab \d\d:\d\d \(rehearsal: not saved to Drive\)/);
  const id = 'my-how-many-flights-of-stairs-did-you';
  assert.deepEqual(own.document.added.map(a => [a.id, a.type, a.min, a.max, a.unit]), [[id, 'number', 0, 50, 'flights']]);

  // Review asks the person's set: 17 template questions (one hidden) and their own.
  await ui.click('Review');
  assert.match(ui.screen.textContent, /To answer · 18/);
  const inputs = ui.screen.controls().filter(e => e.tagName === 'INPUT');
  assert.ok(!inputs.some(e => e.name === 'caffeine_drinks'), 'a hidden question is not asked');
  assert.ok(ui.screen.textContent.includes('Hours of sleep on a usual night? (fictional)'));
  const stairs = inputs.find(e => e.name === id);
  assert.ok(stairs, 'the added question is asked');
  stairs.value = '7';
  await stairs.emit('change');
  const log = visitLogs.get(ui.doc);
  const entry = log.list().find(e => e.target === id);
  assert.deepEqual([entry.kind, entry.value, entry.source], ['answer', 7, 'edit']);
  // The full check still needs the template's 18, including the one hidden, which has no value to carry.
  assert.match(ui.screen.textContent, /needs the 17 still unanswered/);
  await log.flush(); await log.settle();

  // History: the change log names the added question.
  await ui.click('History');
  assert.match(ui.screen.textContent, /How many flights of stairs did you climb today\?/);
  assert.match(ui.screen.textContent, /set to 7 flights/);
});

// Plan item B6, phase 1: give an agent access, in the rehearsal, with a fictional Example agent made in the page.
test('My data: give an Example agent access, check its fingerprint, see the grant as text and QR, mark it revoked', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Give an agent access/);
  assert.match(ui.screen.textContent, /It is off until you do/);
  assert.match(ui.screen.textContent, /No agent has been given access/);
  await ui.click('Give an agent access');
  assert.match(ui.screen.textContent, /cannot scan a QR code here, so paste/, 'no BarcodeDetector: paste only');
  const area = () => ui.screen.controls().find(e => e.tagName === 'TEXTAREA');
  await ui.click('Check this key');
  assert.match(ui.status.textContent, /not an agent key/);
  await ui.click('Example agent');
  assert.match(area().value, /^hcak1\./);
  assert.match(ui.status.textContent, /fictional example agent/);
  const { parseAgentKey, openGrant, verifyGrant } = await import('../site/api/latest/agent-grants.mjs');
  const agent = await parseAgentKey(area().value);
  await ui.click('Check this key');
  assert.match(ui.screen.textContent, /Check the agent/);
  assert.match(ui.screen.textContent, /Example agent: a fictional key/);
  assert.ok(ui.screen.textContent.includes(agent.fingerprint.match(/.{4}/g).join(' ')), 'the full fingerprint in groups of four');
  assert.ok(ui.screen.textContent.includes('This gives that agent the key to all your health data in this site. Anything it decrypts is sent to that agent\'s provider (for example Anthropic or OpenAI).'));
  assert.match(ui.screen.textContent, /only a key rotation \(coming later\) shuts it out/);
  await ui.click('Give access');
  assert.match(ui.status.textContent, /Tick the box to confirm/);
  ui.tick(ui.checks()[0]);
  await ui.click('Give access');
  assert.match(ui.screen.textContent, /Hand this grant to Example agent/);
  const grant = JSON.parse(area().value);
  assert.equal(grant.kind, 'health-check-grant');
  assert.equal(grant.to, agent.fingerprint);
  assert.match(ui.screen.textContent, /the example agent opened the grant with its own private key/);
  const svg = ui.screen.controls().find(e => e.tagName === 'SVG');
  assert.ok(svg, 'a QR code');
  assert.match(svg.attributes.get('aria-label'), /QR code of the grant for Example agent/);
  assert.ok(ui.find('Copy the grant'));
  await ui.click('Back to My data');
  assert.match(ui.screen.textContent, /Example agent/);
  assert.match(ui.screen.textContent, /given /);
  await ui.click('Mark revoked');
  assert.match(ui.screen.textContent, /does NOT take back the key/);
  ui.tick(ui.checks()[0]);
  await ui.click('Mark revoked');
  assert.match(ui.screen.textContent, /marked revoked/);
  assert.match(ui.status.textContent, /still holds the key/);
  assert.ok(!ui.find('Mark revoked'));
  assert.ok(openGrant && verifyGrant);
});

// A site built from the template, with agent access off (the shared default; this template's own site turns it on in
// site/js/site-settings.mjs, Dinis Cruz, 14 Dec 2026): set here for the test, put back after it.
function familySiteOff(t) {
  const was = getConfig();
  configure({ ...was, agentAccess: false });
  t.after(() => configure(was));
}

test('this template\'s live Google visit has agent access on: My data offers it, with the warning and the Google line (Dinis Cruz, 14 Dec 2026)', async t => {
  assert.equal(getConfig().agentAccess, true, 'site-settings.mjs, applied by api.mjs');
  mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('My data');
  assert.match(ui.screen.textContent, /An AI agent you use/);
  assert.doesNotMatch(ui.screen.textContent, /Agent access is off on this site/);
  assert.ok(ui.find('Give an agent access'));
  assert.match(ui.screen.textContent, /How agent access works, step by step/, 'the link to /agent-access/');
  const agent = await createAgentKey('Test agent');
  await ui.click('Give an agent access');
  assert.ok(!ui.find('Example agent'), 'no fictional agent on the live visit');
  ui.screen.controls().find(e => e.tagName === 'TEXTAREA').value = agent.text;
  await ui.click('Check this key');
  assert.match(ui.screen.textContent, /This gives that agent the key to all your health data in this site\. Anything it decrypts is sent to that agent's provider \(for example Anthropic or OpenAI\)\. You cannot take a key back once given; marking it revoked stops this site listing it, and only a key rotation \(coming later\) shuts it out\./);
  assert.match(ui.screen.textContent, /Google's rules for this site's access to your Drive still apply to this site; once the agent holds your key, what it does with your data is between you and that agent's provider\./);
  assert.ok(ui.find('Give access'));
});

test('agent access is off on the live Google visit unless config.agentAccess is true: one line, no buttons, no grants file (v0.5)', async t => {
  familySiteOff(t);
  const google = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Agent access is off on this site\./);
  for (const label of ['Give an agent access', 'Example agent', 'Check this key', 'Give access', 'Mark revoked']) assert.ok(!ui.find(label), `no ${label} button on the live visit`);
  assert.doesNotMatch(ui.screen.textContent, /An AI agent you use/, 'only the one line');
  // Only a search for an existing grants file (review HC68-1): never a read of one, never a write.
  const named = google.urls.filter(u => decodeURIComponent(u).includes('grants.json'));
  assert.ok(named.length > 0 && named.every(u => !u.includes('alt=media') && new URL(u).pathname === '/drive/v3/files'), 'searches only');
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /AGENT_ACCESS_LIVE/, 'the page follows the configuration, not a constant of its own');
  assert.match(src, /getConfig\(\)\.agentAccess === true/);
  // The rehearsal turns it on for its own in-memory store only, beside the rehearsal's in-memory Google.
  assert.match(src, /env: sim\.driveEnv, [^\n]*\n\s*config: \{ \.\.\.getConfig\(\), agentAccess: agentsOn\(\) \}/);
});

test('agent access off on the live visit: a grant given while it was on is listed, and can be marked revoked (review HC68-1)', async t => {
  familySiteOff(t);
  const google = mockGoogle(t);
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  // The same account, on a site that had agent access on (v0.4): a fictional agent was given access there.
  const before = createDriveStore({ clientId: google.sim.driveClientId, env: google.sim.driveEnv, questions,
    config: { ...getConfig(), agentAccess: true }, deviceKeys: memoryDeviceStore(), deviceName: 'Older browser' });
  await before.signIn();
  await before.grantDrive();
  const agent = await createAgentKey('Older agent');
  await before.grantAgent(agent.text);
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Agent access is off on this site\./);
  assert.match(ui.screen.textContent, /Older agent/);
  assert.match(ui.screen.textContent, /given your data key while agent access was on/);
  for (const label of ['Give an agent access', 'Example agent', 'Check this key', 'Give access']) assert.ok(!ui.find(label), `no ${label} button`);
  await ui.click('Mark revoked');
  assert.match(ui.screen.textContent, /does NOT take back the key/);
  ui.tick(ui.checks()[0]);
  await ui.click('Mark revoked');
  assert.match(ui.screen.textContent, /marked revoked/);
  assert.ok(!ui.find('Mark revoked'));
  assert.match(ui.screen.textContent, /Agent access is off on this site\./);
});

// Dinis Cruz, 14 Dec 2026: "yes add a label for the device": the person renames this device in My data, Your keys.
test('My data: rename this device; the new name shows in Your devices, and a bad name is refused', async t => {
  const ui = await visit(t);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('My data');
  assert.match(ui.screen.textContent, /Rehearsal browser \(this device\)/);
  await ui.click('Rename this device');
  assert.match(ui.screen.textContent, /Letters, digits and spaces, up to 40 characters/);
  const field = () => ui.screen.controls().find(e => e.tagName === 'INPUT' && e.attributes.get('id') === 'device-label');
  assert.equal(field().value, 'Rehearsal browser');
  field().value = 'Dad\'s <phone>';
  await ui.click('Save the name');
  assert.match(ui.status.textContent, /letters, digits and spaces only/i);
  field().value = '  Kitchen   tablet ';
  await ui.click('Save the name');
  assert.match(ui.status.textContent, /This device is now called Kitchen tablet\./);
  assert.match(ui.screen.textContent, /Kitchen tablet \(this device\)/);
  assert.doesNotMatch(ui.screen.textContent, /Rehearsal browser/);
});

// Checking your sign-in (found live on a family site): with the sign-in flag, the page no longer draws the sign-in card
// while it waits for Google to answer about the sign-in this browser kept; the card comes only once nothing was found.
// The wait is bounded: 8 seconds (resumeWithin, v0.6).
const SIGN_IN_CARD = /Sign in with Google|Continue as before/;
async function until(check, what) {
  for (let i = 0; i < 2000; i++) {
    if (check()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail('Timed out waiting for ' + what);
}
// Hold the page's 8 second timers (the resume bound) until fire(); every other timer runs as usual.
function holdResumeTimer(t) {
  const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  const held = new Map(), cleared = [];
  let next = 0;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    if (ms !== 8000) return realSet(fn, ms, ...args);
    const id = { held: ++next };
    held.set(id, fn);
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => {
    if (id && typeof id === 'object' && 'held' in id) { cleared.push(id.held); held.delete(id); return; }
    return realClear(id);
  });
  return { held, cleared, fire() { const fns = [...held.values()]; held.clear(); for (const fn of fns) fn(); } };
}
async function keptSignIn(t, options) {
  const device = installDeviceStorage(t);
  const google = mockGoogle(t, options);
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  assert.ok(device.items.has(SIGNED_IN_FLAG) && device.items.has('g17.device.v1.' + driveClientId));
  return { device, google };
}

test('Checking your sign-in: with the flag and a slow Google, no sign-in card until the kept sign-in answers', async t => {
  const { google } = await keptSignIn(t);
  let answer;
  google.state.userinfo = new Promise(resolve => { answer = resolve; });
  const ui = await visit(t, true, liveOrigin, '', { hold: true });
  await until(() => /Checking for a session/.test(ui.status.textContent), 'the resume step');
  assert.match(ui.screen.textContent, /Checking your sign-in in this browser\. This takes a few seconds\./);
  assert.match(ui.screen.textContent, /Use sample data/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD, 'no sign-in card while Google is asked');
  assert.ok(!ui.find('Sign in with Google') && !ui.find('Continue as before'));
  answer();
  await ui.mounted;
  assert.match(ui.session.textContent, /Signed in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  assert.doesNotMatch(ui.screen.textContent, /Checking your sign-in/);
});

test('Checking your sign-in: with the flag, nothing kept and the silent sign-in refused, the sign-in card appears', async t => {
  const device = installDeviceStorage(t);
  device.items.set(SIGNED_IN_FLAG, String(Date.now() - 60_000));
  const { ids } = mockGoogle(t, { id: 'reject' });
  const ui = await visit(t, true, liveOrigin, '', { hold: true });
  await until(() => ui.screen.children.length, 'the first screen');
  assert.match(ui.screen.textContent, /Checking your sign-in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  await ui.mounted;
  assert.equal(ids.prompt, 1, 'the silent sign-in was tried');
  assert.ok(ui.find('Continue as before'));
  assert.doesNotMatch(ui.screen.textContent, /Checking your sign-in/);
  assert.equal(ui.session.textContent, '');
  assert.equal(ui.status.textContent, '');
});

test('Checking your sign-in: with no flag the sign-in card is drawn at once, and Google is asked nothing', async t => {
  installDeviceStorage(t);
  const { ids, urls, prompts } = mockGoogle(t, { id: 'success' });
  const ui = await visit(t, true, liveOrigin, '', { hold: true });
  await until(() => ui.screen.children.length, 'the first screen');
  assert.match(ui.screen.textContent, /Sign in with Google/);
  assert.doesNotMatch(ui.screen.textContent, /Checking your sign-in/);
  await ui.mounted;
  assert.ok(ui.find('Sign in with Google'));
  assert.equal(ids.prompt, 0);
  assert.deepEqual(urls, []);
  assert.deepEqual(prompts, []);
});

test('Checking your sign-in: a kept sign-in with no answer in 8 seconds gives the sign-in card; its late answer signs nobody in', async t => {
  const { google } = await keptSignIn(t, { id: 'reject' });
  const timers = holdResumeTimer(t);
  let answer;
  google.state.userinfo = new Promise(resolve => { answer = resolve; });
  const ui = await visit(t, true, liveOrigin, '', { hold: true });
  await until(() => timers.held.size === 1, 'the 8 second bound');
  assert.match(ui.screen.textContent, /Checking your sign-in/);
  assert.doesNotMatch(ui.screen.textContent, SIGN_IN_CARD);
  timers.fire();
  await ui.mounted;
  assert.deepEqual(timers.cleared, [1], 'the bound is cleared once, after it fired');
  assert.equal(google.ids.prompt, 1, 'then the silent sign-in, refused here');
  assert.ok(ui.find('Continue as before'));
  assert.equal(ui.session.textContent, '');
  // Google answers at last: ignored.
  google.state.userinfo = null;
  answer();
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.session.textContent, '', 'a late answer signs nobody in');
  assert.ok(ui.find('Continue as before'));
  await ui.click('Continue as before');
  assert.match(ui.session.textContent, /Signed in/, 'the card still works');
});

// B19 (Dinis, 14 Dec 2026: "I just click on history and I got the pop-up ... I didn't go into history ... still on
// review"): a page chosen while the data opens becomes the current page at once, with the loading on it, and opens there.
test('B19: History chosen while the data is still opening is the current page at once, and opens when the data is there', async t => {
  const google = mockGoogle(t);
  const ui = await visit(t, true);
  let release;
  google.state.drive = new Promise(resolve => { release = resolve; });
  const opening = ui.button('Sign in with Google').emit('click');
  const current = () => ui.steps.children.find(b => b.attributes.get('aria-current') === 'step')?.children.at(-1);
  for (let i = 0; i < 50 && !ui.steps.children.length; i++) await new Promise(resolve => setImmediate(resolve));
  // (This test DOM has no .paper, so the first step is the Questionnaire rather than Digital Me.)
  assert.match(current(), /^(Digital Me|Questionnaire)$/, 'the visit steps are there while the data opens, on the page being opened');
  assert.match(ui.status.textContent, /Connecting to Google Drive|Waiting for/);
  const history = ui.steps.children.find(b => b.children.at(-1) === 'History');
  assert.ok(!ui.steps.inert, 'the steps can be used while the data opens');
  history.emit('click');
  assert.equal(current(), 'History', 'the chosen page is highlighted at once');
  assert.match(ui.screen.textContent, /History/);
  assert.doesNotMatch(ui.screen.textContent, /Your checks/);
  release();
  google.state.drive = null;
  await opening;
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(current(), 'History');
  assert.match(ui.screen.textContent, /Your checks/, 'History shows its content once the data is there');
});

test('B19: the data is read from Drive once after sign-in; moving between pages reads nothing again', async t => {
  const google = mockGoogle(t);
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  await first.click('End session');
  await first.click('End and clear');
  const ui = await visit(t, true);
  await ui.click('Sign in with Google');
  // My data reads the sheet as stored once, the first time it opens.
  await ui.click('My data');
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  const reads = google.urls.length;
  for (const page of ['Digital Me', 'Review', 'History', 'Sharing', 'My data', 'History', 'Digital Me', 'My data']) {
    const button = ui.steps.children.find(b => b.children.at(-1) === page) || ui.steps.children.find(b => b.children.at(-1) === 'Questionnaire' && page === 'Digital Me');
    if (!button) continue;
    await button.emit('click');
  }
  await ui.click('History');
  assert.match(ui.screen.textContent, /Your checks/);
  assert.equal(google.urls.length, reads, 'no Drive or Sheets request on a page switch: ' + google.urls.slice(reads).join(', '));
  // An explicit refresh reads again.
  await ui.click('Refresh history');
  assert.ok(google.urls.length > reads);
});

// The visit's own moments on the timeline (B20, admin/timeline/): recorded through the mark visit-page.mjs passes in.
// Only fixed names; as detail only a count or one of the fixed page names, never an answer, rating, email or name.
const MARK_NAMES = new Set(['sign-in done', 'sign-in resumed', 'silent sign-in done', 'drive connected', 'history read',
  'ratings read', 'entries read', 'keys read', 'page drawn']);
function recorder() {
  const marks = [];
  return { marks, mark: (name, detail) => { marks.push([name, detail]); }, names: () => marks.map(([name]) => name) };
}
function assertSafeMarks(marks) {
  assert.ok(marks.length > 0);
  for (const [name, detail] of marks) {
    assert.ok(MARK_NAMES.has(name), 'a fixed mark name: ' + name);
    assert.equal(safeText(name), name, 'the timeline keeps the name as given');
    if (name === 'page drawn') assert.ok(TIMELINE_PAGES.includes(detail), 'a fixed page name: ' + detail);
    else assert.ok(detail === undefined || (typeof detail === 'number' && Number.isFinite(detail)), name + ': a count or nothing');
  }
}

test('timeline marks (B20): the live sign-in, save, History and My data record the visit\'s moments in order, and nothing personal', async t => {
  const rec = recorder();
  mockGoogle(t);
  const ui = await visit(t, true, liveOrigin, '', { mark: rec.mark });
  assert.deepEqual(rec.marks, [], 'nothing before sign-in');
  await ui.click('Sign in with Google');
  assert.deepEqual(rec.names(), ['sign-in done', 'drive connected', 'history read', 'entries read', 'keys read', 'page drawn']);
  assert.deepEqual(rec.marks.find(([n]) => n === 'history read'), ['history read', 0]);
  assert.deepEqual(rec.marks.at(-1), ['page drawn', 'digital-me']);
  rec.marks.length = 0;
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  assert.deepEqual(rec.names(), ['page drawn', 'history read', 'ratings read', 'entries read', 'keys read', 'page drawn']);
  assert.deepEqual(rec.marks.find(([n]) => n === 'history read'), ['history read', 1], 'the count of saved checks');
  assert.deepEqual(rec.marks.map(([, d]) => d).filter(d => typeof d === 'string'), ['review', 'history']);
  await ui.click('My data');
  assert.deepEqual(rec.marks.at(-1), ['page drawn', 'my-data']);
  assertSafeMarks(rec.marks);
  const text = JSON.stringify(rec.marks);
  assert.doesNotMatch(text, /@/, 'no email');
  for (const q of questions) assert.ok(!text.includes(q.id), 'no question id: ' + q.id);
});

test('timeline marks (B20): a sign-in kept in this browser is marked as resumed, with no pop-up sign-in mark', async t => {
  await keptSignIn(t);
  const rec = recorder();
  await visit(t, true, liveOrigin, '', { mark: rec.mark });
  assert.equal(rec.names()[0], 'sign-in resumed');
  assert.ok(!rec.names().includes('sign-in done'));
  assert.ok(rec.names().includes('drive connected') && rec.names().includes('history read'));
  assertSafeMarks(rec.marks);
});

test('timeline marks (B20): the rehearsal marks its pages, and a visit with no recorder or a failing one still opens', async t => {
  const rec = recorder();
  const ui = await visit(t, false, liveOrigin, '', { mark: rec.mark });
  await ui.click('Add information');
  await ui.click('Review');
  assertSafeMarks(rec.marks);
  assert.ok(rec.names().includes('page drawn'));
  const broken = await visit(t, false, liveOrigin, '', { mark: () => { throw Error('timeline down'); } });
  await broken.click('Add information');
  await broken.click('Review');
  assert.match(broken.screen.textContent, /To answer/);
});

// ---- T-18 (ChatGPT review of the first visit, 14 Dec 2026, docs/design/2026-12-14-t18-first-visit-google.md) ----

test('T-18 point 2: the Google entry puts the shared-computer line next to the action, with the full explanation below', async t => {
  mockGoogle(t);
  const ui = await visit(t, true);
  const text = ui.screen.textContent;
  const line = 'Shared computer? Use sample data, or end your session and sign out of Google when you finish.';
  assert.ok(text.includes(line));
  assert.ok(text.indexOf('Use sample data') < text.indexOf(line), 'after the actions');
  assert.ok(text.indexOf(line) < text.indexOf('On a shared or public computer'), 'before the full explanation, which stays');
});

test('T-18 point 3: an empty account says No entries yet with one Add information; the first entry ends that', async t => {
  const plain = await visit(t);
  assert.match(plain.screen.textContent, /No entries yet/);
  assert.equal(plain.screen.controls().filter(e => e.tagName === 'BUTTON' && e.textContent === 'Add information').length, 1);
  const ui = await deskVisit(t);
  const adds = () => ui.screen.controls().filter(e => e.tagName === 'BUTTON' && e.textContent === 'Add information').length;
  assert.match(ui.screen.textContent, /Right knee · No rating yet/);
  assert.match(ui.screen.textContent, /Your statsNo entries yet/);
  assert.equal(adds(), 1, 'one Add information, beside No entries yet');
  await ui.rate(6);
  assert.doesNotMatch(ui.screen.textContent, /No entries yet/, 'an entry now exists');
  assert.match(ui.screen.textContent, /Your statsNo checks yet/);
  await ui.tap('01Digital Me');
  assert.equal(adds(), 2, 'with an entry, Digital Me offers Add information again');
});

test('T-18 point 4: the questionnaire map is This check, with a way back to the dated values on Digital Me', async t => {
  const ui = await deskVisit(t);
  await ui.tap('Add information');
  assert.match(ui.panel.textContent, /^This check/);
  const back = ui.panel.controls().find(e => e.tagName === 'BUTTON' && e.textContent === 'See your dated values on Digital Me');
  assert.ok(back);
  await back.emit('click');
  assert.match(ui.screen.textContent, /Digital MeTap a body area/);
});

test('T-18 point 6: Sharing says when later entries are not in the check, and counts what goes with the selection', async t => {
  const ui = await deskVisit(t);
  await ui.rate(6);
  await ui.tap('Fill with sample answers');
  await ui.tap('Save encrypted check');
  await ui.tap('04Sharing');
  assert.doesNotMatch(ui.screen.textContent, /Save a new check to include later entries/, 'nothing newer than the check');
  const goes = () => ui.screen.textContent.match(/Goes with this selection: [^.]*\.|No answer ticked yet\./)?.[0];
  assert.equal(goes(), 'No answer ticked yet.');
  const ticks = () => ui.screen.controls().filter(e => e.type === 'checkbox');
  const first = ticks()[1];
  first.checked = true;
  first.emit('change');
  assert.equal(goes(), 'Goes with this selection: 1 answer · 1 rating · 0 earlier checks.');
  await ui.rate(4);
  await ui.tap('04Sharing');
  assert.match(ui.screen.textContent, /Your newest check is from \d{1,2} \w{3}\. Save a new check to include later entries\. Go to Review/);
  await ui.tap('Choose check 1');
  assert.match(ui.screen.textContent, /This check is from \d{1,2} \w{3}\. Save a new check to include later entries\. Go to Review/);
  await ui.tap('Go to Review');
  assert.match(ui.screen.textContent, /All answers current\. Save a check to share these updates\./);
});

// v0.8: a free-text answer (type 'text'), such as an optional note. Fictional words only.
const textArea = (ui, id) => ui.screen.controls().find(e => e.tagName === 'TEXTAREA' && e.name === id);
const findAll = (node, test) => [...(test(node) ? [node] : []), ...(node.children || []).flatMap(c => typeof c === 'object' ? findAll(c, test) : [])];

test('Text answers: a note of your own is a labelled text area with a live count, saved as an entry, cleared by emptying it', async t => {
  const ui = await visit(t);
  const own = visitQuestions.get(ui.doc);
  const id = own.add({ text: 'Anything else about today? (fictional)', type: 'text', maxLength: 500, placeholder: 'For example: a long walk' });
  await own.settle();
  await ui.click('Review');
  // The note is asked, but optional: it is not counted among the questions to answer.
  assert.match(ui.screen.textContent, /To answer · 18/);
  const area = textArea(ui, id);
  assert.ok(area, 'a text area for the note');
  assert.equal(area.attributes.get('placeholder'), 'For example: a long walk');
  const label = findAll(ui.screen, e => e.tagName === 'LABEL' && e.attributes.get('for') === area.id)[0];
  assert.equal(label.textContent, 'Anything else about today? (fictional)', 'labelled by the question');
  const count = findAll(ui.screen, e => e.attributes?.get('id') === area.id + '-count')[0];
  assert.equal(count.textContent, '0 of 500');
  assert.ok(area.attributes.get('aria-describedby').split(' ').includes(count.attributes.get('id')));

  const note = '  Walked 😀 <b>far</b>\r\nthen rested\t(fictional)  ';
  const tidy = 'Walked 😀 <b>far</b>\nthen rested\t(fictional)';
  area.value = note;
  area.emit('input');
  assert.equal(count.textContent, [...tidy].length + ' of 500', 'counted live, in characters as the person sees them');
  const log = visitLogs.get(ui.doc);
  assert.equal(log.list().filter(e => e.target === id).length, 0, 'typing alone saves nothing');
  area.emit('change');
  const [entry] = log.list().filter(e => e.target === id);
  assert.deepEqual([entry.kind, entry.value, entry.previous, entry.source], ['answer', tidy, null, 'edit'], 'the same autosave entry log, tidied');
  await log.flush(); await log.settle();
  assert.equal(log.status.state, 'saved');
  // Shown as text: the angle brackets stay characters in a text node.
  assert.ok(ui.screen.textContent.includes(tidy));
  const shown = findAll(ui.screen, e => e.tagName === 'STRONG' && e.textContent === tidy)[0];
  assert.ok(shown && shown.children.every(c => typeof c === 'string'), 'a text node, never markup');

  // Too long: refused with the reason, nothing recorded.
  await ui.click('Change: Anything else about today? (fictional)');
  const again = textArea(ui, id);
  assert.equal(again.value, tidy, 'the note as given');
  again.value = 'a'.repeat(501);
  again.emit('input');
  assert.equal(findAll(ui.screen, e => e.attributes?.get('id') === again.id + '-count')[0].textContent, '501 of 500');
  again.emit('change');
  assert.match(ui.status.textContent, /Please keep it to 500 characters or fewer\./);
  assert.equal(log.list().filter(e => e.target === id).length, 1);
  // Emptied: one entry with no value, the note before as its previous value.
  again.value = '  \r\n ';
  again.emit('change');
  const cleared = log.list().filter(e => e.target === id).at(-1);
  assert.deepEqual([cleared.value, cleared.previous], [null, tidy]);
  await log.flush(); await log.settle();
});

const noteQ = Object.freeze({ id: 'note', section: 'Wellbeing', text: 'Anything else to note? (fictional)', type: 'text', unit: '', confidential: false });
test('Text answers in Sharing: Select all leaves the note out; ticked, it goes in full, in the preview and in the link', async t => {
  const qs = [...questions, noteQ];
  const ui = await visit(t, false, liveOrigin, '', { qs });
  await ui.click('Fill with sample answers');
  const area = textArea(ui, 'note');
  assert.ok(area, 'the template note is asked in Review');
  const note = 'Fictional: knee better after the 😀 long walk.\nSlept well.';
  area.value = note;
  area.emit('change');
  await ui.click('Save encrypted check');
  await ui.click('Choose answers to share');
  const [all, ...each] = ui.checks();
  assert.equal(each.length, qs.length);
  const noteBox = each.find(b => b.name === 'note');
  assert.match(ui.screen.textContent, /not part of Select all/);
  assert.ok(ui.screen.textContent.includes(note), 'the note in full beside its tick');
  ui.tick(all);
  assert.ok(each.filter(b => b !== noteBox).every(b => b.checked), 'every other answer ticked');
  assert.equal(noteBox.checked, false, 'the note is not');
  assert.equal(all.checked, true, 'Select all is whole without the note');
  await ui.click('Preview report');
  assert.ok(!ui.screen.textContent.includes('Slept well'), 'not in the report unless ticked');
  const link = () => findAll(ui.screen, e => e.tagName === 'PRE')[0].textContent.match(/#d=([A-Za-z0-9_.-]+)$/)[1];
  assert.ok(!('note' in decodePayload(link(), qs, AREA_MAP).c.at(-1).a), 'nor in the link');

  await ui.click('Edit selection');
  const box = ui.checks().find(b => b.name === 'note');
  ui.tick(box);
  await ui.click('Preview report');
  assert.ok(ui.screen.textContent.includes(noteQ.text + '  ' + note), 'in the preview, in full');
  assert.equal(decodePayload(link(), qs, AREA_MAP).c.at(-1).a.note, note, 'in the link, exactly');
});

// Review HC74-4: with the history included, ticking a note also sends each earlier check's note, so the tick lists them
// in full with their dates, as text nodes, as the review screen lists every earlier check (HC71-1).
test('Text answers in Sharing: the note\'s tick lists the earlier checks\' notes it would also send', async t => {
  const qs = [...questions, noteQ];
  const ui = await visit(t, false, liveOrigin, '', { qs });
  await ui.click('Fill with sample answers');
  const first = 'Fictional: the <b>first</b> note.', second = 'Fictional: the second note.';
  let area = textArea(ui, 'note');
  area.value = first;
  area.emit('change');
  await ui.click('Save encrypted check');
  await ui.click('Review');
  await ui.click('Change: ' + noteQ.text);
  area = textArea(ui, 'note');
  area.value = second;
  area.emit('change');
  await ui.click('Save encrypted check');
  await ui.click('Choose answers to share');
  const listed = () => findAll(ui.screen, e => e.attributes?.get('class') === 'share-earlier-notes')[0];
  assert.equal(listed(), undefined, 'the history is not included yet: nothing else goes with the note');
  const [all, past] = ui.checks();
  ui.tick(all);
  assert.equal(past.checked, true);
  assert.match(ui.screen.textContent, /Ticked, this also sends your note from 1 earlier check, oldest first:/);
  const items = findAll(listed(), e => e.tagName === 'LI');
  assert.equal(items.length, 1);
  assert.ok(items[0].textContent.includes(first), 'the earlier note in full');
  assert.match(items[0].children[0].textContent, /\d{4}/, 'with its date');
  const note = findAll(items[0], e => e.attributes?.get('class') === 'share-note')[0];
  assert.ok(note.children.every(c => typeof c === 'string'), 'a text node, never markup');
  assert.ok(ui.screen.textContent.includes(second), 'and this check\'s note beside the tick');
  // Without the history, the list goes.
  past.checked = false; await past.emit('change');
  assert.equal(listed(), undefined);
  assert.doesNotMatch(ui.screen.textContent, /also sends your note/);
  // Ticked with the history, the link carries both notes, as listed.
  past.checked = true; await past.emit('change');
  ui.tick(ui.checks().find(b => b.name === 'note'));
  await ui.click('Preview report');
  const link = findAll(ui.screen, e => e.tagName === 'PRE')[0].textContent.match(/#d=([A-Za-z0-9_.-]+)$/)[1];
  assert.deepEqual(decodePayload(link, qs, AREA_MAP).c.map(c => c.a.note), [first, second]);
});
