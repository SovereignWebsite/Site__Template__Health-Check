import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questions, installDeviceStorage } from './helpers.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { mountVisit } from '../site/js/visit.mjs';
import { liveOrigin } from '../site/js/visit-config.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';

class Element {
  children = [];
  constructor(tag) { this.tagName = tag.toUpperCase(); }
  addEventListener(event, fn) { this[event] = fn; }
  setAttribute(name, value) { this[name] = value; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; this.capture?.(this.textContent); }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
  set textContent(text) { this.replaceChildren(text); }
  button(label) {
    if (this.tagName === 'BUTTON' && this.textContent === label) return this;
    for (const child of this.children) {
      const match = child.button?.(label);
      if (match) return match;
    }
  }
  focus() {}
}

// Hold the account prompt open, interrupt the first read, then resume it.
// The rehearsal handles every Google call. No real accounts or network.
test('Sign-in follows the actual opening stages and retries a failed read without another account prompt', async t => {
  installDeviceStorage(t);
  const sim = createRehearsal();
  const seed = createDriveStore({ clientId: sim.driveClientId, questions, env: sim.driveEnv });
  await seed.signIn();
  await seed.grantDrive();
  await seed.save(syntheticUsers(questions, 1, 2026)[0].response);
  await seed.signOut();

  let release, prompts = 0, interrupt = true;
  const prior = globalThis.google;
  t.after(() => { if (prior) globalThis.google = prior; else delete globalThis.google; });
  globalThis.google = { accounts: { oauth2: {
    initTokenClient(options) {
      const client = sim.driveEnv.gis.initTokenClient({ ...options, client_id: sim.driveClientId });
      return { requestAccessToken(...args) { prompts++; release = () => client.requestAccessToken(...args); } };
    },
  } } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/userinfo')) {
      const result = await sim.driveEnv.fetch('https://www.googleapis.com/oauth2/v3/userinfo', init);
      return Response.json({ ...(await result.json()), email_verified: true });
    }
    if (interrupt) throw Error('private error from stand-in');
    return sim.driveEnv.fetch(url, init);
  });

  const states = [];
  const boxes = Object.fromEntries(['status', 'steps', 'session', 'screen'].map(id => [id, new Element('div')]));
  const { status, screen } = boxes;
  status.capture = text => { if (text) states.push(text); };
  await mountVisit({ location: { origin: liveOrigin, pathname: '/google/' },
    createElement: tag => new Element(tag), getElementById: id => boxes[id] }, questions, true);
  assert.equal(prompts, 0);
  assert.match(screen.textContent, /Open Digital Me/);
  assert.doesNotMatch(screen.textContent, /Example results|See how your habits/);
  const opening = screen.button('Sign in with Google').click();
  assert.equal(prompts, 1, 'the tap opens the account prompt synchronously');
  assert.match(status.textContent, /Waiting for Google/);
  assert.equal(screen.inert, true);
  release();
  await opening;
  assert.equal(screen.inert, false);
  assert.match(status.textContent, /Google could not confirm/);
  assert.doesNotMatch(status.textContent, /private error|Waiting for Google/);
  assert.ok(!screen.button('Sign in with Google'));
  interrupt = false;
  await screen.button('Retry opening checks').click();
  assert.equal(prompts, 1);
  assert.equal(status.textContent, '');
  assert.match(boxes.session.textContent, /Signed in/);
  assert.match(states.join(' '), /Checking for a session .*Waiting for Google.*Connecting to Google Drive.*Opening saved checks.*Loading body map entries/);
  assert.doesNotMatch(states.join(' '), /@|patient|token|Working…/i);
});
