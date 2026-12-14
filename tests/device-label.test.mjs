// The device's label in the person's device list (Dinis Cruz, 14 Dec 2026: "yes add a label for the device (can you
// try to identify it)"): worked out from userAgentData where the browser has it, else from the user agent string,
// with no browser version number (a system's own version, Windows 11, and a model's number, Pixel 8, can appear), and renamed by the person through the same signed write as every change to the list.
// Sample user agents and userAgentData stand-ins only; fictional data.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questions, fakeGoogle } from './helpers.mjs';
import { syntheticUsers } from '../site/api/latest/synthetic.mjs';
import { deviceLabel, detectDeviceLabel, checkDeviceLabel, checkDevices, memoryDeviceStore, deviceEntry } from '../site/api/latest/device-key.mjs';
import { createDriveStore } from '../site/api/latest/drive-store.mjs';
import { config } from '../site/api/latest/config.js';

const [{ response }] = syntheticUsers(questions, 1, 2026);
const code = c => e => e?.code === c;
const RULE = /^[A-Za-z0-9 ]{1,40}$/; // the device list's label rule, in every released version too

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const UA = {
  pixel: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  reduced: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
  build: 'Mozilla/5.0 (Linux; Android 12; moto g(60) Build/S2RI32.32-20-9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macEdge: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winOpera: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  chromeos: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

test('deviceLabel from a user agent string: browser, system and an Android model, never a version', () => {
  const expected = {
    pixel: 'Chrome on Android Pixel 8', reduced: 'Chrome on Android', samsung: 'Samsung Internet on Android SM S918B',
    build: 'Chrome on Android moto g 60', firefoxAndroid: 'Firefox on Android', iphone: 'Safari on iPhone', iphoneChrome: 'Chrome on iPhone',
    ipad: 'Safari on iPad', macSafari: 'Safari on Mac', macEdge: 'Edge on Mac', winFirefox: 'Firefox on Windows', winChrome: 'Chrome on Windows',
    winOpera: 'Opera on Windows', linuxFirefox: 'Firefox on Linux', chromeos: 'Chrome on ChromeOS',
  };
  for (const [name, ua] of Object.entries(UA)) {
    const label = deviceLabel(ua);
    assert.equal(label, expected[name], name);
    assert.match(label, RULE, `${name}: meets the list's rule`);
    assert.doesNotMatch(label, /\d{2,}\.\d|\b1[0-9]{2}\b/, `${name}: no version number`);
  }
  assert.equal(deviceLabel(''), 'A browser');
  assert.equal(deviceLabel('curl/8.0'), 'A browser');
  // An iPad asking for the desktop site says Mac; its touch screen gives it away.
  assert.equal(deviceLabel({ userAgent: UA.macSafari, maxTouchPoints: 5 }), 'Safari on iPad');
  assert.equal(deviceLabel({ userAgent: UA.macSafari, maxTouchPoints: 0 }), 'Safari on Mac');
});

test('deviceLabel with userAgentData stand-ins: brands, platform, model and Windows 11', () => {
  const edgeWin = { userAgent: UA.winChrome + ' Edg/131.0.0.0',
    userAgentData: { brands: [{ brand: 'Not A(Brand', version: '99' }, { brand: 'Microsoft Edge', version: '131' }, { brand: 'Chromium', version: '131' }], mobile: false, platform: 'Windows' } };
  assert.equal(deviceLabel(edgeWin), 'Edge on Windows');
  assert.equal(deviceLabel(edgeWin, { platformVersion: '15.0.0' }), 'Edge on Windows 11');
  assert.equal(deviceLabel(edgeWin, { platformVersion: '13.0.0' }), 'Edge on Windows 11');
  assert.equal(deviceLabel(edgeWin, { platformVersion: '10.0.0' }), 'Edge on Windows 10');
  assert.equal(deviceLabel(edgeWin, { platformVersion: '0.3.0' }), 'Edge on Windows', 'older than 10: no number');
  // Chrome's reduced user agent hides the model ("K"); the high entropy hint gives it.
  const pixel = { userAgent: UA.reduced, userAgentData: { brands: [{ brand: 'Google Chrome', version: '131' }, { brand: 'Chromium', version: '131' }], mobile: true, platform: 'Android' } };
  assert.equal(deviceLabel(pixel), 'Chrome on Android');
  assert.equal(deviceLabel(pixel, { model: 'Pixel 8' }), 'Chrome on Android Pixel 8');
  assert.equal(deviceLabel(pixel, { model: 'SM-G991B/DS' }), 'Chrome on Android SM G991B DS', 'other characters become spaces');
  assert.equal(deviceLabel(pixel, { model: '' }), 'Chrome on Android');
  const long = deviceLabel(pixel, { model: 'A very long model name that goes on and on' });
  assert.match(long, RULE);
  assert.ok(long.length <= 40 && long.startsWith('Chrome on Android A very'), long);
  // A brand userAgentData lists only as Chromium: the user agent's own name wins.
  const samsung = { userAgent: UA.samsung, userAgentData: { brands: [{ brand: 'Chromium', version: '115' }], mobile: true, platform: 'Android' } };
  assert.equal(deviceLabel(samsung, { model: 'SM-S918B' }), 'Samsung Internet on Android SM S918B');
  const mac = { userAgent: UA.macEdge, userAgentData: { brands: [{ brand: 'Microsoft Edge' }], mobile: false, platform: 'macOS' } };
  assert.equal(deviceLabel(mac, { platformVersion: '15.1.0' }), 'Edge on Mac');
  const cros = { userAgent: UA.chromeos, userAgentData: { brands: [{ brand: 'Google Chrome' }], platform: 'Chrome OS' } };
  assert.equal(deviceLabel(cros), 'Chrome on ChromeOS');
  // A model is asked for only on Android: a desktop's hint is ignored.
  assert.equal(deviceLabel(edgeWin, { model: 'Surface' }), 'Edge on Windows');
  // Junk in userAgentData does not throw.
  assert.equal(deviceLabel({ userAgent: UA.linuxFirefox, userAgentData: { brands: 'x', platform: 7 } }), 'Firefox on Linux');
});

test('detectDeviceLabel asks for the model and platform version only, and never throws', async () => {
  let asked = null;
  const nav = { userAgent: UA.reduced, userAgentData: { brands: [{ brand: 'Google Chrome' }], mobile: true, platform: 'Android',
    getHighEntropyValues: async (hints) => { asked = hints; return { model: 'Pixel 8', platformVersion: '14.0.0', uaFullVersion: '131.0.6778.73' }; } } };
  assert.equal(await detectDeviceLabel(nav), 'Chrome on Android Pixel 8');
  assert.deepEqual(asked, ['model', 'platformVersion']);
  const refused = { ...nav, userAgentData: { ...nav.userAgentData, getHighEntropyValues: async () => { throw new Error('denied'); } } };
  assert.equal(await detectDeviceLabel(refused), 'Chrome on Android');
  assert.equal(await detectDeviceLabel({ userAgent: UA.iphone }), 'Safari on iPhone', 'no userAgentData: the string only');
  assert.equal(await detectDeviceLabel(undefined), 'A browser');
  assert.equal(await detectDeviceLabel(null), 'A browser');
});

test('checkDeviceLabel: tidies what the person typed and keeps to the rule', () => {
  assert.equal(checkDeviceLabel('  Kitchen   tablet '), 'Kitchen tablet');
  assert.equal(checkDeviceLabel('Work laptop 2'), 'Work laptop 2');
  for (const bad of ['', '   ', 'a'.repeat(41), 'Dad\'s phone', 'Phone (old)', '<b>x</b>', 7, null, undefined]) assert.equal(checkDeviceLabel(bad), null, String(bad));
  assert.equal(checkDeviceLabel('a'.repeat(40)), 'a'.repeat(40));
});

async function signedDrive(fake, deviceKeys = memoryDeviceStore(), deviceName) {
  const drive = createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys, ...(deviceName === undefined ? {} : { deviceName }) });
  await drive.signIn();
  await drive.grantDrive();
  return drive;
}
const devicesFile = (fake) => JSON.parse([...fake.files.values()].find(f => f.name === 'health-check.devices.json').content);

test('renameThisDevice: the new label goes into the signed list, read back; other devices and later writes keep it', async () => {
  const fake = fakeGoogle();
  const here = memoryDeviceStore();
  const drive = await signedDrive(fake, here, 'Firefox on Linux');
  await assert.rejects(drive.renameThisDevice('Kitchen tablet'), code('no_device'), 'no device key before the first save');
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const before = await drive.keys();
  assert.equal(before.devices[0].label, 'Firefox on Linux');
  const other = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  await other.keys();

  for (const bad of ['', 'Dad\'s phone', 'x'.repeat(41)]) await assert.rejects(drive.renameThisDevice(bad), code('device_label'), bad);
  const done = await drive.renameThisDevice('  Kitchen  tablet ');
  assert.equal(done.label, 'Kitchen tablet');
  const mine = done.devices.find(d => d.current);
  assert.equal(mine.label, 'Kitchen tablet');
  assert.equal(done.devices.find(d => !d.current).label, 'Safari on iPhone', 'the other device is untouched');
  // In Drive: signed with the person's key, a higher revision, the new label.
  const file = devicesFile(fake);
  assert.ok(file.revision > 2);
  assert.equal(file.devices.find(d => d.fingerprint === mine.fingerprint).label, 'Kitchen tablet');
  await checkDevices(file);
  const k = await drive.keys();
  assert.equal(k.devicesTrusted, true);
  // The other device writes the list again (its own entry, merged): the new name stays.
  await other.renameThisDevice('My phone');
  const both = (await drive.keys()).devices;
  assert.deepEqual(both.map(d => d.label).sort(), ['Kitchen tablet', 'My phone']);
  // Forget this device afterwards keeps the name the person gave (a merge keeps the listed label).
  await drive.forgetThisDevice();
  const after = devicesFile(fake).devices.find(d => d.fingerprint === mine.fingerprint);
  assert.equal(after.label, 'Kitchen tablet');
  assert.ok(after.removed);
  await assert.rejects(drive.renameThisDevice('Again'), code('no_device'), 'a forgotten device cannot be renamed');
});

test('the drive store names a new device by what the browser tells, when no name is given', async (t) => {
  const fake = fakeGoogle();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: UA.reduced,
    userAgentData: { brands: [{ brand: 'Google Chrome' }], mobile: true, platform: 'Android', getHighEntropyValues: async () => ({ model: 'Pixel 8', platformVersion: '14' }) } } });
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'navigator', saved); else delete globalThis.navigator; });
  const drive = await signedDrive(fake, memoryDeviceStore());
  await drive.save({ ...response, label: 'Synthetic check 1' });
  const k = await drive.keys();
  assert.equal(k.devices[0].label, 'Chrome on Android Pixel 8');
  assert.equal(JSON.stringify(devicesFile(fake)).includes('Mozilla'), false, 'the user agent string is never stored');
});

test('My data offers Rename this device on a trusted list, through the drive store', () => {
  const src = readFileSync(new URL('../site/js/visit.mjs', import.meta.url), 'utf8');
  assert.match(src, /alt\('Rename this device', renameDevice\)/);
  assert.match(src, /await drive\.renameThisDevice\(name\.value\)/);
  assert.match(src, /k\?\.devicesTrusted === true && devices\.some\(d => d\.current && !d\.removed\)/);
});

// Fake timers for detectDeviceLabel: each setTimeout is held until fire(); clearTimeout records the id.
function fakeTimers() {
  let next = 1;
  const live = new Map(), cleared = [];
  return {
    setTimeout: (fn, ms) => { const id = next++; live.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { cleared.push(id); live.delete(id); },
    fire: () => { for (const [id, t] of [...live]) { live.delete(id); t.fn(); } },
    live, cleared,
  };
}
const android = (getHighEntropyValues) => ({ userAgent: UA.reduced,
  userAgentData: { brands: [{ brand: 'Google Chrome' }], mobile: true, platform: 'Android', getHighEntropyValues } });

test('review HC70-3: detectDeviceLabel gives up on the hints after 1 s, and clears its timer however the hints end', async () => {
  // Never answers: the label comes from what is known without the hints, once the 1 s timer fires.
  const timers = fakeTimers();
  const pending = detectDeviceLabel(android(() => new Promise(() => {})), { timers });
  await Promise.resolve();
  assert.equal(timers.live.size, 1, 'one timer waiting');
  assert.equal([...timers.live.values()][0].ms, 1000, 'a 1 s timeout');
  timers.fire();
  assert.equal(await pending, 'Chrome on Android');
  assert.deepEqual(timers.cleared, [1], 'the timer is cleared after it fired too');
  // Answers: the timer is cleared at once.
  const ok = fakeTimers();
  assert.equal(await detectDeviceLabel(android(async () => ({ model: 'Pixel 8' })), { timers: ok }), 'Chrome on Android Pixel 8');
  assert.equal(ok.live.size, 0, 'no timer left waiting after an answer');
  assert.deepEqual(ok.cleared, [1]);
  // Refused early: the timer is cleared too, and nothing throws.
  const no = fakeTimers();
  assert.equal(await detectDeviceLabel(android(() => Promise.reject(new Error('denied'))), { timers: no }), 'Chrome on Android');
  assert.equal(no.live.size, 0, 'no timer left waiting after a refusal');
  assert.deepEqual(no.cleared, [1]);
  // No high entropy call: no timer at all.
  const none = fakeTimers();
  assert.equal(await detectDeviceLabel({ userAgent: UA.iphone }, { timers: none }), 'Safari on iPhone');
  assert.equal(none.live.size + none.cleared.length, 0);
});

test('review HC70-3: with the real timers, a never answering browser still gets a label after about a second', async () => {
  const started = Date.now();
  assert.equal(await detectDeviceLabel(android(() => new Promise(() => {}))), 'Chrome on Android');
  const took = Date.now() - started;
  assert.ok(took >= 900 && took < 5000, `took ${took} ms`);
});

test('renaming a device keeps the removals in the list (mutant: a rename that drops removed)', async () => {
  const fake = fakeGoogle();
  const drive = await signedDrive(fake, memoryDeviceStore(), 'Firefox on Linux');
  await drive.save({ ...response, label: 'Synthetic check 1' });
  await drive.keys();
  const other = await signedDrive(fake, memoryDeviceStore(), 'Safari on iPhone');
  const theirs = (await other.keys()).devices.find(d => d.current).fingerprint;
  await other.forgetThisDevice();
  const removedAt = devicesFile(fake).devices.find(d => d.fingerprint === theirs).removed;
  assert.ok(removedAt, 'the other device is marked removed');
  await drive.renameThisDevice('Kitchen tablet');
  const file = devicesFile(fake);
  assert.equal(file.devices.find(d => d.fingerprint === theirs).removed, removedAt, 'the removal is kept, at its own time');
  assert.equal(file.devices.filter(d => d.removed).length, 1, 'and only that device is marked removed');
  assert.equal((await drive.keys()).devices.find(d => d.fingerprint === theirs).removed, removedAt);
});

test('renaming a device the list marks forgotten is refused, even while this browser still holds its key', async () => {
  const fake = fakeGoogle();
  const here = memoryDeviceStore();
  const drive = await signedDrive(fake, here, 'Firefox on Linux');
  await drive.save({ ...response, label: 'Synthetic check 1' });
  await drive.keys();
  const record = await here.get();
  await drive.forgetThisDevice();
  // The key put back in this browser (as a second tab that kept it could still hold it): the list says forgotten.
  await here.create(record);
  const before = JSON.stringify(devicesFile(fake));
  await assert.rejects(drive.renameThisDevice('Again'), (e) => e?.code === 'no_device' && /not in your device list/.test(e.message));
  assert.equal(JSON.stringify(devicesFile(fake)), before, 'nothing written');
});

test('deviceEntry keeps only a label that meets the list rule (mutant: no label guard)', () => {
  const key = { fingerprint: 'a'.repeat(64), publicJwk: { kty: 'EC' } };
  const at = '2026-12-14T10:00:00.000Z';
  assert.equal(deviceEntry(key, 'Kitchen tablet', at).label, 'Kitchen tablet');
  assert.equal(deviceEntry(key, 'a'.repeat(40), at).label, 'a'.repeat(40));
  for (const bad of ['', 'Dad\'s phone', 'a'.repeat(41), '<b>x</b>', 'Edge on Windows 11.0']) assert.equal(deviceEntry(key, bad, at).label, 'A browser', bad);
  assert.deepEqual(deviceEntry(key, 'Firefox on Linux', at), { fingerprint: key.fingerprint, publicJwk: key.publicJwk, label: 'Firefox on Linux', added: at });
});
