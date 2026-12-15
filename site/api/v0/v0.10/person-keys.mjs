// The person's key pairs (plan item B2, decided by the owner on 13 Dec 2026: "two key pairs: one for the person, kept
// in Drive app data; one for the device, kept in the browser"). WebCrypto only, so it runs in the browser and in Node 22.
//
// - Two pairs on P-256: ECDH (anything encrypted to the person, such as the data key handed to an agent in plan item
//   B6) and ECDSA with SHA-256 (signing). Both are made in the browser; only their JWKs leave createPersonKeys().
// - A JWK is checked strictly (checkJwk): kty "EC", crv "P-256", x and y (and d for a private half) as 43 characters of
//   base64url in canonical form, key_ops exactly those of its use, ext only true, and no other field. A point off the
//   curve is refused when it is imported. Canonical (review HC64-1): 32 bytes take 43 base64url characters, and the
//   last one carries 4 bits of the key and 2 unused bits, so four spellings decode to the same bytes. Only the one
//   with the unused bits zero is accepted (a last character in CANONICAL_LAST), so one key has one fingerprint.
// - A JWK this page exported from a key it has just made (exportedJwk) is read for its kty, crv, x, y and d only: its
//   key_ops and ext are the browser's, and browsers have differed on them (Chromium 158 gives [] for an ECDH public
//   key, as checkJwk wants), so they are dropped and set from the key's use. JWKs from anywhere else stay strict.
// - fingerprint(publicJwk): the SHA-256 of the RFC 7638 form {"crv","kty","x","y"} (fields in that order, no spaces),
//   with x and y decoded and encoded again (so only the 32 bytes count), shown as 64 lower-case hex characters (not
//   the base64url form RFC 7638 uses); showFingerprint() gives its first 32 in groups of four, for people to compare.
// - sign / verify: ECDSA P-256 SHA-256 over "health-check/sign/v1", a newline, the context, a newline, then the bytes,
//   so a signature made for one use never verifies for another. The signature is 64 bytes (r then s), in base64.
// - wrapTo / unwrapWith: hand bytes to the holder of an ECDH private key. A fresh ephemeral P-256 pair, ECDH to 256
//   bits, HKDF-SHA256 (empty salt: fine here, as every wrap has its own fresh ephemeral key, so the input secret is
//   never reused and RFC 5869 allows no salt) to an AES-GCM 256 key, a 12-byte random IV. The HKDF info and the AES-GCM
//   additional data are the same text: "health-check/wrap/v1", the context, the recipient's fingerprint and the
//   ephemeral key's fingerprint, one per line. A wrap made for another context or recipient, or with any byte changed,
//   fails to open.
// - The person's record (personKeysRecord): the public halves and their fingerprints in clear, the private halves in
//   one enc3 value (crypto.mjs sealField) under the data key, bound to the sheet name "person-keys", the ECDH
//   fingerprint, the ECDSA fingerprint and the record's created time. openPersonKeys() checks every part and gives the
//   private halves back as non-extractable keys. Each private half is checked against its public half by a round trip
//   (privateMatchesPublic, review HC65-2), so a d from another key is refused.
import { toBase64, fromBase64, sealField, decryptField, CryptoError, SEALED_CELL_PREFIX } from './crypto.mjs';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

export const PERSON_KEYS_KIND = 'health-check-person-keys';
export const PERSON_KEYS_CONTEXT = 'person-keys';
export const SIGN_CONTEXT = 'health-check/sign/v1';
export const WRAP_CONTEXT = 'health-check/wrap/v1';
export const WRAPPED_KIND = 'health-check-wrapped';
export const WRAP_ALG = 'ECDH-ES-P256+HKDF-SHA256+A256GCM';
// The most a wrap carries: enough for a key record, never a sheet.
export const MAX_WRAP_BYTES = 16 * 1024;
const CURVE = 'P-256';
// What each half may do, as WebCrypto exports it.
export const KEY_OPS = Object.freeze({
  ecdh: Object.freeze({ public: Object.freeze([]), private: Object.freeze(['deriveBits']) }),
  ecdsa: Object.freeze({ public: Object.freeze(['verify']), private: Object.freeze(['sign']) }),
});
const ALGS = { ecdh: { name: 'ECDH', namedCurve: CURVE }, ecdsa: { name: 'ECDSA', namedCurve: CURVE } };
const B64U = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
// The last characters whose 2 unused low bits are zero (review HC64-1).
export const CANONICAL_LAST = 'AEIMQUYcgkosw048';
const B64U_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
// 43 characters of canonical base64url <-> 32 bytes.
const b64uBytes = (s) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '=');
const bytesB64u = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 1 >= bytes.length ? 2 : i + 2 >= bytes.length ? 3 : 4;
    for (let j = 0; j < chars; j++) out += B64U_ALPHABET[(n >> (18 - 6 * j)) & 63];
  }
  return out;
};
// The canonical spelling of 43 base64url characters (the same bytes, encoded again).
const canonical = (s) => { const b = b64uBytes(s); if (b.length !== 32) bad('not 32 bytes'); return bytesB64u(b); };
const HEX64 = /^[0-9a-f]{64}$/;
const CONTEXT = /^[a-z0-9][a-z0-9./-]{0,63}$/;

const bad = (message, code = 'jwk_format') => { throw new CryptoError(message, code); };
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const bytesOf = (data) => {
  if (typeof data === 'string') return enc.encode(data);
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return bad('the data must be text or bytes', 'data_format');
};
const checkContext = (context) => {
  if (typeof context !== 'string' || !CONTEXT.test(context)) bad('a context is needed: lower case letters, digits, dots, slashes and hyphens, at most 64', 'context_format');
  return context;
};
const checkUse = (use) => { if (use !== 'ecdh' && use !== 'ecdsa') bad('the use must be "ecdh" or "ecdsa"', 'jwk_use'); };

// Check one JWK and give back its canonical copy: { kty, crv, x, y, [d], key_ops }.
// part: 'public' or 'private'. Throws CryptoError 'jwk_format' on anything else.
export function checkJwk(jwk, use, part = 'public') {
  checkUse(use);
  if (part !== 'public' && part !== 'private') bad('the part must be "public" or "private"', 'jwk_use');
  if (!plain(jwk)) bad('a key must be a JWK object');
  const allowed = new Set(['kty', 'crv', 'x', 'y', 'key_ops', 'ext', ...(part === 'private' ? ['d'] : [])]);
  for (const k of Object.keys(jwk)) if (!allowed.has(k)) bad(`a ${part} key may not have the field "${k}"`);
  if (jwk.kty !== 'EC' || jwk.crv !== CURVE) bad('only P-256 keys are accepted');
  for (const k of part === 'private' ? ['x', 'y', 'd'] : ['x', 'y']) {
    if (typeof jwk[k] !== 'string' || !B64U.test(jwk[k])) bad(`the key's ${k} is not 32 bytes of canonical base64url`);
  }
  const ops = KEY_OPS[use][part];
  if ('key_ops' in jwk && (!Array.isArray(jwk.key_ops) || jwk.key_ops.length !== ops.length || ops.some((op, i) => jwk.key_ops[i] !== op))) {
    bad(`a ${use} ${part} key's key_ops must be [${ops.join(', ')}]`);
  }
  if ('ext' in jwk && jwk.ext !== true) bad('a key\'s ext may only be true');
  const out = { kty: 'EC', crv: CURVE, x: jwk.x, y: jwk.y };
  if (part === 'private') out.d = jwk.d;
  out.key_ops = [...ops];
  return out;
}

// A JWK this page has just exported from a key it made: key_ops and ext are the browser's, so they are dropped and set
// from the use; every other field is checked as checkJwk checks it. Never for a JWK from outside.
export function exportedJwk(jwk, use, part = 'public') {
  if (!plain(jwk)) bad('a key must be a JWK object');
  const { key_ops: _ops, ext: _ext, ...rest } = jwk;
  return checkJwk(rest, use, part);
}

const forImport = ({ kty, crv, x, y, d }) => (d === undefined ? { kty, crv, x, y } : { kty, crv, x, y, d });
// A public half as a CryptoKey (a point off the curve is refused here).
export async function importPublic(jwk, use) {
  const clean = checkJwk(jwk, use, 'public');
  try { return await subtle.importKey('jwk', forImport(clean), ALGS[use], true, [...KEY_OPS[use].public]); }
  catch { return bad('the public key is not a point on P-256'); }
}
// A private half as a non-extractable CryptoKey.
export async function importPrivate(jwk, use) {
  const clean = checkJwk(jwk, use, 'private');
  try { return await subtle.importKey('jwk', forImport(clean), ALGS[use], false, [...KEY_OPS[use].private]); }
  catch { return bad('the private key is not a valid P-256 key'); }
}

// True only when the private key (a CryptoKey, or a private JWK) is the private half of the public JWK, shown by a
// round trip rather than by comparing x and y (review HC65-2: a JWK's d is not tied to its x and y by the format, and
// not every browser checks it on import). ECDSA: sign 32 random bytes, verify with the public key. ECDH: derive with a
// fresh ephemeral pair both ways (the private key with the ephemeral public, the ephemeral private with the public
// key) and compare the two secrets. A private JWK that will not import is false.
export async function privateMatchesPublic(privateKey, publicJwk, use) {
  checkUse(use);
  const pub = await importPublic(publicJwk, use);
  let priv;
  try { priv = await keyFor(privateKey, use, 'private'); } catch { return false; }
  try {
    if (use === 'ecdsa') {
      const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
      const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, challenge);
      return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, challenge);
    }
    const eph = await subtle.generateKey(ALGS.ecdh, false, ['deriveBits']);
    const one = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: eph.publicKey }, priv, 256));
    const two = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256));
    return one.length === 32 && two.length === 32 && one.every((b, i) => b === two[i]);
  } catch { return false; }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// The SHA-256 of the RFC 7638 thumbprint input, as 64 hex characters. The same key gives the same fingerprint
// whatever its use, key_ops or field order.
export async function fingerprint(publicJwk) {
  if (!plain(publicJwk) || publicJwk.kty !== 'EC' || publicJwk.crv !== CURVE || typeof publicJwk.x !== 'string' || typeof publicJwk.y !== 'string' ||
      !B64U.test(publicJwk.x) || !B64U.test(publicJwk.y)) {
    bad('a fingerprint needs a P-256 public key in canonical base64url');
  }
  // From the bytes, encoded again: only the point counts, never its spelling (review HC64-1).
  const input = `{"crv":"${CURVE}","kty":"EC","x":"${canonical(publicJwk.x)}","y":"${canonical(publicJwk.y)}"}`;
  return hex(await subtle.digest('SHA-256', enc.encode(input)));
}
// For people: the first 32 hex characters (128 bits) in eight groups of four.
export function showFingerprint(fp) {
  if (typeof fp !== 'string' || !HEX64.test(fp)) bad('not a fingerprint', 'fingerprint_format');
  return fp.slice(0, 32).match(/.{4}/g).join(' ');
}

async function pairJwks(use) {
  const pair = await subtle.generateKey(ALGS[use], true, use === 'ecdh' ? ['deriveBits'] : ['sign', 'verify']);
  return {
    publicJwk: exportedJwk(await subtle.exportKey('jwk', pair.publicKey), use, 'public'),
    privateJwk: exportedJwk(await subtle.exportKey('jwk', pair.privateKey), use, 'private'),
  };
}
// Two new pairs: { ecdh: { publicJwk, privateJwk }, ecdsa: { publicJwk, privateJwk } }. The private JWKs are for
// personKeysRecord() only: seal them, then drop them.
export async function createPersonKeys() {
  return { ecdh: await pairJwks('ecdh'), ecdsa: await pairJwks('ecdsa') };
}

const signedBytes = (context, data) => {
  const head = enc.encode(`${SIGN_CONTEXT}\n${checkContext(context)}\n`);
  const body = bytesOf(data);
  const out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length);
  return out;
};
const keyFor = async (key, use, part) => {
  if (key && typeof key === 'object' && key.type === part && typeof key.algorithm === 'object') {
    if (key.algorithm.name !== ALGS[use].name || key.algorithm.namedCurve !== CURVE) bad(`not a ${use} ${part} key`, 'key_type');
    return key;
  }
  return part === 'public' ? importPublic(key, use) : importPrivate(key, use);
};
// Sign bytes or text for one context with an ECDSA private key (a CryptoKey, or a private JWK) -> base64 (64 bytes).
// ECDSA signatures are malleable (review HC73-2): from one valid signature anyone can make another valid one for the
// same bytes (s and n - s), and each signing gives a new one. Never use a signature as an identifier or to tell two
// things apart (de-duplication, a map key, an id): use the signed bytes, or their hash. Nothing here does.
export async function sign(privateKey, data, context) {
  const message = signedBytes(context, data);
  const key = await keyFor(privateKey, 'ecdsa', 'private');
  return toBase64(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, message));
}
// True only when the signature was made by that key's private half, for those bytes and that context. A signature
// that is not 64 bytes of base64 is false; a key that is not valid throws.
export async function verify(publicKey, signature, data, context) {
  const message = signedBytes(context, data);
  const key = await keyFor(publicKey, 'ecdsa', 'public');
  let sig;
  try { sig = typeof signature === 'string' ? fromBase64(signature) : null; } catch { sig = null; }
  if (!sig || sig.length !== 64) return false;
  return subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, message);
}

const wrapInfo = (context, to, epk) => enc.encode([WRAP_CONTEXT, context, to, epk].join('\n'));
async function wrapKey(privateKey, publicKey, info) {
  const bits = await subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const base = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// Encrypt bytes to the holder of an ECDH key pair, given its public JWK, for one context (such as "data-key").
// -> { v: 1, kind, alg, context, to, epk, iv, ct }: plain JSON, safe to show as text or a QR code.
export async function wrapTo(publicJwk, bytes, context) {
  checkContext(context);
  const data = bytesOf(bytes);
  if (data.length > MAX_WRAP_BYTES) bad(`a wrap carries at most ${MAX_WRAP_BYTES} bytes`, 'data_format');
  const recipient = await importPublic(publicJwk, 'ecdh');
  const to = await fingerprint(publicJwk);
  const eph = await subtle.generateKey(ALGS.ecdh, true, ['deriveBits']);
  const epk = exportedJwk(await subtle.exportKey('jwk', eph.publicKey), 'ecdh', 'public');
  const info = wrapInfo(context, to, await fingerprint(epk));
  const key = await wrapKey(eph.privateKey, recipient, info);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: info }, key, data);
  return { v: 1, kind: WRAPPED_KIND, alg: WRAP_ALG, context, to, epk, iv: toBase64(iv), ct: toBase64(ct) };
}
const WRAP_FIELDS = ['v', 'kind', 'alg', 'context', 'to', 'epk', 'iv', 'ct'];
// Open a wrap with the recipient's ECDH private key (a CryptoKey, or a private JWK), for the context expected.
// -> Uint8Array. Throws CryptoError: 'wrap_format' (not a wrap, or another context), 'wrong_key' (a private JWK whose
// fingerprint is not the wrap's recipient), 'unwrap_failed' (another key, or any byte changed).
export async function unwrapWith(privateKey, wrapped, context) {
  checkContext(context);
  const format = (why) => bad(`not a wrap this page can open: ${why}`, 'wrap_format');
  if (!plain(wrapped) || Object.keys(wrapped).length !== WRAP_FIELDS.length || WRAP_FIELDS.some((k) => !(k in wrapped))) format('its fields');
  if (wrapped.v !== 1 || wrapped.kind !== WRAPPED_KIND || wrapped.alg !== WRAP_ALG) format('its version or algorithm');
  if (wrapped.context !== context) format('it was made for another use');
  if (typeof wrapped.to !== 'string' || !HEX64.test(wrapped.to)) format('its recipient');
  let epk, iv, ct;
  try { epk = await importPublic(wrapped.epk, 'ecdh'); } catch { format('its ephemeral key'); }
  try { iv = fromBase64(wrapped.iv); ct = fromBase64(wrapped.ct); } catch { format('its encoding'); }
  if (iv.length !== 12 || ct.length < 16 || ct.length > MAX_WRAP_BYTES + 16) format('its sizes');
  if (!(privateKey && typeof privateKey === 'object' && privateKey.type === 'private')) {
    const clean = checkJwk(privateKey, 'ecdh', 'private');
    if (await fingerprint(clean) !== wrapped.to) bad('this wrap was made for another key', 'wrong_key');
  }
  const key = await keyFor(privateKey, 'ecdh', 'private');
  const info = wrapInfo(context, wrapped.to, await fingerprint(wrapped.epk));
  try {
    const aes = await wrapKey(key, epk, info);
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: info }, aes, ct));
  } catch {
    return bad('could not open the wrap: another key, or it was changed', 'unwrap_failed');
  }
}

// The stored record: public halves and fingerprints in clear, private halves sealed under the data key.
const RECORD_FIELDS = ['version', 'kind', 'created', 'ecdh', 'ecdsa', 'sealed'];
const sealContext = (ecdhFp, ecdsaFp, created) => ({ sheet: PERSON_KEYS_CONTEXT, responseId: ecdhFp, fieldId: ecdsaFp, savedAt: created });
export async function personKeysRecord(keys, dataKey, created = new Date().toISOString()) {
  if (!plain(keys) || !plain(keys.ecdh) || !plain(keys.ecdsa)) bad('person keys need an ecdh and an ecdsa pair');
  if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) bad('the created time must be a date', 'record_format');
  const half = async (use) => {
    const pub = checkJwk(keys[use].publicJwk, use, 'public');
    const priv = checkJwk(keys[use].privateJwk, use, 'private');
    if (priv.x !== pub.x || priv.y !== pub.y) bad(`the ${use} private key does not match its public key`);
    // d as well as x and y (review HC65-2): a round trip with the key.
    if (!(await privateMatchesPublic(priv, pub, use))) bad(`the ${use} private key does not match its public key`);
    return { pub, priv, fp: await fingerprint(pub) };
  };
  const ecdh = await half('ecdh'), ecdsa = await half('ecdsa');
  const sealed = await sealField(dataKey, sealContext(ecdh.fp, ecdsa.fp, created), { ecdh: ecdh.priv, ecdsa: ecdsa.priv });
  return {
    version: 1, kind: PERSON_KEYS_KIND, created,
    ecdh: { publicJwk: ecdh.pub, fingerprint: ecdh.fp },
    ecdsa: { publicJwk: ecdsa.pub, fingerprint: ecdsa.fp },
    sealed,
  };
}
// The record's shape, checked without the data key (the store does this on every read and write): exact fields, the
// public halves valid, the sealed part an enc3 value. -> the public part { created, ecdh, ecdsa } (no private half).
export function checkPersonKeysRecord(record) {
  const format = (why) => bad(`not a person keys record: ${why}`, 'record_format');
  if (!plain(record) || Object.keys(record).length !== RECORD_FIELDS.length || RECORD_FIELDS.some((k) => !(k in record))) format('its fields');
  if (record.version !== 1 || record.kind !== PERSON_KEYS_KIND) format('its version');
  if (typeof record.created !== 'string' || record.created.length > 40 || !Number.isFinite(Date.parse(record.created))) format('its created time');
  const half = (use) => {
    const h = record[use];
    if (!plain(h) || Object.keys(h).length !== 2 || typeof h.fingerprint !== 'string' || !HEX64.test(h.fingerprint)) format(`its ${use} half`);
    return { publicJwk: checkJwk(h.publicJwk, use, 'public'), fingerprint: h.fingerprint };
  };
  const out = { created: record.created, ecdh: half('ecdh'), ecdsa: half('ecdsa') };
  if (typeof record.sealed !== 'string' || !record.sealed.startsWith(SEALED_CELL_PREFIX) || record.sealed.length > 4096) format('its sealed part');
  return out;
}
// The public part with each fingerprint checked against its key. -> { created, ecdh, ecdsa }.
export async function publicPersonKeys(record) {
  const out = checkPersonKeysRecord(record);
  for (const use of ['ecdh', 'ecdsa']) {
    if (await fingerprint(out[use].publicJwk) !== out[use].fingerprint) bad(`the ${use} fingerprint does not match its key`, 'record_format');
  }
  return out;
}
// Open the record with the data key: { created, ecdh: { publicJwk, fingerprint, privateKey }, ecdsa: { ... } }, each
// privateKey a non-extractable CryptoKey. Throws CryptoError 'person_keys_open_failed' with another data key, a sealed
// part moved from another record, or any part changed.
export async function openPersonKeys(record, dataKey) {
  const pub = await publicPersonKeys(record);
  let priv;
  try {
    priv = await decryptField(dataKey, sealContext(pub.ecdh.fingerprint, pub.ecdsa.fingerprint, pub.created), record.sealed);
  } catch { return bad('could not open the person keys: another data key, or the record was changed', 'person_keys_open_failed'); }
  if (!plain(priv) || Object.keys(priv).length !== 2) bad('the person keys hold something else', 'person_keys_open_failed');
  const out = { created: pub.created };
  for (const use of ['ecdh', 'ecdsa']) {
    const jwk = plain(priv[use]) ? priv[use] : null;
    if (!jwk || jwk.x !== pub[use].publicJwk.x || jwk.y !== pub[use].publicJwk.y) bad('the person keys do not match their public halves', 'person_keys_open_failed');
    let privateKey;
    try { privateKey = await importPrivate(jwk, use); } catch { bad('the person keys do not match their public halves', 'person_keys_open_failed'); }
    // d as well as x and y (review HC65-2): a round trip with the key.
    if (!(await privateMatchesPublic(privateKey, pub[use].publicJwk, use))) bad('the person keys do not match their public halves', 'person_keys_open_failed');
    out[use] = { ...pub[use], privateKey };
  }
  return out;
}
// Reseal (review HC64-4): the same person keys under a new data key, for when the data key is rotated (plan item B6).
// The record is written once under its file name, so rotation never changes it in place. Rotation will: open the old
// record with the old data key, call resealPersonKeys(record, oldDataKey, newDataKey), write the result as a new file
// <prefix>.person-keys.v2.json (v3 for the rotation after that, and so on), read it back and open it with the new data
// key, and only then use the new data key; the old file is kept. A read takes the highest numbered file that opens
// with the data key in use. The public halves, their fingerprints and `created` stay the same (they name the person),
// so wraps made to the person and signatures they made stay valid. -> a new record; the one given is not changed.
// Throws CryptoError 'person_keys_open_failed' when the old data key does not open the record.
export async function resealPersonKeys(record, oldDataKey, newDataKey) {
  const pub = await publicPersonKeys(record);
  let priv;
  try {
    priv = await decryptField(oldDataKey, sealContext(pub.ecdh.fingerprint, pub.ecdsa.fingerprint, pub.created), record.sealed);
  } catch { return bad('could not open the person keys: another data key, or the record was changed', 'person_keys_open_failed'); }
  if (!plain(priv) || Object.keys(priv).length !== 2 || !plain(priv.ecdh) || !plain(priv.ecdsa)) bad('the person keys hold something else', 'person_keys_open_failed');
  const keys = {
    ecdh: { publicJwk: pub.ecdh.publicJwk, privateJwk: priv.ecdh },
    ecdsa: { publicJwk: pub.ecdsa.publicJwk, privateJwk: priv.ecdsa },
  };
  const next = await personKeysRecord(keys, newDataKey, pub.created);
  if (next.ecdh.fingerprint !== pub.ecdh.fingerprint || next.ecdsa.fingerprint !== pub.ecdsa.fingerprint) bad('the person keys changed in the reseal', 'person_keys_open_failed');
  return next;
}
