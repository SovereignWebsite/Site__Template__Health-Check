// This device's key pair (plan item B2): an ECDSA P-256 pair made in this browser, its private half non-extractable
// (WebCrypto never gives its bytes out, only signatures), kept in this origin's IndexedDB, database
// "health-check-device-keys", object store "keys", record "device". It is the device's identity: End session does not
// delete it (device.mjs forgetDevice() never touches this database); only "Forget this device" (forgetDeviceKey) does.
// It holds no token, email, answer or data key. The person's device list (devicesDocument, in their Drive app data)
// names each device by its public key's fingerprint, so the person can see which devices they use and, later
// (plan item B6), which device wrote what.
//
// Tests and the rehearsal pass memoryDeviceStore() in place of IndexedDB: the rehearsal keeps nothing past the tab.
import { checkJwk, exportedJwk, fingerprint, sign as signWith, verify } from './person-keys.mjs';
import { CryptoError } from './crypto.mjs';

export const DEVICE_KEYS_DATABASE = 'health-check-device-keys';
const STORE = 'keys';
const RECORD = 'device';
// Removals of this browser's device keys not yet seen kept in the person's list (review HC64-3): public keys only.
const PENDING = 'pending-removal';
// What this browser has seen of each person's signed device list (review HC65-1): record "seen", keyed by the
// person's ECDSA fingerprint, each { revision, removed: { <device fingerprint>: <removed time> } }. Public facts only.
const SEEN = 'seen';
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

// The IndexedDB store: get(), create(record) (adds it only if there is none, then gives back the one kept), remove(),
// pending() / setPending(list) for the removals waiting to be seen in the person's device list (review HC64-3), and
// seen(person) / noteSeen(person, { revision, removed }) for the highest list revision and the removed devices this
// browser has seen in that person's signed list (review HC65-1).
export function indexedDbDeviceStore({ idb = globalThis.indexedDB, name = DEVICE_KEYS_DATABASE } = {}) {
  const open = () => new Promise((ok, no) => {
    const r = idb.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const run = async (mode, fn) => {
    const d = await open();
    try {
      return await new Promise((ok, no) => {
        const t = d.transaction(STORE, mode); const r = fn(t.objectStore(STORE));
        t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
      });
    } finally { d.close(); }
  };
  const get = () => run('readonly', (s) => s.get(RECORD));
  return {
    get,
    pending: async () => (await run('readonly', (s) => s.get(PENDING))) ?? [],
    setPending: (list) => run('readwrite', (s) => (list.length ? s.put(list, PENDING) : s.delete(PENDING))),
    seen: async (person) => cleanSeen((await run('readonly', (s) => s.get(SEEN)))?.[person]),
    // Read, merged (never lowered) and written in one readwrite transaction (review HC66-3): IndexedDB runs
    // overlapping readwrite transactions on one store one after the other, so two tabs noting at once both count.
    async noteSeen(person, note) {
      const d = await open();
      try {
        return await new Promise((ok, no) => {
          const t = d.transaction(STORE, 'readwrite');
          const s = t.objectStore(STORE);
          let merged;
          const r = s.get(SEEN);
          r.onsuccess = () => {
            const kept = plain(r.result) ? r.result : {};
            merged = mergeSeen(cleanSeen(kept[person]), cleanSeen(note));
            s.put({ ...kept, [person]: merged }, SEEN);
          };
          t.oncomplete = () => ok(merged); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
        });
      } finally { d.close(); }
    },
    // add(), not put(): two tabs making a key at once keep the first, and both use it.
    async create(record) {
      try { await run('readwrite', (s) => s.add(record, RECORD)); } catch { /* one was there already */ }
      return get();
    },
    remove: () => run('readwrite', (s) => s.delete(RECORD)),
  };
}
// The same in this page's memory (tests, the rehearsal).
export function memoryDeviceStore() {
  let kept, pending = [];
  const seenBy = new Map();
  return {
    get: async () => kept,
    pending: async () => pending,
    async setPending(list) { pending = [...list]; },
    seen: async (person) => cleanSeen(seenBy.get(person)),
    // Synchronous between read and write, so two notes at once never lose one (review HC66-3).
    async noteSeen(person, note) { const m = mergeSeen(cleanSeen(seenBy.get(person)), cleanSeen(note)); seenBy.set(person, m); return m; },
    async create(record) { kept ??= record; return kept; },
    async remove() { kept = undefined; },
  };
}

// A seen note checked: { revision (a whole number, 0 when none), removed: { fingerprint: time }, list? }; anything else
// is dropped. list (review HC66-1) is the last trusted signed list seen (public keys only), kept so that a write made
// while the list in Drive is stale or unsigned starts from it rather than from nothing; whoever uses it checks its
// signature again. mergeSeen keeps the higher revision, every removal of either (the earlier time for each) and the
// list with the higher revision.
const listRevision = (l) => (plain(l) && Number.isSafeInteger(l.revision) && l.revision > 0 ? l.revision : 0);
export function cleanSeen(v) {
  const revision = plain(v) && Number.isSafeInteger(v.revision) && v.revision > 0 ? v.revision : 0;
  const removed = {};
  if (plain(v) && plain(v.removed)) for (const [fp, t] of Object.entries(v.removed)) if (HEX64.test(fp) && isTime(t)) removed[fp] = t;
  return { revision, removed, ...(plain(v) && listRevision(v.list) ? { list: v.list } : {}) };
}
export function mergeSeen(a, b) {
  const removed = { ...a.removed };
  for (const [fp, t] of Object.entries(b.removed)) removed[fp] = earliest(removed[fp], t);
  const list = listRevision(b.list) > listRevision(a.list) ? b.list : a.list;
  return { revision: Math.max(a.revision, b.revision), removed, ...(list ? { list } : {}) };
}

// The browser's database when there is one, else this page's memory (Node, a browser with storage turned off).
export const defaultDeviceStore = () => (globalThis.indexedDB ? indexedDbDeviceStore() : memoryDeviceStore());

// A kept record is used only when its private key is a non-extractable ECDSA P-256 signing key and its public key
// and fingerprint agree; anything else reads as no key.
async function usable(record) {
  const k = record?.privateKey;
  if (!k || k.type !== 'private' || k.extractable !== false || k.algorithm?.name !== 'ECDSA' || k.algorithm?.namedCurve !== 'P-256' ||
      !k.usages?.includes('sign')) return null;
  let jwk;
  try { jwk = checkJwk(record.publicJwk, 'ecdsa', 'public'); } catch { return null; }
  if (await fingerprint(jwk) !== record.fingerprint || typeof record.created !== 'string') return null;
  return record;
}
const handle = (record) => Object.freeze({
  publicJwk: record.publicJwk, fingerprint: record.fingerprint, created: record.created,
  // Sign bytes or text for one context (person-keys.mjs sign: the context is bound in).
  sign: (data, context) => signWith(record.privateKey, data, context),
});

// This device's key: { publicJwk, fingerprint, created, sign(data, context) }, made on first use when create is true;
// null when there is none and create is false. A kept record that is not usable is replaced only when create is true.
export async function deviceKey({ store = indexedDbDeviceStore(), create = true, now = () => new Date().toISOString() } = {}) {
  const kept = await usable(await store.get());
  if (kept) return handle(kept);
  if (!create) return null;
  if (await store.get() !== undefined) await store.remove(); // not usable: replaced
  const pair = await globalThis.crypto.subtle.generateKey(ALG, false, ['sign', 'verify']); // private half non-extractable
  const publicJwk = exportedJwk(await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey), 'ecdsa', 'public');
  const made = { version: 1, privateKey: pair.privateKey, publicJwk, fingerprint: await fingerprint(publicJwk), created: now() };
  const record = await usable(await store.create(made));
  if (!record) throw new CryptoError('this browser could not keep a device key', 'device_key_failed');
  return handle(record);
}
// Delete this device's key from this browser. Never throws.
export async function forgetDeviceKey({ store = indexedDbDeviceStore() } = {}) {
  try { await store.remove(); return true; } catch { return false; }
}
export { verify as verifyDeviceSignature };

// A short, coarse name for this device, for the person's device list (Dinis Cruz, 14 Dec 2026: "yes add a label for
// the device (can you try to identify it)"): the browser family, the system and, where the browser says it, the
// phone's model, such as "Chrome on Android Pixel 8", "Safari on iPhone", "Firefox on Windows", "Edge on Windows 11",
// "Edge on Mac". Never a browser version number (the system's name can carry its version, "Windows 11", and a model its
// number, "Pixel 8"), never the user agent string itself, nothing that tells one person's
// device from another's of the same model; the label is all that is kept. It meets the device list's label rule
// (letters, digits and spaces, 1 to 40 characters: the rule of the released versions too, so a list written here
// still opens there), so a model's other characters become spaces and a long model is cut.
//
// source: a user agent string (as before), or a navigator-like object { userAgent, userAgentData, maxTouchPoints }.
// hints: what userAgentData.getHighEntropyValues(['model', 'platformVersion']) gave, if anything (detectDeviceLabel
// asks for it). userAgentData (Chromium browsers) is used first where it names a browser and a system; the user agent
// string fills in the rest.
const BRANDS = [['Microsoft Edge', 'Edge'], ['Opera', 'Opera'], ['Samsung Internet', 'Samsung Internet'], ['Brave', 'Brave'],
  ['Google Chrome', 'Chrome'], ['Chromium', 'Chromium']];
const PLATFORMS = { Android: 'Android', Windows: 'Windows', macOS: 'Mac', Linux: 'Linux', 'Chrome OS': 'ChromeOS', ChromeOS: 'ChromeOS',
  'Chromium OS': 'ChromeOS', iOS: 'iPhone' };
const labelWords = (s) => String(s ?? '').replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/ +/g, ' ').trim();
function uaBrowser(s) {
  if (/SamsungBrowser\//.test(s)) return 'Samsung Internet';
  if (/\bOPR\/|\bOPT\/|\bOpera\b/.test(s)) return 'Opera';
  if (/\bEdg(?:e|A|iOS)?\//.test(s)) return 'Edge';
  if (/\bFirefox\/|\bFxiOS\//.test(s)) return 'Firefox';
  if (/\bCriOS\/|\bChrome\//.test(s)) return 'Chrome';
  if (/\bSafari\//.test(s) && /\bVersion\//.test(s)) return 'Safari';
  return '';
}
function uaSystem(s, touch) {
  if (/iPhone|iPod/.test(s)) return 'iPhone';
  if (/iPad/.test(s)) return 'iPad';
  if (/Android/.test(s)) return 'Android';
  if (/CrOS/.test(s)) return 'ChromeOS';
  // An iPad asks for the desktop site as a Mac; only its touch screen tells them apart.
  if (/Mac OS X|Macintosh/.test(s)) return touch > 1 ? 'iPad' : 'Mac';
  if (/Windows/.test(s)) return 'Windows';
  if (/Linux|X11/.test(s)) return 'Linux';
  return '';
}
// The model an Android user agent names ("Android 14; Pixel 8)" or "Android 13; SM-S918B Build/..."). Chrome's
// reduced user agent says "K" in its place, and a web view adds "wv": neither is a model.
function uaModel(s) {
  const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\s*[;)]/.exec(s);
  const model = m ? m[1].trim() : '';
  return !model || /^(?:K|wv|Mobile|Tablet|[a-z]{2}(?:[-_][A-Za-z]{2})?)$/.test(model) ? '' : model;
}
export function deviceLabel(source = globalThis.navigator ?? '', hints = {}) {
  const nav = typeof source === 'string' ? { userAgent: source } : (source ?? {});
  const s = typeof nav.userAgent === 'string' ? nav.userAgent : '';
  const data = nav.userAgentData && typeof nav.userAgentData === 'object' ? nav.userAgentData : null;
  const brands = Array.isArray(data?.brands) ? data.brands.map(b => b?.brand) : [];
  const ua = uaBrowser(s);
  // A brand named in userAgentData wins, except where the user agent names one Chromium does not list (Samsung
  // Internet and Opera list only Chromium in some versions).
  const branded = BRANDS.find(([brand]) => brands.includes(brand))?.[1] || '';
  const browser = (branded && !(branded === 'Chromium' || branded === 'Chrome') ? branded : (ua && ua !== 'Chrome' ? ua : branded || ua)) || 'A browser';
  let system = (typeof data?.platform === 'string' && PLATFORMS[data.platform]) || uaSystem(s, Number(nav.maxTouchPoints) || 0);
  if (system === 'Windows' && typeof hints?.platformVersion === 'string') {
    // Windows reports its platform version as 13 or more on Windows 11, 1 to 10 on Windows 10 (Microsoft's guidance).
    const major = Number.parseInt(hints.platformVersion, 10);
    if (major >= 13) system = 'Windows 11';
    else if (major >= 1) system = 'Windows 10';
  }
  let model = system === 'Android' ? labelWords(typeof hints?.model === 'string' && hints.model ? hints.model : uaModel(s)) : '';
  if (/^(?:K|wv)$/.test(model)) model = '';
  const base = system ? `${browser} on ${system}` : browser;
  if (!model) return base;
  const room = 40 - base.length - 1;
  model = room > 0 ? model.slice(0, room).trim() : '';
  return model ? `${base} ${model}` : base;
}
// This device's label, asking the browser for its model and platform version first where it can (Chromium's
// userAgentData; nothing is asked of a browser without it). Never throws; gives up on the hints after a second.
// The timer is cleared however the hints end: answered, refused or timed out (review HC70-3). timers: the tests' own
// { setTimeout, clearTimeout } (default: the global ones).
export async function detectDeviceLabel(nav = globalThis.navigator, { timers = globalThis } = {}) {
  let hints = {};
  let timer;
  try {
    const ask = nav?.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']);
    if (ask && typeof ask.then === 'function') {
      hints = await Promise.race([ask, new Promise(resolve => { timer = timers.setTimeout(() => resolve({}), 1000); })]) || {};
    }
  } catch { hints = {}; } finally { if (timer !== undefined) timers.clearTimeout(timer); }
  try { return deviceLabel(nav ?? '', hints); } catch { return 'A browser'; }
}
// A label the person typed for a device, tidied (spaces trimmed and collapsed) and checked against the list's rule:
// letters, digits and spaces, 1 to 40 characters. -> the label, or null when it does not meet the rule.
export function checkDeviceLabel(label) {
  if (typeof label !== 'string') return null;
  const tidy = label.replace(/\s+/g, ' ').trim();
  return LABEL.test(tidy) ? tidy : null;
}

// The person's device list, kept in their Drive app data (store.mjs storeFiles(prefix).devices): plain JSON, public
// keys only. { version: 1, kind, revision, devices: [{ fingerprint, publicJwk, label, added, removed? }], signature }.
// revision (review HC65-1): a whole number inside the signed bytes, one more on every write. Each browser remembers the
// highest revision it has seen per person (seen / noteSeen on the device key store); a signed list with a lower one is
// an older list replayed by someone able to write app data (this site's OAuth client, or Google), and is treated as
// untrusted. Removals are permanent: a device this browser has seen removed in a trusted list is kept removed in every
// list it writes (withRemovals), whatever an older list says; a device added again must come with a new key.
// Signed (Semgrep HC73-1): signature is the person's ECDSA signature (person-keys.mjs sign, context "devices") over
// devicesBytes(list), the list's canonical JSON. A list read back is trusted only when that signature verifies with
// the person's ECDSA public key (trustedDevices); an unsigned or badly signed list is shown with a warning and never
// used for a decision (no key is dropped because it marks it removed, and it is not merged into the next signed list).
// One file, replaced on each change (as the questions file is), merged on every write: a device is never dropped, and
// once marked removed it stays removed, so two devices writing at once lose nothing that the next write does not
// bring back (each device adds itself again at its next connection).
export const DEVICES_KIND = 'health-check-devices';
export const MAX_DEVICES = 100;
const LABEL = /^[A-Za-z0-9 ]{1,40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const isTime = (t) => typeof t === 'string' && t.length <= 40 && Number.isFinite(Date.parse(t));
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const badList = (why) => { throw new CryptoError(`not a device list: ${why}`, 'devices_format'); };

// Check a device list strictly and give back a clean copy (fingerprints are checked against their keys).
export async function checkDevices(doc) {
  const fields = plain(doc) ? Object.keys(doc) : [];
  if (!plain(doc) || fields.some((k) => !['version', 'kind', 'revision', 'devices', 'signature'].includes(k)) || doc.version !== 1 || doc.kind !== DEVICES_KIND ||
      !Array.isArray(doc.devices)) badList('its fields');
  if ('revision' in doc && (!Number.isSafeInteger(doc.revision) || doc.revision < 1)) badList('its revision');
  if ('signature' in doc && (typeof doc.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(doc.signature))) badList('its signature');
  if (doc.devices.length > MAX_DEVICES) badList(`more than ${MAX_DEVICES} devices`);
  const seen = new Set();
  const out = [];
  for (const d of doc.devices) {
    const keys = plain(d) ? Object.keys(d) : [];
    if (!plain(d) || keys.some((k) => !['fingerprint', 'publicJwk', 'label', 'added', 'removed'].includes(k)) ||
        typeof d.fingerprint !== 'string' || !HEX64.test(d.fingerprint) || seen.has(d.fingerprint) ||
        typeof d.label !== 'string' || !LABEL.test(d.label) || !isTime(d.added) || ('removed' in d && !isTime(d.removed))) badList('a device entry');
    let jwk;
    try { jwk = checkJwk(d.publicJwk, 'ecdsa', 'public'); } catch { badList('a device key'); }
    if (await fingerprint(jwk) !== d.fingerprint) badList('a device fingerprint');
    seen.add(d.fingerprint);
    out.push({ fingerprint: d.fingerprint, publicJwk: jwk, label: d.label, added: d.added, ...('removed' in d ? { removed: d.removed } : {}) });
  }
  return { version: 1, kind: DEVICES_KIND, ...('revision' in doc ? { revision: doc.revision } : {}), devices: out,
    ...('signature' in doc ? { signature: doc.signature } : {}) };
}
export const DEVICES_SIGN_CONTEXT = 'devices';
// The bytes signed: the checked list without its signature, as JSON. checkDevices gives every field in a fixed order
// (version, kind, revision, devices; each device fingerprint, publicJwk { kty, crv, x, y, key_ops }, label, added,
// removed), so the same list gives the same bytes. The revision is signed, so it cannot be changed without the key.
export async function devicesBytes(doc) {
  const { signature: _s, ...list } = await checkDevices(doc);
  return JSON.stringify(list);
}
// A list's revision: 0 for a list from before revisions (review HC65-1).
export const devicesRevision = (doc) => (Number.isSafeInteger(doc?.revision) && doc.revision > 0 ? doc.revision : 0);
// The list signed with the person's ECDSA private key (a CryptoKey or a private JWK), as the given revision (default:
// one more than the list's). -> the checked list with revision and signature.
export async function signDevices(doc, personPrivateKey, revision = devicesRevision(doc) + 1) {
  if (!Number.isSafeInteger(revision) || revision < 1) badList('its revision');
  const { version, kind, devices } = await checkDevices(doc);
  const list = { version, kind, revision, devices };
  return { ...list, signature: await signWith(personPrivateKey, JSON.stringify(list), DEVICES_SIGN_CONTEXT) };
}
// True only when the list carries a signature made by the person's ECDSA key over these exact devices.
export async function trustedDevices(doc, personPublicJwk) {
  if (!plain(doc) || typeof doc.signature !== 'string' || !personPublicJwk) return false;
  let bytes;
  try { bytes = await devicesBytes(doc); } catch { return false; }
  return verify(personPublicJwk, doc.signature, bytes, DEVICES_SIGN_CONTEXT);
}
const earliest = (a, b) => (a === undefined ? b : b === undefined ? a : Date.parse(a) <= Date.parse(b) ? a : b);
// Merge two checked lists: every device of either, each once, the earlier added time and the earlier removed time.
// The result has no signature: sign it (signDevices) before it is written.
export function mergeDevices(a, b) {
  const by = new Map();
  for (const d of [...(a?.devices || []), ...(b?.devices || [])]) {
    const seen = by.get(d.fingerprint);
    if (!seen) { by.set(d.fingerprint, { ...d }); continue; }
    seen.added = earliest(seen.added, d.added);
    const removed = earliest(seen.removed, d.removed);
    if (removed !== undefined) seen.removed = removed;
  }
  const devices = [...by.values()].sort((x, y) => Date.parse(x.added) - Date.parse(y.added) || (x.fingerprint < y.fingerprint ? -1 : 1));
  if (devices.length > MAX_DEVICES) badList(`more than ${MAX_DEVICES} devices`);
  return { version: 1, kind: DEVICES_KIND, devices };
}
// The list with every device in removed (a { fingerprint: time } map of removals this browser has seen in a trusted
// list) marked removed, at the earlier time; the rest as they are. No signature (sign it before it is written).
export function withRemovals(doc, removed = {}) {
  if (!doc) return doc;
  const devices = doc.devices.map((d) => (removed[d.fingerprint] === undefined ? { ...d } :
    { ...d, removed: earliest(d.removed, removed[d.fingerprint]) }));
  return { version: 1, kind: DEVICES_KIND, ...('revision' in doc ? { revision: doc.revision } : {}), devices };
}
// One entry for a device key handle.
export const deviceEntry = (key, label = deviceLabel(), added = new Date().toISOString()) =>
  ({ fingerprint: key.fingerprint, publicJwk: key.publicJwk, label: LABEL.test(label) ? label : 'A browser', added });
