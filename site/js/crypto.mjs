// The person's own key, with WebCrypto only (works in the browser and in Node 22).
//
// - The user key is AES-GCM 256. It is generated once, wrapped straight away with a key derived from the person's
//   passphrase (PBKDF2-SHA256, 600000 iterations, random 16-byte salt), and only the wrapped form is ever stored
//   (in the Drive app data folder, or its demo twin). The key used on the page is non-extractable.
// - The passphrase has at least 12 characters. Opening a wrapped key refuses PBKDF2 iteration counts outside
//   600000 to 2000000, so a doctored key file cannot make the derivation trivially cheap or hang the page.
// - The wrap binds additional data: "health-check/user-key/v1", a newline, then the key's owner (the Google
//   account's sub, or "demo"). A wrapped key copied to another account fails to open.
// - Confidential answers are encrypted one cell at a time with AES-GCM and a fresh 12-byte IV. The additional data
//   binds the spreadsheet id (or "demo"), the response id and the question id, so a cell copied to another row,
//   another column or another sheet fails to decrypt.
// - A stored cell reads "enc2:<iv base64>:<ciphertext base64>".

const subtle = globalThis.crypto.subtle;
export const PBKDF2_ITERATIONS = 600000;
export const PBKDF2_MIN_ITERATIONS = 600000;
export const PBKDF2_MAX_ITERATIONS = 2000000;
export const MIN_PASSPHRASE_LENGTH = 12;
export const KEY_WRAP_CONTEXT = 'health-check/user-key/v1';
export const CELL_CONTEXT = 'health-check/cell/v1';
export const CELL_PREFIX = 'enc2:';
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toBase64 = (bytes) => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// An error with a short machine-readable code, so a page can tell one failure from another.
export class CryptoError extends Error {
  constructor(message, code) { super(message); this.name = 'CryptoError'; this.code = code; }
}

export function checkPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length === 0) throw new CryptoError('a passphrase is needed', 'passphrase_missing');
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) {
    throw new CryptoError(`the passphrase is too short: use at least ${MIN_PASSPHRASE_LENGTH} characters`, 'passphrase_too_short');
  }
}

const checkOwner = (owner) => {
  if (typeof owner !== 'string' || owner.length === 0) throw new CryptoError("the key's owner is needed (the account's sub, or \"demo\")", 'owner_missing');
};
export const keyWrapData = (owner) => { checkOwner(owner); return `${KEY_WRAP_CONTEXT}\n${owner}`; };

// The additional data for one cell: which sheet, which response (row) and which question (column).
export function cellData({ sheet, responseId, fieldId } = {}) {
  for (const [name, v] of [['sheet', sheet], ['responseId', responseId], ['fieldId', fieldId]]) {
    if (typeof v !== 'string' || v.length === 0) throw new CryptoError(`a cell needs its ${name}`, 'cell_context_missing');
  }
  return [CELL_CONTEXT, sheet, responseId, fieldId].join('\n');
}

async function passphraseKey(passphrase, salt, iterations) {
  checkPassphrase(passphrase);
  const base = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

// Make a new user key. Returns { key, wrapped }: key is non-extractable (for use on this page), wrapped is a plain
// object safe to store (it holds no clear key).
// owner: the Google account's sub, or "demo".
export async function createUserKey(passphrase, owner) {
  checkPassphrase(passphrase);
  const additionalData = enc.encode(keyWrapData(owner));
  const temp = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await passphraseKey(passphrase, salt, PBKDF2_ITERATIONS);
  const wrappedKey = await subtle.wrapKey('raw', temp, kek, { name: 'AES-GCM', iv, additionalData });
  const wrapped = {
    version: 2,
    kind: 'health-check-user-key',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: toBase64(salt) },
    wrap: { name: 'AES-GCM', iv: toBase64(iv), additionalData: KEY_WRAP_CONTEXT },
    key: { name: 'AES-GCM', length: 256 },
    wrappedKey: toBase64(wrappedKey),
    created: new Date().toISOString(),
  };
  // Hand back a non-extractable copy for use; the extractable one goes out of scope here.
  const key = await unwrapUserKey(wrapped, passphrase, owner);
  return { key, wrapped };
}

// Open a wrapped key with the passphrase, for the same owner it was made for. Throws on a wrong passphrase, another
// owner, a damaged blob, or key derivation settings outside the allowed bounds.
export async function unwrapUserKey(wrapped, passphrase, owner, extractable = false) {
  if (!wrapped || wrapped.version !== 2 || !wrapped.kdf || !wrapped.wrap) throw new CryptoError('not a wrapped user key', 'key_format');
  const { name, hash, iterations } = wrapped.kdf;
  if (name !== 'PBKDF2' || hash !== 'SHA-256') throw new CryptoError('the key uses an unknown key derivation', 'kdf_unknown');
  if (!Number.isInteger(iterations) || iterations < PBKDF2_MIN_ITERATIONS || iterations > PBKDF2_MAX_ITERATIONS) {
    throw new CryptoError(`the key asks for ${iterations} PBKDF2 iterations; only ${PBKDF2_MIN_ITERATIONS} to ${PBKDF2_MAX_ITERATIONS} are accepted`, 'kdf_iterations');
  }
  if (wrapped.wrap.name !== 'AES-GCM' || wrapped.wrap.additionalData !== KEY_WRAP_CONTEXT) throw new CryptoError('the key uses an unknown wrap', 'wrap_unknown');
  const additionalData = enc.encode(keyWrapData(owner));
  const kek = await passphraseKey(passphrase, fromBase64(wrapped.kdf.salt), iterations);
  try {
    return await subtle.unwrapKey('raw', fromBase64(wrapped.wrappedKey), kek, { name: 'AES-GCM', iv: fromBase64(wrapped.wrap.iv), additionalData },
      { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
  } catch {
    throw new CryptoError('could not open the key: wrong passphrase, another account or damaged key', 'key_open_failed');
  }
}

// The Google visit's data key (Dinis, 13 Dec 2026: no passphrase in Google mode). The record holds the clear key and
// lives only in the person's Drive app data folder: Google, and any sign-in of this site with app data access, can
// read it. The page imports it non-extractable and keeps it in memory only.
export const DATA_KEY_KIND = 'health-check-data-key';
async function dataKeyRecord(extractableKey) {
  const raw = new Uint8Array(await subtle.exportKey('raw', extractableKey));
  return { version: 1, kind: DATA_KEY_KIND, key: { name: 'AES-GCM', length: 256 }, raw: toBase64(raw), created: new Date().toISOString() };
}
// Import a data key record as a non-extractable key. Throws on anything but a 256-bit AES-GCM record.
export async function importDataKey(record) {
  if (!record || record.version !== 1 || record.kind !== DATA_KEY_KIND || record.key?.name !== 'AES-GCM' ||
      record.key?.length !== 256 || typeof record.raw !== 'string') throw new CryptoError('not a data key record', 'key_format');
  let bytes;
  try { bytes = fromBase64(record.raw); } catch { throw new CryptoError('not a data key record', 'key_format'); }
  if (bytes.length !== 32) throw new CryptoError('not a data key record', 'key_format');
  return subtle.importKey('raw', bytes, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// A new data key: { key } non-extractable for this page, { record } for app data.
export async function createDataKey() {
  const record = await dataKeyRecord(await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']));
  return { key: await importDataKey(record), record };
}
// Migration of an older account: open its passphrase-wrapped key once and give back the same key as a data key record.
export async function migrateUserKey(wrapped, passphrase, owner) {
  const record = await dataKeyRecord(await unwrapUserKey(wrapped, passphrase, owner, true));
  return { key: await importDataKey(record), record };
}

export const isEncrypted = (cell) => typeof cell === 'string' && cell.startsWith(CELL_PREFIX);

// Encrypt one answer (any JSON value) for one cell: ctx = { sheet, responseId, fieldId }.
export async function encryptField(key, ctx, value) {
  const additionalData = enc.encode(cellData(ctx));
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, enc.encode(JSON.stringify(value)));
  return `${CELL_PREFIX}${toBase64(iv)}:${toBase64(ct)}`;
}

// Decrypt one cell made by encryptField for the same sheet, response and question.
export async function decryptField(key, ctx, cell) {
  const additionalData = enc.encode(cellData(ctx));
  const fieldId = ctx.fieldId;
  if (!isEncrypted(cell)) throw new CryptoError(`${fieldId}: not an encrypted cell`, 'cell_format');
  const [iv, ct] = cell.slice(CELL_PREFIX.length).split(':');
  try {
    const clear = await subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData }, key, fromBase64(ct));
    return JSON.parse(dec.decode(clear));
  } catch {
    throw new CryptoError(`${fieldId}: could not decrypt (wrong key, or the cell was moved to another row, column or sheet, or damaged)`, 'cell_open_failed');
  }
}
