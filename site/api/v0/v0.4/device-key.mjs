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
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

// The IndexedDB store: get(), create(record) (adds it only if there is none, then gives back the one kept), remove(),
// and pending() / setPending(list) for the removals waiting to be seen in the person's device list (review HC64-3).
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
  return {
    get: async () => kept,
    pending: async () => pending,
    async setPending(list) { pending = [...list]; },
    async create(record) { kept ??= record; return kept; },
    async remove() { kept = undefined; },
  };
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

// A short, coarse name for this device, for the person's device list: the browser family and the system, never a
// version number or anything that tells one person's device from another's.
export function deviceLabel(ua = globalThis.navigator?.userAgent || '') {
  const s = String(ua);
  const browser = /Edg\//.test(s) ? 'Edge' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'A browser';
  const system = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Mac OS X|Macintosh/.test(s) ? 'Mac' :
    /Windows/.test(s) ? 'Windows' : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

// The person's device list, kept in their Drive app data (store.mjs storeFiles(prefix).devices): plain JSON, public
// keys only. { version: 1, kind, devices: [{ fingerprint, publicJwk, label, added, removed? }], signature }.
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
  if (!plain(doc) || fields.some((k) => !['version', 'kind', 'devices', 'signature'].includes(k)) || doc.version !== 1 || doc.kind !== DEVICES_KIND ||
      !Array.isArray(doc.devices)) badList('its fields');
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
  return { version: 1, kind: DEVICES_KIND, devices: out, ...('signature' in doc ? { signature: doc.signature } : {}) };
}
export const DEVICES_SIGN_CONTEXT = 'devices';
// The bytes signed: the checked list without its signature, as JSON. checkDevices gives every field in a fixed order
// (fingerprint, publicJwk { kty, crv, x, y, key_ops }, label, added, removed), so the same list gives the same bytes.
export async function devicesBytes(doc) {
  const { version, kind, devices } = await checkDevices(doc);
  return JSON.stringify({ version, kind, devices });
}
// The list signed with the person's ECDSA private key (a CryptoKey or a private JWK). -> the checked list with signature.
export async function signDevices(doc, personPrivateKey) {
  const { version, kind, devices } = await checkDevices(doc);
  const list = { version, kind, devices };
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
// One entry for a device key handle.
export const deviceEntry = (key, label = deviceLabel(), added = new Date().toISOString()) =>
  ({ fingerprint: key.fingerprint, publicJwk: key.publicJwk, label: LABEL.test(label) ? label : 'A browser', added });
