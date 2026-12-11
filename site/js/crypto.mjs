// The person's own key, with WebCrypto only (works in the browser and in Node 22).
//
// - The user key is AES-GCM 256. It is generated once, wrapped straight away with a key derived from the person's
//   passphrase (PBKDF2-SHA256, 600000 iterations, random 16-byte salt), and only the wrapped form is ever stored
//   (in the Drive app data folder, or its demo twin). The key used on the page is non-extractable.
// - Confidential answers are encrypted one cell at a time with AES-GCM and a fresh 12-byte IV. The question id is
//   bound in as additional data, so a cell cannot be moved to another column unnoticed.
// - A stored cell reads "enc1:<iv base64>:<ciphertext base64>".

const subtle = globalThis.crypto.subtle;
export const PBKDF2_ITERATIONS = 600000;
export const CELL_PREFIX = 'enc1:';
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

async function passphraseKey(passphrase, salt, iterations) {
  if (typeof passphrase !== 'string' || passphrase.length === 0) throw new Error('a passphrase is needed');
  const base = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

// Make a new user key. Returns { key, wrapped }: key is non-extractable (for use on this page), wrapped is a plain
// object safe to store (it holds no clear key).
export async function createUserKey(passphrase) {
  const temp = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await passphraseKey(passphrase, salt, PBKDF2_ITERATIONS);
  const wrappedKey = await subtle.wrapKey('raw', temp, kek, { name: 'AES-GCM', iv });
  const wrapped = {
    version: 1,
    kind: 'health-check-user-key',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: toBase64(salt) },
    wrap: { name: 'AES-GCM', iv: toBase64(iv) },
    key: { name: 'AES-GCM', length: 256 },
    wrappedKey: toBase64(wrappedKey),
    created: new Date().toISOString(),
  };
  // Hand back a non-extractable copy for use; the extractable one goes out of scope here.
  const key = await unwrapUserKey(wrapped, passphrase);
  return { key, wrapped };
}

// Open a wrapped key with the passphrase. Throws on a wrong passphrase or a damaged blob.
export async function unwrapUserKey(wrapped, passphrase) {
  if (!wrapped || wrapped.version !== 1 || !wrapped.kdf || !wrapped.wrap) throw new Error('not a wrapped user key');
  const kek = await passphraseKey(passphrase, fromBase64(wrapped.kdf.salt), wrapped.kdf.iterations);
  try {
    return await subtle.unwrapKey('raw', fromBase64(wrapped.wrappedKey), kek, { name: 'AES-GCM', iv: fromBase64(wrapped.wrap.iv) },
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } catch {
    throw new Error('could not open the key: wrong passphrase or damaged key');
  }
}

export const isEncrypted = (cell) => typeof cell === 'string' && cell.startsWith(CELL_PREFIX);

// Encrypt one answer (any JSON value) for the column fieldId.
export async function encryptField(key, fieldId, value) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(String(fieldId)) }, key, enc.encode(JSON.stringify(value)));
  return `${CELL_PREFIX}${toBase64(iv)}:${toBase64(ct)}`;
}

// Decrypt one cell made by encryptField for the same column.
export async function decryptField(key, fieldId, cell) {
  if (!isEncrypted(cell)) throw new Error(`${fieldId}: not an encrypted cell`);
  const [iv, ct] = cell.slice(CELL_PREFIX.length).split(':');
  try {
    const clear = await subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData: enc.encode(String(fieldId)) }, key, fromBase64(ct));
    return JSON.parse(dec.decode(clear));
  } catch {
    throw new Error(`${fieldId}: could not decrypt (wrong key, wrong column or damaged cell)`);
  }
}
