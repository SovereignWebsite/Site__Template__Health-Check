// keystore.mjs: the user's key pair, made in WebCrypto, and its wrapped form for the Drive app data folder.
// The private key leaves memory only wrapped (AES-GCM) by a key derived from a passkey PRF output
// or from a recovery phrase. In use, the private key is non-extractable.
// The column key for Sheets is derived from the key pair (ECDH with its own public key, then HKDF).
import { GoogleApiError } from './errors.mjs';

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 600000; // OWASP Password Storage Cheat Sheet, PBKDF2-HMAC-SHA256
// Bounds on a cost read back from a stored blob: below is cheap to guess, above hangs the page (finding AD-1).
export const PBKDF2_MIN = 600000, PBKDF2_MAX = 2000000;
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const AAD = (kind) => enc.encode(`sw-google-keystore/v1/${kind}`);

export const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

// Recovery phrase: 160 random bits as 32 characters of Crockford base32, in 8 groups of 4.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function generateRecoveryPhrase() {
  const bytes = rand(20); let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  return out.match(/.{4}/g).join('-');
}
const normPhrase = (p) => String(p).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

/** wrapper: { kind: 'prf', bytes: Uint8Array(>=32) } or { kind: 'phrase', phrase: string } */
async function wrappingKey(wrapper, params) {
  if (wrapper.kind === 'prf') {
    const bytes = wrapper.bytes instanceof Uint8Array ? wrapper.bytes : new Uint8Array(wrapper.bytes || []);
    if (bytes.length < 32) throw new GoogleApiError(0, 'PRF output must be at least 32 bytes');
    const ikm = await subtle().importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: params.salt, info: enc.encode('sw-google-keystore/prf/v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }
  if (wrapper.kind === 'phrase') {
    const p = normPhrase(wrapper.phrase || '');
    if (p.length < 32) throw new GoogleApiError(0, 'recovery phrase too short');
    const base = await subtle().importKey('raw', enc.encode(p), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: params.salt, iterations: params.iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }
  throw new GoogleApiError(0, `unknown wrapper kind: ${wrapper.kind}`);
}

async function wrapOne(privateKey, wrapper) {
  const salt = rand(16), iv = rand(12);
  const params = { salt, iterations: PBKDF2_ITERATIONS };
  const wk = await wrappingKey(wrapper, params);
  const ct = await subtle().wrapKey('pkcs8', privateKey, wk, { name: 'AES-GCM', iv, additionalData: AAD(wrapper.kind) });
  const entry = { kind: wrapper.kind, salt: b64(salt), iv: b64(iv), wrapped: b64(ct) };
  if (wrapper.kind === 'phrase') Object.assign(entry, { kdf: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS });
  else entry.kdf = 'HKDF-SHA256';
  return entry;
}

async function unwrapOne(entry, wrapper) {
  if (entry.kind !== wrapper.kind) throw new GoogleApiError(0, `wrapper kind does not match the entry: ${wrapper.kind}`);
  const want = entry.kind === 'phrase' ? 'PBKDF2-SHA256' : 'HKDF-SHA256';
  if (entry.kdf !== want) throw new GoogleApiError(0, `key derivation not supported: ${entry.kdf}`);
  if (entry.kind === 'phrase' && !(Number.isInteger(entry.iterations) && entry.iterations >= PBKDF2_MIN && entry.iterations <= PBKDF2_MAX)) {
    throw new GoogleApiError(0, `PBKDF2 iteration count out of bounds (${PBKDF2_MIN} to ${PBKDF2_MAX})`);
  }
  const wk = await wrappingKey(wrapper, { salt: unb64(entry.salt), iterations: entry.iterations });
  try {
    return await subtle().unwrapKey('pkcs8', unb64(entry.wrapped), wk, { name: 'AES-GCM', iv: unb64(entry.iv), additionalData: AAD(entry.kind) }, CURVE, false, ['deriveBits']);
  } catch {
    throw new GoogleApiError(0, 'could not unlock the key: wrong passkey or recovery phrase');
  }
}

/**
 * newUserKey([wrapper, ...]) -> { blob, keys }
 * blob: JSON-safe, for the app data folder: the public key in clear, the private key only wrapped, once per wrapper.
 * keys: { publicKey, privateKey } with privateKey non-extractable.
 */
export async function newUserKey(wrappers) {
  if (!Array.isArray(wrappers) || !wrappers.length) throw new GoogleApiError(0, 'at least one wrapper (passkey PRF or recovery phrase) is needed');
  const pair = await subtle().generateKey(CURVE, true, ['deriveBits']);
  const wrapped = [];
  for (const w of wrappers) wrapped.push(await wrapOne(pair.privateKey, w));
  const publicJwk = await subtle().exportKey('jwk', pair.publicKey);
  const blob = { v: 1, alg: 'ECDH-P256', created: new Date().toISOString(), publicKey: publicJwk, wrapped };
  // Re-open from the blob, so the key in use is the non-extractable one; the extractable pair is dropped.
  const keys = await openUserKey(blob, wrappers[0]);
  return { blob, keys };
}

/** openUserKey(blob, wrapper) -> { publicKey, privateKey } (privateKey non-extractable) */
export async function openUserKey(blob, wrapper) {
  if (!blob || blob.v !== 1 || blob.alg !== 'ECDH-P256') throw new GoogleApiError(0, 'not a key blob this version reads');
  const entry = blob.wrapped.find((e) => e.kind === wrapper.kind);
  if (!entry) throw new GoogleApiError(0, `no ${wrapper.kind} wrapping in this key blob`);
  const privateKey = await unwrapOne(entry, wrapper);
  const publicKey = await subtle().importKey('jwk', blob.publicKey, CURVE, true, []);
  return { publicKey, privateKey };
}

/** columnKey(keys) -> AES-GCM key for confidential Sheets columns, the same for the same user key. */
export async function columnKey({ publicKey, privateKey }) {
  const shared = await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const ikm = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('sw-google-sheets/column/v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const CELL = 'enc:v1:';
/** encryptCell(key, text, context) -> 'enc:v1:<base64 iv|ciphertext>'. context (a string) is bound in as AES-GCM
 * additional data: sheets.mjs passes spreadsheet id, column and row id, so a cell cannot be moved to another sheet,
 * column or row unnoticed. */
export async function encryptCell(key, text, column) {
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(column) }, key, enc.encode(String(text))));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return CELL + b64(out);
}
export async function decryptCell(key, cell, column) {
  if (typeof cell !== 'string' || !cell.startsWith(CELL)) throw new GoogleApiError(0, `cell in ${column} is not encrypted`);
  const raw = unb64(cell.slice(CELL.length));
  try {
    return dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: enc.encode(column) }, key, raw.slice(12)));
  } catch {
    throw new GoogleApiError(0, `cell in ${column} could not be decrypted with this key`);
  }
}
export const isEncryptedCell = (c) => typeof c === 'string' && c.startsWith(CELL);
