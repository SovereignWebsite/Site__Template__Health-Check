import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { driveClientId, liveOrigin } from '../site/js/visit-config.mjs';
import { questions, installDeviceStorage, readJSON } from './helpers.mjs';
import { SIGNED_IN_FLAG } from '../site/api/latest/device.mjs';
import { mountVisit, visitLogs } from '../site/js/visit.mjs';
import { sections } from '../site/api/latest/questionnaire.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { createUserKey } from '../site/api/latest/crypto.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { ENTRY_SHEET, ENTRY_QUESTIONS } from '../site/api/latest/entry-log.mjs';
import { formatValue } from '../site/api/latest/results.mjs';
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

async function visit(t, live = false, origin = liveOrigin, search = '') {
  if (!live) {
    const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected network call'); });
    t.after(() => assert.equal(network.mock.callCount(), 0));
  }
  const boxes = Object.fromEntries(['screen', 'steps', 'session', 'status'].map(id => [id, new Element('div')]));
  const document = { location: { origin, search }, getElementById: id => boxes[id], createElement: tag => new Element(tag) };
  // Entries still waiting for the pause are saved before the test ends, not into the next test's stand-in (B14).
  t.after(async () => { const log = visitLogs.get(document); if (log) { await log.flush(); await log.settle(); } });
  await mountVisit(document, questions, live);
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
  return { ...boxes, doc: document, find, button, click, tap, checks, tick, enter };
}

test('Visit: a blank assessment cannot be saved or shared', async t => {
  const ui = await visit(t);
  await ui.click('Start a new check');
  await ui.click('Continue');
  assert.match(ui.status.textContent, /Please answer this question/);
  assert.ok(ui.status.textContent.includes(questions[0].text));
  await ui.click('Review');
  assert.match(ui.screen.textContent, /Still to answer · 18/);
  assert.ok(ui.find('Next unanswered question'));
  assert.ok(!ui.find('Save encrypted check'));
  await ui.click('Sharing');
  assert.ok(!ui.find('Choose answers to share'));
  assert.ok(!ui.find('Grant read access'));
});

test('Visit: manually complete all sections, including zero and No', async t => {
  const ui = await visit(t);
  await ui.click('Start a new check');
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
  assert.match(ui.screen.textContent, /0 hours/);
  assert.ok(ui.screen.textContent.includes(questions.find(q => q.type === 'boolean').text + 'No'));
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
  assert.equal(ui.checks().length, questions.length);
  assert.ok(ui.checks().every(e => !e.checked));
  await ui.click('Preview report');
  assert.match(ui.status.textContent, /Choose one or more answers/);
  assert.ok(!ui.find('Grant read access'));
  ui.tick(ui.checks()[0]);
  await ui.click('Preview report');
  assert.ok(ui.screen.textContent.includes(questions[0].text));
  assert.ok(questions.slice(1).every(q => !ui.screen.textContent.includes(q.text)));
  await ui.click('Grant read access');
  assert.match(ui.status.textContent, /Confirm the test address/);
  await ui.click('Sharing');
  assert.ok(!ui.find('Revoke access'));
  await ui.click('Preview report');
  // The review screen's ticks: include earlier checks (on), then the confirmation last. R9-02: this check has no entry
  // for where it hurts, so "Include where it hurts" is not offered and the words say so.
  assert.deepEqual(ui.checks().map(e => e.checked), [true, false]);
  assert.doesNotMatch(ui.screen.textContent, /Include where it hurts/);
  assert.match(ui.screen.textContent, /Include earlier checks/);
  assert.match(ui.screen.textContent, /link carries your 1 ticked answer from this check .*nothing about where it hurts\. Nothing else\./);
  // R9-01: the tick updates the words and the report in place, so the same tick stays in the page and keyboard focus
  // stays on it; the confirmation tick still clears.
  const [earlier, confirmBox] = ui.checks(), heading = ui.screen.children[1];
  confirmBox.checked = true;
  earlier.checked = false; await earlier.emit('change');
  assert.equal(ui.checks()[0], earlier, 'the same tick, not a redrawn one');
  assert.equal(ui.screen.children[1], heading, 'the step was not redrawn');
  assert.deepEqual(ui.checks().map(e => e.checked), [false, false]);
  assert.match(ui.screen.textContent, /no earlier checks and nothing about where it hurts\. Nothing else\./);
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
  const state = { popupBlocked: false, safari: false, inClick: false, requests: [], closed: false, declineDrive: false };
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
    // Google's userinfo says whether the email address is verified; the live store (account: 'verified', G17 v0.9.0
    // persist 'tab') checks it with each token.
    // G17 checks the account at Google's OpenID userinfo address; the rehearsal answers at the OAuth one, the same answer.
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
  second.tick(second.checks()[0]);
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
test('Refresh: after a sign-in, a later visit in a new tab offers Continue as before and asks Google for nothing until the click', async t => {
  const device = installDeviceStorage(t);
  const { prompts, silent, writes } = mockGoogle(t);
  const first = await visit(t, true);
  assert.equal(prompts.length, 0, 'no flag: nothing is requested at page load');
  assert.ok(!first.find('Continue as before'));
  await first.click('Sign in with Google');
  assert.deepEqual([...device.items.keys()], [SIGNED_IN_FLAG]);
  const flag = device.items.get(SIGNED_IN_FLAG);
  assert.match(flag, /^\d+$/, 'a time only: no email, name or token');
  assert.ok(!/@|example|token|simulation/i.test(flag));
  device.tab.clear(); // a new tab: the sign-in kept in the first tab is not there (a same-tab reload: see Stay signed in)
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

// Stay signed in across a reload, in this tab (Dinis, 13 Dec 2026: sign in once; a refresh in the same tab must not
// need a tap; config.staySignedIn, G17 v0.9.0 persist 'tab'). A new visit() on the same device storage is that reload.
test('Stay signed in: a reload in the same tab is signed in with no tap and no token request, and lands on the data', async t => {
  const device = installDeviceStorage(t);
  const { prompts, ids, writes } = mockGoogle(t, { id: 'success', sub: ID_SUB });
  const first = await visit(t, true);
  await first.click('Sign in with Google');
  await first.click('Fill with sample answers');
  await first.click('Save encrypted check');
  assert.equal(prompts.length, 1);
  const saved = writes.length;
  const reload = await visit(t, true);
  assert.deepEqual(prompts, [ONE_CONSENT], 'no token request, so no pop-up, at the reload');
  assert.equal(ids.prompt, 0, 'and no automatic sign-in: the tab\'s own sign-in came first');
  assert.match(reload.session.textContent, /Signed in/);
  assert.match(reload.session.textContent, /patient@example\.org/);
  assert.match(reload.screen.textContent, /What we know about you/, 'the saved check is there at once');
  assert.ok(!reload.find('Continue as before') && !reload.find('Sign in with Google'));
  assert.equal(writes.length, saved, 'nothing written at load');
  await reload.click('End session');
  await reload.click('End and clear');
  assert.deepEqual(device.leftovers(), [], 'End session removes the kept sign-in and its key pair');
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
  assert.match(reload.screen.textContent, /No checks yet/);
  const key = 'g17.tab.v1.' + driveClientId;
  device.tab.set(key, 's1.' + 'A'.repeat(87) + '.' + 'A'.repeat(16) + '.' + 'A'.repeat(22));
  const broken = await visit(t, true);
  assert.ok(!device.tab.has(key), 'removed');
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
  assert.deepEqual([...device.items.keys()], [SIGNED_IN_FLAG]);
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
  assert.match(ui.screen.textContent, /No checks yet/);
  assert.match(ui.screen.textContent, /Save your first check/);
  assert.doesNotMatch(ui.screen.textContent, /Open your history to see your stats|Your results/);
  await ui.click('Fill with sample answers');
  await ui.click('Save encrypted check');
  await ui.click('Questionnaire');
  assert.match(ui.screen.textContent, /Your check-ups at a glance/);
  assert.match(ui.screen.textContent, /1 check/);
  assert.match(ui.screen.textContent, /Your Google Drive/);
  for (const label of ['What we know about you', 'Start a new check', 'Open history', 'Share latest check']) assert.ok(ui.find(label), label);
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
  await ui.click('Start a new check');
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
  assert.match(ui.screen.textContent, /No checks yet/);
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
  await ui.click('Start a new check');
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
  for (const [label, expected] of [['Start a new check', /All 18 questions/], ['Graph studio', /Connected rules/]]) {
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
  assert.match(screen.textContent,/Right elbow · Pain · Unrated/);
  find('data-part','left_knee')[0].emit('click');
  assert.match(screen.textContent,/Left knee · Pain · Unrated/);
  find('data-part','right_knee')[0].emit('click');
  assert.match(screen.textContent,/Right knee · Pain · Unrated/);
  rate(7);
  assert.match(screen.textContent,/2 points higher than 5\/10/);
  rate(2);
  // B14: the 7 was saved as an entry the moment it was chosen, so the 2 is compared with it.
  assert.match(screen.textContent,/5 points lower than 7\/10/);
  assert.match(screen.textContent,/Saved entry/);
  assert.doesNotMatch(screen.textContent,/Record in this tab/);
  const older=controls().find(e=>e.attributes.get('aria-label')?.startsWith('Sample '));
  older.emit('click');
  // The strip shows the newest five: samples 6, 8 and 5, then the entries 7 and 2.
  assert.match(screen.textContent,/Right knee · Pain · 6\/10/);
  assert.equal(find('data-intensity','2')[0].disabled,true);
  await tap('Return to now');
  rate(0);
  assert.match(screen.textContent,/2 points lower than 2\/10/);
  await tap('Stiffness');
  assert.match(screen.textContent,/Right knee · Stiffness · Unrated/);
  await tap('Pain');
  assert.match(screen.textContent,/Right knee · Pain · 0\/10/);
  await tap('Clear rating');
  assert.match(screen.textContent,/Right knee · Pain · Unrated/);
  rate(7);
  await tap('Start a new check');
  assert.match(panel.textContent,/Right knee: Pain 7 of 10/);
  assert.match(screen.textContent,/Quick check \(9 questions\)/);
  await tap('Back');
  await tap('Hide sample history');
  await tap('Fill with sample answers');
  await tap('Save encrypted check');
  await tap('Open body timeline');
  assert.match(screen.textContent,/Right knee · Pain · Unrated/);
  assert.ok(controls().some(el=>/^Visit .*7 of 10$/.test(el.attributes.get('aria-label'))));
  assert.ok(controls().some(el=>/^Entry .*2 of 10$/.test(el.attributes.get('aria-label'))));
  rate(3);
  assert.match(screen.textContent,/4 points lower than 7\/10/);
  await tap('Start check');
  assert.match(panel.textContent,/Right knee: Pain 3 of 10/);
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
  await ui.tap('Start a new check');
  assert.ok(!ui.asked());
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Right knee: Pain 6 of 10/);
});

test('Quick check retains the knee rating and explains why the mapped energy question was added', async t => {
  const ui = await deskVisit(t);
  await ui.rate(3);
  await ui.tap('Start check');
  assert.match(ui.panel.textContent, /Reported · Right knee pain 3\/10/);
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
  assert.match(ui.panel.textContent, /Reported · Right knee pain 3\/10/);
});

test('R10-06 and R10-08: once the check starts the map asks for an answer, and the adaptive check-in sits below the questions', async t => {
  const ui=await deskVisit(t);
  assert.match(ui.panel.textContent,/Start a check and watch it change as you answer\./);
  await ui.tap('Start a new check');
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Answer a question to see it change\./);
  assert.doesNotMatch(ui.panel.textContent,/Start a check/);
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
  await ui.tap('Start a new check');
  await ui.rate(7);
  await ui.tap('Start a new check');
  assert.ok(ui.asked());
  assert.equal(ui.screen.controls().filter(el=>el.tagName==='BUTTON').map(el=>el.textContent).join('|'),'Keep|Start fresh');
  await ui.tap('Keep');
  assert.match(ui.screen.textContent,/Quick check/);
  assert.match(ui.panel.textContent,/Right knee: Pain 7 of 10/);
  assert.equal(ui.status.textContent,'Kept where it hurts from your last draft.');
  // The kept ratings belong to the draft just begun; leaving it unsaved asks again, here from History.
  await ui.tap('03History');
  await ui.tap('New check');
  assert.ok(ui.asked());
  await ui.tap('Start fresh');
  assert.equal(ui.status.textContent,'Started fresh: where it hurts is clear.');
  assert.doesNotMatch(ui.panel.textContent,/Right knee: Pain/);
  await ui.tap('Start a new check');
  assert.ok(!ui.asked());
});

test('Where it hurts: nothing is asked after a verified save', async t => {
  const ui=await deskVisit(t);
  await ui.tap('Start a new check');
  await ui.rate(5);
  await ui.tap('Fill with sample answers');
  await ui.tap('Save encrypted check');
  assert.match(ui.screen.textContent,/Your saved check/);
  await ui.rate(4);
  await ui.tap('Start check');
  assert.ok(!ui.asked());
  assert.match(ui.panel.textContent,/Right knee: Pain 4 of 10/);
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
  // Nothing an earlier version kept is left. The sign-in flag is set, and the sign-in is kept in this tab, sealed to
  // G17's key pair (config.staySignedIn; a key only in the database, the token only in this tab).
  assert.deepEqual(device.leftovers(), [SIGNED_IN_FLAG, 'tab/g17.tab.v1.' + driveClientId, 'g17-tabseal/keys/g17.tab.v1.' + driveClientId]);
  assert.match(device.tab.get('g17.tab.v1.' + driveClientId), /^s1\.[\w-]+\.[\w-]+\.[\w-]+$/, 'sealed');
  assert.ok(![...device.tab.values()].some(v => /simulation|patient|example/.test(v)), 'no token or email in clear');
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
  assert.match(ui.screen.textContent,/Right knee · pain/);
  assert.match(ui.screen.textContent,/Left knee · pain/);
  await ui.click('Sharing');
  await ui.click('Choose check 8');
  assert.equal(ui.checks().length,18);
  assert.ok(ui.checks().every(c=>!c.checked));
  await ui.click('Choose another check');
  assert.ok(ui.find('Choose check 1'));
  await ui.click('Review');
  assert.ok(!ui.find('Save encrypted check'));
  await ui.click('Next unanswered question');
  assert.match(ui.screen.textContent, /Last saved/);
  ui.enter('6.5','number');
  await ui.click('Review draft');
  assert.match(ui.screen.textContent,/Still to answer · 17/);
  await ui.click('History');
  await ui.click('Review');
  assert.match(ui.screen.textContent,/Still to answer · 17/);
  await ui.click('Update from last check');
  assert.match(ui.screen.textContent,/6.5 hours/);
  assert.ok(ui.find('Save encrypted check'));
  await ui.click('History');
  assert.ok(ui.find('Open check 8'));
  assert.ok(!ui.find('Open check 9'));
});

for (const [id, expected] of [['jo',/Lower back · pain/],['alex',/Recent results/]]) {
  test('The '+id+' profile opens its fictional history without Google', async t => {
    const ui = await visit(t, false, 'http://127.0.0.1:8000','?example='+id);
    assert.match(ui.screen.textContent,expected);
    if (id==='alex') assert.doesNotMatch(ui.screen.textContent,/Right knee · pain/);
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
  assert.match(ui.screen.textContent,/Draft · 0 of 18/);
  assert.match(ui.screen.textContent,/Right knee · Pain · 4\/10/);
  assert.doesNotMatch(ui.screen.textContent,/Save encrypted check/);
  await ui.tap('Update from last check');
  assert.match(ui.screen.textContent,/Right knee · Pain · 4\/10/);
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
