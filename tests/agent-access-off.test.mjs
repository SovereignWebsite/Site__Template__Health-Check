// Agent access off by default (v0.5, cl-1.health.conductor's request, 14 Dec 2026): config.agentAccess, the drive
// store's refusals, GoogleStore's own refusal, and agent-grants.mjs and qr.mjs kept out of every page that does not
// need them. Fictional keys and data only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, fakeGoogle } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { memoryDeviceStore } from '../site/api/latest/device-key.mjs';
import { createDriveStore, AGENT_ACCESS_OFF } from '../site/api/latest/drive-store.mjs';
import { GoogleStore } from '../site/api/latest/store.mjs';
import { config } from '../site/api/latest/config.js';
import { configure, getConfig, CONFIG_KEYS } from '../site/api/latest/site-config.mjs';
import { createAgentKey } from '../site/api/latest/agent-grants.mjs';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const GRANTS = 'health-check.grants.json';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; configure(); });
afterEach(() => { globalThis.fetch = realFetch; configure(); });

// Every request the fake Google saw, as text: the address (decoded) and the body.
const seen = (fake) => fake.log.fetches.map(f => decodeURIComponent(f.url) + '\n' + (typeof f.body === 'string' ? f.body : '')).join('\n');

test('config: agentAccess is a known key, false by default, and only true or false is accepted', () => {
  assert.ok(CONFIG_KEYS.includes('agentAccess'));
  assert.equal(config.agentAccess, false, 'the template default (config.js)');
  assert.equal(getConfig().agentAccess, false);
  for (const bad of ['yes', 1, 0, null, 'true']) assert.throws(() => configure({ agentAccess: bad }), /agentAccess must be true or false/);
  assert.equal(configure({ agentAccess: true }).agentAccess, true);
  assert.equal(configure({}).agentAccess, false, 'each call starts again from the defaults');
});

test('drive store, agent access off (the default): grants() is off with no request; grant and revoke refused; no grants file', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), deviceName: 'Firefox on Linux' });
  await drive.signIn();
  await drive.grantDrive();
  await drive.save({ ...response, label: 'Synthetic check 1' });
  await drive.keys();
  const before = fake.log.fetches.length;
  const g = await drive.grants();
  assert.deepEqual(g, { off: true, waiting: false, person: null, grants: [], trusted: false, stale: false, unknown: false });
  assert.equal(fake.log.fetches.length, before, 'grants() asks Google nothing');
  const agent = await createAgentKey('Example agent');
  await assert.rejects(drive.grantAgent(agent.text), e => e.code === 'agent_access_off' && e.message === AGENT_ACCESS_OFF);
  await assert.rejects(drive.revokeGrant(agent.fingerprint), code('agent_access_off'));
  assert.equal(fake.log.fetches.length, before, 'a refused grant or revocation asks Google nothing');
  assert.ok(![...fake.files.values()].some(f => f.name === GRANTS), 'no grants file was made');
  assert.ok(!seen(fake).includes(GRANTS), 'no request named the grants file');
  // The store still works for everything else after a refusal (it did not stay busy).
  assert.equal((await drive.history()).length, 1);
});

test('drive store: only an explicit true turns agent access on, from configure() or from the config handed in', async () => {
  for (const make of [
    (fake) => { configure({ agentAccess: true }); return createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore() }); },
    (fake) => createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: true }, deviceKeys: memoryDeviceStore() }),
  ]) {
    const fake = fakeGoogle();
    const drive = make(fake);
    configure();
    await drive.signIn();
    await drive.grantDrive();
    await drive.save({ ...response, label: 'Synthetic check 1' });
    const agent = await createAgentKey('Example agent');
    await drive.grantAgent(agent.text);
    const g = await drive.grants();
    assert.equal(g.off, undefined);
    assert.deepEqual(g.grants.map(x => x.name), ['Example agent']);
    assert.ok([...fake.files.values()].some(f => f.name === GRANTS));
  }
  // A config handed in without the key, or with false, wins over a global true: off.
  configure({ agentAccess: true });
  const fake = fakeGoogle();
  const off = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: false }, deviceKeys: memoryDeviceStore() });
  assert.equal((await off.grants()).off, true);
});

test('GoogleStore refuses to read or write the grants file when agent access is off, before any request', async () => {
  const fake = fakeGoogle();
  const store = new GoogleStore({ ...config, clientId: config.clientId }, { questions, env: fake.env });
  await store.signIn();
  await store.grantDrive();
  const before = fake.log.fetches.length;
  await assert.rejects(store.writeGrants({ version: 1, kind: 'health-check-grants', revision: 1, grants: [] }), code('agent_access_off'));
  await assert.rejects(store.readGrants(), code('agent_access_off'));
  await assert.rejects(store.readGrants({ withVersion: true }), code('agent_access_off'));
  assert.equal(fake.log.fetches.length, before);
  assert.ok(![...fake.files.values()].some(f => f.name === GRANTS));
});

test('agent-grants.mjs and qr.mjs are never imported statically by api.mjs, drive-store.mjs or the page glue', () => {
  const code = (url) => readFileSync(new URL(url, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const staticImport = /^\s*(?:import|export)\b[^;]*?from\s*['"][^'"]*(?:agent-grants|qr)\.mjs['"]|^\s*import\s*['"][^'"]*(?:agent-grants|qr)\.mjs['"]/m;
  for (const f of ['../site/js/api.mjs', '../site/api/latest/drive-store.mjs', '../site/js/visit.mjs', '../site/js/agent-access.mjs']) {
    assert.doesNotMatch(code(f), staticImport, f);
  }
  const api = code('../site/js/api.mjs');
  // Plain dynamic imports with no preload marker: tools/stamp-assets.mjs preloads neither file on any page.
  assert.match(api, /export const loadAgentGrants = \(\) => import\('\.\.\/api\/latest\/agent-grants\.mjs'\);/);
  assert.match(api, /export const loadQr = \(\) => import\('\.\.\/api\/latest\/qr\.mjs'\);/);
  assert.doesNotMatch(api, /preload[^)]*(?:agent-grants|qr)\.mjs/);
});
