// v0.2's injected site configuration (site-config.mjs) and the one site-level import file (site/js/api.mjs), asked by
// cl-1.health.site so another site can use the API byte for byte: it sets its own values with configure() and pins
// a version by changing api.mjs alone.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { configure, getConfig, CONFIG_KEYS } from '../site/api/latest/site-config.mjs';
import { config as defaults } from '../site/api/latest/config.js';
import { doctorUrl, doctorLink } from '../site/api/latest/doctor-link.mjs';
import { formatting } from '../site/api/latest/sheet-format.mjs';
import { createRehearsal } from '../site/api/latest/rehearsal.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { siteOrigin } from '../site/api/latest/site-origin.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { questions } from './helpers.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const site = join(repo, 'site');
afterEach(() => configure());

const notesOf = (requests) => requests.filter((r) => r.updateCells).flatMap((r) => r.updateCells.rows[0].values.map((v) => v.note));
const labelNote = (requests) => notesOf(requests)[3];

// The rehearsal's Sheets service, signed in, for one POST that makes a spreadsheet with this title.
async function makeSheet(demo, title) {
  const env = demo.driveEnv, scope = ['openid', 'https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive.appdata'].join(' ');
  const token = await new Promise((resolve) => env.gis.initTokenClient({ client_id: demo.driveClientId, include_granted_scopes: false, scope,
    callback: (r) => resolve(r.access_token) }).requestAccessToken());
  const res = await env.fetch('https://sheets.googleapis.com/v4/spreadsheets', { method: 'POST', headers: { authorization: 'Bearer ' + token },
    body: JSON.stringify({ properties: { title } }) });
  return (await res.json()).spreadsheetId;
}

test('no configure() call: the defaults of config.js, frozen', () => {
  assert.deepEqual({ ...getConfig() }, { ...defaults });
  assert.ok(Object.isFrozen(getConfig()));
  assert.equal(doctorUrl(), 'https://health-check.template.sovereignweb.site/doctor/');
  assert.match(labelNote(formatting(0, questions.slice(0, 2))), /Open Health check to read them\./);
});

test('configure() reaches the doctor link, the sheet notes and the rehearsal pains title, at call time', async () => {
  const c = configure({ origin: 'https://cl-1.health.example', productName: 'My Knee Score', painTitle: 'My Knee Score pains' });
  assert.equal(c, getConfig());
  assert.ok(Object.isFrozen(c));
  assert.equal(c.clientId, defaults.clientId, 'what is not overridden keeps its default');
  assert.equal(doctorUrl(), 'https://cl-1.health.example/doctor/');
  assert.equal(siteOrigin(), 'https://cl-1.health.example');
  assert.ok(doctorLink({ v: 1, c: [{ t: '2026-12-14', a: {} }] }).startsWith('https://cl-1.health.example/doctor/#d='));
  const notes = notesOf(formatting(0, questions.slice(0, 3)));
  assert.match(notes[3], /Open My Knee Score to read them\./);
  assert.ok(notes.slice(4).every((n) => n.endsWith('Read them in My Knee Score.')));
  assert.ok(!notes.join(' ').includes('Health check'));
  // The rehearsal treats a spreadsheet titled with the configured pains title as the pains sheet.
  assert.equal(await makeSheet(createRehearsal(), 'My Knee Score pains'), 'rehearsalPainSheet');
  configure();
  assert.equal(await makeSheet(createRehearsal(), 'My Knee Score pains'), 'rehearsalSheet', 'back to the default title');
  assert.equal(await makeSheet(createRehearsal(), 'Health check pains'), 'rehearsalPainSheet');
  assert.equal(doctorUrl(), 'https://health-check.template.sovereignweb.site/doctor/', 'each call starts again from the defaults');
});

test('a config handed in wins over the global one: createDriveStore({ config }) writes its own product name in the sheet notes', async () => {
  const demo = createRehearsal(), writes = [];
  const env = { ...demo.driveEnv, async fetch(url, init) {
    if (/\/v4\/spreadsheets\/rehearsalSheet\?fields=/.test(url)) return Response.json({ sheets: [{ properties: { sheetId: 0, title: 'data' } }] });
    if (/\/v4\/spreadsheets\/rehearsalSheet:batchUpdate$/.test(url) && JSON.parse(init.body).requests.some((r) => r.updateCells)) {
      writes.push(JSON.parse(init.body).requests);
      return Response.json({});
    }
    return demo.driveEnv.fetch(url, init);
  } };
  const drive = createDriveStore({ clientId: demo.driveClientId, questions, env, config: { ...defaults, productName: 'My Knee Score' } });
  await drive.signIn();
  await drive.grantDrive();
  await drive.save(syntheticUsers(questions, 1, 2026)[0].response);
  await drive.formatSheet();
  assert.equal(writes.length, 1);
  assert.match(labelNote(writes[0]), /Open My Knee Score to read them\./);
  // And formatting() itself: the handed-in config first, then configure()'s, then the template's.
  configure({ productName: 'Global name' });
  assert.match(labelNote(formatting(0, questions.slice(0, 1), { productName: 'Handed in' })), /Open Handed in to read them/);
  assert.match(labelNote(formatting(0, questions.slice(0, 1))), /Open Global name to read them/);
  assert.equal(await makeSheet(createRehearsal({ config: { painTitle: 'Own pains' } }), 'Own pains'), 'rehearsalPainSheet');
});

test('bad overrides are refused, with the key named, and the last good configuration stays', () => {
  configure({ productName: 'Kept' });
  const bad = [
    [null, /plain object/], ['x', /plain object/], [[], /plain object/], [new Map(), /plain object/],
    [{ prodcutName: 'typo' }, /unknown key "prodcutName"/],
    [{ origin: 'https://example.org/' }, /origin/], [{ origin: 'http://example.org' }, /origin/], [{ origin: 'https://example.org:8443' }, /origin/],
    [{ origin: 42 }, /origin/],
    [{ mode: 'live' }, /mode/], [{ productName: '' }, /productName/], [{ productName: '   ' }, /productName/],
    [{ productName: 'x'.repeat(61) }, /productName/], [{ productName: 'a\nb' }, /productName/], [{ painTitle: 7 }, /painTitle/],
    [{ storePrefix: 'Health' }, /storePrefix/], [{ storePrefix: 'health-data' }, /storePrefix/], [{ storePrefix: 'a--b' }, /storePrefix/],
    [{ clientId: 'not-a-client' }, /clientId/], [{ clientProject: 374618197906 }, /clientProject/],
    [{ staySignedIn: 'yes' }, /staySignedIn/], [{ sharing: 0 }, /sharing/], [{ agentAccess: 'yes' }, /agentAccess/], [{ agentAccess: 1 }, /agentAccess/], [{ agentAccessDemo: 'true' }, /agentAccessDemo/],
    [{ labelRule: /x/g }, /labelRule/], [{ responseLabel: 'test' }, /responseLabel/], [{ visitLabel: 'x'.repeat(121) }, /visitLabel/],
  ];
  for (const [overrides, why] of bad) assert.throws(() => configure(overrides), why, JSON.stringify(overrides) ?? String(overrides));
  assert.equal(getConfig().productName, 'Kept');
  // Every key the API reads is accepted with a good value.
  const good = { mode: 'google', origin: 'https://knee.example.site', clientId: '123456789-abc.apps.googleusercontent.com', clientProject: '123456789',
    spreadsheetTitle: 'Knee responses', painTitle: 'Knee pains', productName: 'My Knee Score', visitLabel: 'Knee check', storePrefix: 'mykneescore',
    responseLabel: null, labelRule: null, staySignedIn: false, sharing: false, agentAccess: true, agentAccessDemo: false };
  assert.deepEqual(Object.keys(good).sort(), [...CONFIG_KEYS].sort());
  assert.deepEqual({ ...configure(good) }, good);
});

test('no page module imports ../api/ except site/js/api.mjs, which reaches only latest/', () => {
  const js = join(site, 'js');
  for (const f of readdirSync(js).filter((x) => /\.m?js$/.test(x) && x !== 'api.mjs')) {
    const s = readFileSync(join(js, f), 'utf8');
    assert.doesNotMatch(s, /['"`]\.\.\/api\//, `${f} reaches the API directly; import from ./api.mjs`);
    assert.doesNotMatch(s, /\/api\/(?:latest|v\d)/, f);
  }
  const api = readFileSync(join(js, 'api.mjs'), 'utf8').replace(/^\s*\/\/.*$/gm, ''); // code, not its comments
  const refs = [...api.matchAll(/['"](\.\.\/api\/[^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(refs.length > 10);
  for (const r of refs) {
    assert.match(r, /^\.\.\/api\/latest\//, r);
    assert.ok(existsSync(join(js, r)), r);
  }
  // Never a static import of the Google tier, which the visit checks before anything imports it.
  assert.doesNotMatch(api, /^\s*(?:import|export)\b[^;]*\bfrom\s*['"][^'"]*(?:store|drive-store|g17\/[^'"]*)\.mjs['"]/m);
});

test('api.mjs re-exports every name the page modules take from it', async () => {
  const api = await import('../site/js/api.mjs');
  const js = join(site, 'js');
  for (const f of readdirSync(js).filter((x) => /\.mjs$/.test(x) && x !== 'api.mjs')) {
    const s = readFileSync(join(js, f), 'utf8');
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]\.\/api\.mjs['"]/g)) {
      for (const name of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(name in api, `${f}: ${name}`);
    }
  }
});

test('v0.1 is untouched: no site-config.mjs, its own captured config, and its manifest still holds', () => {
  const v01 = join(site, 'api/v0/v0.1');
  assert.ok(!existsSync(join(v01, 'site-config.mjs')));
  assert.match(readFileSync(join(v01, 'doctor-link.mjs'), 'utf8'), /export const DOCTOR_URL = /);
  assert.ok(existsSync(join(site, 'api/v0/v0.2/site-config.mjs')));
  const out = execFileSync(process.execPath, [join(repo, 'tools/api-release.mjs'), 'check'], { cwd: repo, encoding: 'utf8' });
  assert.match(out, /v0\.1: released .* files match the manifest/);
  assert.match(out, /v0\.2: released .* files match the manifest/);
});

test('review HC51: undefined, odd keys and non-string origins are refused; label rules are copied; lock holds', async () => {
  const { configure, getConfig } = await import('../site/api/latest/site-config.mjs');
  const before = getConfig();
  assert.throws(() => configure({ origin: undefined }), /origin is undefined/);
  assert.throws(() => configure({ clientId: undefined, productName: 'X' }), /clientId is undefined/);
  assert.equal(getConfig(), before, 'a refused call keeps the last good configuration');
  for (const key of ['constructor', 'toString']) assert.throws(() => configure({ [key]: 1 }), /unknown key/);
  assert.throws(() => configure(JSON.parse('{"__proto__": {"x": 1}}')), /unknown key|plain object/);
  assert.throws(() => configure({ origin: ['https://example.org'] }), /origin must be/);
  const rule = /synthetic/i;
  const c = configure({ labelRule: rule });
  assert.notEqual(c.labelRule, rule, 'a copy, not the caller\'s object');
  assert.equal(c.labelRule.source, 'synthetic');
  getConfig().labelRule.compile('.*');
  assert.equal(getConfig().labelRule.source, 'synthetic', 'changing the RegExp getConfig() gave changes nothing stored');
  configure();
  assert.ok(getConfig().productName, 'defaults restored');
});

test('configure(..., { lock: true }) refuses any later call on the page (review HC51-4)', async () => {
  // A separate module instance (another URL), so the lock does not reach the other tests.
  const m = await import('../site/api/latest/site-config.mjs?lock-test');
  m.configure({ productName: 'Locked check' }, { lock: true });
  assert.throws(() => m.configure({ productName: 'Changed' }), /locked/);
  assert.equal(m.getConfig().productName, 'Locked check');
});
