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

// A drive store on the fake Google, signed in, Drive connected, one check saved. config: the site's config with agentAccess.
async function savedDrive(fake, agentAccess, deviceKeys = memoryDeviceStore()) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess }, deviceKeys, deviceName: 'Firefox on Linux' });
  await drive.signIn();
  await drive.grantDrive();
  await drive.save({ ...response, label: 'Synthetic check 1' });
  return drive;
}
const grantsFile = (fake) => [...fake.files.values()].find(f => f.name === GRANTS);
const since = (fake, before) => fake.log.fetches.slice(before).map(f => decodeURIComponent(f.url));

test('drive store, agent access off (the default) and no grants file: grants() off after one search; grant refused; nothing made', async () => {
  const fake = fakeGoogle();
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), deviceName: 'Firefox on Linux' });
  await drive.signIn();
  await drive.grantDrive();
  await drive.save({ ...response, label: 'Synthetic check 1' });
  await drive.keys();
  let before = fake.log.fetches.length;
  const g = await drive.grants();
  assert.deepEqual(g, { off: true, waiting: false, person: null, grants: [], trusted: false, stale: false, unknown: false });
  // One request: the search for the grants file (review HC68-1). Nothing else is read (agentGrants() loader guard).
  const asked = since(fake, before);
  assert.equal(asked.length, 1, asked.join('\n'));
  assert.ok(asked[0].includes(GRANTS) && !asked[0].includes('alt=media'), 'a search, not a read');
  const agent = await createAgentKey('Example agent');
  before = fake.log.fetches.length;
  await assert.rejects(drive.grantAgent(agent.text), e => e.code === 'agent_access_off' && e.message === AGENT_ACCESS_OFF);
  assert.equal(fake.log.fetches.length, before, 'a refused grant asks Google nothing');
  // revokeGrant is allowed with access off, but with no grants file there is nothing to revoke: one search, nothing made.
  before = fake.log.fetches.length;
  await assert.rejects(drive.revokeGrant(agent.fingerprint), code('agent_access_off'));
  assert.equal(since(fake, before).length, 1);
  assert.equal(grantsFile(fake), undefined, 'no grants file was made');
  assert.ok(!seen(fake).includes('"health-check-grants"'), 'no grants list was ever sent');
  // The store still works for everything else after a refusal (it did not stay busy).
  assert.equal((await drive.history()).length, 1);
});

test('a grant given while agent access was on stays visible and revocable with it off; no new grant (review HC68-1)', async () => {
  const fake = fakeGoogle();
  const keysHere = memoryDeviceStore();
  const on = await savedDrive(fake, true, keysHere);
  const agent = await createAgentKey('Example agent');
  await on.grantAgent(agent.text);
  // The same account, the same browser, on a site that has turned agent access off (v0.5's default).
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: false }, deviceKeys: keysHere, deviceName: 'Firefox on Linux' });
  await drive.signIn();
  await drive.grantDrive();
  const g = await drive.grants();
  assert.equal(g.off, true);
  assert.equal(g.trusted, true);
  assert.deepEqual(g.grants.map(x => [x.name, x.fingerprint, Boolean(x.revoked)]), [['Example agent', agent.fingerprint, false]]);
  // No new grant, even with the file there (the grantAgent guard): refused before any request.
  const other = await createAgentKey('Another agent');
  const before = fake.log.fetches.length;
  await assert.rejects(drive.grantAgent(other.text), code('agent_access_off'));
  await assert.rejects(drive.grantAgent(agent.text), code('agent_access_off'));
  assert.equal(fake.log.fetches.length, before, 'no request, so the data key is never read for a grant');
  // Marking it revoked is allowed: it only protects the person.
  const r = await drive.revokeGrant(agent.fingerprint);
  assert.equal(r.off, true);
  assert.ok(r.grants.find(x => x.fingerprint === agent.fingerprint).revoked);
  const kept = JSON.parse(grantsFile(fake).content);
  assert.ok(kept.grants[0].revoked, 'the revocation is in Drive');
  assert.equal([...fake.files.values()].filter(f => f.name === GRANTS).length, 1, 'the same file, replaced');
  assert.ok((await drive.grants()).grants[0].revoked);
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
    assert.ok(grantsFile(fake));
  }
  // A config handed in with false wins over a global true: off.
  configure({ agentAccess: true });
  const fake = fakeGoogle();
  const off = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: { ...config, agentAccess: false }, deviceKeys: memoryDeviceStore() });
  await off.signIn();
  await off.grantDrive();
  assert.equal((await off.grants()).off, true);
});

// Values that are not exactly true, handed straight to createDriveStore and to GoogleStore (no configure() check):
// each is off (review HC68-2: drive-store.mjs `=== true`, store.mjs `!== true`).
const NOT_TRUE = [['1', 1], ["'true'", 'true'], ['{}', {}], ['a valueOf object', { valueOf: () => true }], ['a valueOf 1', { valueOf: () => 1 }],
  ['undefined', undefined], ['null', null]];

test('drive store: anything but true is off (non-boolean values bypassing configure())', async () => {
  for (const [label, value] of NOT_TRUE) {
    const fake = fakeGoogle();
    const cfg = { ...config, agentAccess: value };
    if (label === 'undefined') delete cfg.agentAccess;
    const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, config: cfg, deviceKeys: memoryDeviceStore() });
    const agent = await createAgentKey('Example agent');
    // Refused before anything else: not even "sign in first".
    await assert.rejects(drive.grantAgent(agent.text), code('agent_access_off'), label);
    await drive.signIn();
    await drive.grantDrive();
    await drive.save({ ...response, label: 'Synthetic check 1' });
    assert.equal((await drive.grants()).off, true, label);
    await assert.rejects(drive.grantAgent(agent.text), code('agent_access_off'), label);
    assert.equal(grantsFile(fake), undefined, label);
  }
});

test('GoogleStore, agent access off: the grants file is read, never made; loadDataKeyBytes refused (reviews HC68-1, HC68-2, HC68-6)', async () => {
  for (const [label, value] of [['false', false], ...NOT_TRUE]) {
    const fake = fakeGoogle();
    const cfg = { ...config, clientId: config.clientId, agentAccess: value };
    if (label === 'undefined') delete cfg.agentAccess;
    const store = new GoogleStore(cfg, { questions, env: fake.env });
    await store.signIn();
    await store.grantDrive();
    const doc = { version: 1, kind: 'health-check-grants', revision: 1, grants: [] };
    let before = fake.log.fetches.length;
    await assert.rejects(store.loadDataKeyBytes(), code('agent_access_off'), label);
    assert.equal(fake.log.fetches.length, before, `${label}: loadDataKeyBytes asks Google nothing`);
    assert.equal(await store.grantsExist(), false, label);
    assert.equal(await store.readGrants(), null, label);
    assert.deepEqual(await store.readGrants({ withVersion: true }), { doc: null, version: null }, label);
    await assert.rejects(store.writeGrants(doc), code('agent_access_off'), label);
    await assert.rejects(store.writeGrants(doc, { expect: null }), code('agent_access_off'), label);
    assert.equal(grantsFile(fake), undefined, `${label}: no grants file was made`);
    assert.ok(!seen(fake).includes('"health-check-grants"'), `${label}: no grants list was sent`);
  }
});

test('GoogleStore, agent access off: a grants file made while it was on is read and replaced', async () => {
  const fake = fakeGoogle();
  const on = new GoogleStore({ ...config, clientId: config.clientId, agentAccess: true }, { questions, env: fake.env });
  await on.signIn();
  await on.grantDrive();
  const doc = { version: 1, kind: 'health-check-grants', revision: 1, grants: [] };
  await on.writeGrants(doc);
  const off = new GoogleStore({ ...config, clientId: config.clientId, agentAccess: false }, { questions, env: fake.env });
  await off.signIn();
  await off.grantDrive();
  assert.equal(await off.grantsExist(), true);
  const read = await off.readGrants({ withVersion: true });
  assert.deepEqual(read.doc, doc);
  await off.writeGrants({ ...doc, revision: 2 }, { expect: read.version });
  assert.equal((await off.readGrants()).revision, 2);
  await assert.rejects(off.writeGrants({ ...doc, revision: 3 }, { expect: read.version }), code('changed'), 'the version check still holds');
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

test('the rehearsal follows the site: agent access shows only with agentAccess or agentAccessDemo (v0.6, cl-1.health.conductor)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.match(src, /const agentsOn = \(\) => getConfig\(\)\.agentAccess === true \|\| \(!live && getConfig\(\)\.agentAccessDemo === true\);/);
  const { configure, getConfig } = await import('../site/api/latest/site-config.mjs?demo-test');
  const { config } = await import('../site/api/latest/config.js');
  assert.equal(config.agentAccess, false, 'off on the live site');
  assert.equal(config.agentAccessDemo, false, 'the shared default hides the demo (review HC69-1)');
  assert.equal(configure().agentAccessDemo, false, 'configure() with no overrides gives false');
  const { siteSettings } = await import('../site/js/site-settings.mjs');
  // Dinis Cruz, 14 Dec 2026: "yes agent access should go live". On for this template's own site only, in its own
  // settings module; the shared default above stays false, so a family site opts in itself.
  assert.deepEqual({ ...siteSettings }, { agentAccess: true, agentAccessDemo: true }, 'the template turns both on in its own settings module');
  const applied = configure({ ...configure(), ...siteSettings });
  assert.equal(applied.agentAccess, true, 'the glue (api.mjs) gives the template\'s live visit agent access');
  configure();
  assert.equal(configure({ agentAccessDemo: false }).agentAccessDemo, false);
  assert.throws(() => configure({ agentAccessDemo: 1 }), /agentAccessDemo/);
  assert.equal(getConfig().agentAccess, false);
});

test('review HC69-2: the glue applies site settings on top, never over a locked configuration', async () => {
  // A family site's sync puts its own locked configure() before the template's glue: loading api.mjs must not throw,
  // and the family configuration stays as it was (no demo).
  const m = await import('../site/api/latest/site-config.mjs?hc69-locked');
  m.configure({ productName: 'Family site', agentAccessDemo: false }, { lock: true });
  assert.equal(m.configLocked(), true);
  const { addSiteSettings } = await import('../site/js/api.mjs');
  assert.doesNotThrow(() => addSiteSettings({ agentAccessDemo: true }, m));
  assert.deepEqual(addSiteSettings({ agentAccessDemo: true }, m), [], 'locked: nothing added');
  assert.equal(m.getConfig().agentAccessDemo, false);
  assert.equal(m.getConfig().productName, 'Family site');
  // Unlocked: earlier keys are kept and the settings are added on top.
  const u = await import('../site/api/latest/site-config.mjs?hc69-unlocked');
  u.configure({ productName: 'Other site' });
  addSiteSettings({ agentAccessDemo: true }, u);
  assert.equal(u.getConfig().productName, 'Other site');
  assert.equal(u.getConfig().agentAccessDemo, true);
});

test('review HC70-1: site settings never override a key an earlier unlocked configure() set', async () => {
  const { addSiteSettings } = await import('../site/js/api.mjs');
  const src = readFileSync(new URL('../site/js/api.mjs', import.meta.url), 'utf8');
  assert.match(src, /^addSiteSettings\(siteSettings\);$/m, 'the glue applies the template settings through the helper');
  const u = await import('../site/api/latest/site-config.mjs?hc70-unlocked');
  assert.deepEqual([...u.configuredKeys()], [], 'no call yet: nothing configured');
  u.configure({ agentAccess: false, productName: 'Family site' });
  assert.deepEqual([...u.configuredKeys()].sort(), ['agentAccess', 'productName']);
  assert.ok(Object.isFrozen(u.configuredKeys()), 'a frozen copy');
  const added = addSiteSettings({ agentAccess: true, agentAccessDemo: true }, u);
  assert.deepEqual(added, ['agentAccessDemo'], 'only the untouched key is added');
  assert.equal(u.getConfig().agentAccess, false, 'the site\'s explicit false stands');
  assert.equal(u.getConfig().agentAccessDemo, true, 'an untouched key still gets the site setting');
  assert.equal(u.getConfig().productName, 'Family site');
  assert.deepEqual([...u.configuredKeys()].sort(), ['agentAccess', 'agentAccessDemo', 'productName']);
  // Applying again changes nothing; a failed configure() keeps the last good keys.
  assert.deepEqual(addSiteSettings({ agentAccess: true, agentAccessDemo: true }, u), []);
  assert.throws(() => u.configure({ agentAccess: 'yes' }));
  assert.deepEqual([...u.configuredKeys()].sort(), ['agentAccess', 'agentAccessDemo', 'productName']);
  u.configure();
  assert.deepEqual([...u.configuredKeys()], [], 'configure() with no overrides: nothing configured');
  // Locked: untouched, and no throw.
  const l = await import('../site/api/latest/site-config.mjs?hc70-locked');
  const before = l.configure({ productName: 'Locked site' }, { lock: true });
  assert.doesNotThrow(() => addSiteSettings({ agentAccess: true, agentAccessDemo: true }, l));
  assert.equal(l.getConfig(), before, 'the locked configuration is the same object');
  assert.equal(l.getConfig().agentAccess, false);
  assert.equal(l.getConfig().agentAccessDemo, false);
});

test('agent access is documented for people at /agent-access/, linked from My data, Privacy, How it works and Customise (Dinis Cruz, 14 Dec 2026)', () => {
  const read = (p) => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
  const page = read('agent-access/index.html');
  assert.match(page, /<h1>Give an AI agent access to your data<\/h1>/);
  for (const id of ['for', 'need', 'steps', 'means', 'revoke', 'builders']) assert.match(page, new RegExp(`<h2 id="${id}">`), id);
  // The wording Dinis asked to keep, as the page says the person will read it.
  const plainQuotes = (s) => s.replace(/’/g, "'");
  const visit = read('js/visit.mjs');
  const warning = visit.match(/const AGENT_WARNING = '((?:[^'\\]|\\.)*)';/)[1].replace(/\\'/g, "'");
  assert.ok(plainQuotes(page).includes(warning), 'the warning, word for word');
  const google = "Google's rules for this site's access to your Drive still apply to this site; once the agent holds your key, what it does with your data is between you and that agent's provider.";
  assert.ok(plainQuotes(page).includes(google), 'the Google line, word for word');
  assert.ok(visit.includes(google.replace(/'/g, "\\'")), 'and the visit still shows it');
  for (const words of ['does not expire', 'Key rotation is not built yet', 'Mark revoked', 'Copy the grant', 'fingerprint']) assert.ok(page.includes(words), words);
  assert.ok(page.includes('href="https://github.com/SovereignWebsite/Site__Template__Health-Check/blob/dev/docs/agent-access.md"'), 'the guide for agent builders');
  assert.ok(page.includes('<div id="hc-credit" data-page="agent-access"></div>'));
  // Linked from where a person meets agent access.
  assert.ok(visit.includes("h('a', { href: '../agent-access/' }, 'How agent access works, step by step')"), 'My data');
  for (const p of ['privacy/index.html', 'how-it-works/index.html', 'customise/index.html']) assert.ok(read(p).includes('href="../agent-access/"'), p);
  assert.match(read('privacy/index.html'), /Agent access is on for this site/);
});
