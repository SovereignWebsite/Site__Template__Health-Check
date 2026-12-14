// Agent access (plan item B6, phase 1, decided by the owner on 13 Dec 2026): "the agent (Claude, ChatGPT, any with
// Drive access) shows its session public key as a QR or text with a fingerprint; on a 'Grant access' page the person
// scans or pastes it, checks the fingerprint, chooses what to grant, and the browser wraps the key(s) to it (ECDH
// P-256, HKDF, AES-GCM) as a QR or text; the agent unwraps and can read and write the encrypted points. For now one
// key for all data." WebCrypto only, so it runs in the browser, in Node 22 and in an agent's own script.
//
// - An agent key: { v: 1, kind: 'health-check-agent-key', name, publicJwk }, an ECDH P-256 public key and a short
//   name the agent gives itself. As JSON, or as the compact text "hcak1.<x>.<y>.<name as base64url>". parseAgentKey
//   reads either strictly (checkJwk: canonical x and y, the point on the curve) and gives { name, publicJwk,
//   fingerprint }.
// - A grant: { v: 1, kind: 'health-check-grant', to, name, wrapped, granted, by, signature }. wrapped is
//   person-keys.mjs wrapTo(agent key, the 32 bytes of the data key, context 'data-key'); to is the agent key's
//   fingerprint, by the person's ECDSA fingerprint, signature the person's ECDSA signature (context 'grant') over
//   grantBytes(grant), the grant without its signature as JSON with its fields in a fixed order. Its text is that
//   JSON on one line, signature included (grantText).
// - openGrant(text, agentPrivateJwk, { personPublicJwk }) is the reference unwrap for an agent: the data key's 32
//   bytes. With personPublicJwk it also checks the signature.
// - The grants list (<prefix>.grants.json in app data): { version: 1, kind: 'health-check-grants', revision, grants:
//   [{ fingerprint, publicJwk, name, granted, revoked? }], signature }, signed by the person's ECDSA key (context
//   'grants') with a revision, as the device list is (device-key.mjs). A grant is never dropped from it; revoked is
//   permanent. Marking a grant revoked does not take back a key already given: only rotating the data key does
//   (later). The list holds public keys and names only, never a wrapped key.
import { checkJwk, fingerprint, importPublic, wrapTo, unwrapWith, sign, verify } from './person-keys.mjs';
import { CryptoError } from './crypto.mjs';

export const AGENT_KEY_KIND = 'health-check-agent-key';
export const AGENT_KEY_PREFIX = 'hcak1';
export const GRANT_KIND = 'health-check-grant';
export const GRANTS_KIND = 'health-check-grants';
// The wrap's context (person-keys.mjs wrapTo) and the signatures' contexts (person-keys.mjs sign).
export const DATA_KEY_CONTEXT = 'data-key';
export const GRANT_SIGN_CONTEXT = 'grant';
export const GRANTS_SIGN_CONTEXT = 'grants';
export const MAX_GRANTS = 100;
export const MAX_AGENT_KEY_TEXT = 1024;
export const MAX_GRANT_TEXT = 4096;
// A name: letters, digits, spaces and . _ - ( ), 1 to 40 characters, not starting or ending with a space.
const NAME = /^[A-Za-z0-9._()-](?:[A-Za-z0-9 ._()-]{0,38}[A-Za-z0-9._()-])?$/;
const HEX64 = /^[0-9a-f]{64}$/;
const B64U43 = /^[A-Za-z0-9_-]{43}$/;
const SIG = /^[A-Za-z0-9+/]{86}==$/;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const isTime = (t) => typeof t === 'string' && t.length <= 40 && Number.isFinite(Date.parse(t));
const bad = (message, code) => { throw new CryptoError(message, code); };
const exact = (obj, fields) => plain(obj) && Object.keys(obj).length === fields.length && fields.every((k) => k in obj);
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

// JSON.parse, refusing an object with the same key twice (review HC67-4: JSON.parse keeps the last, so two readers
// could see two different keys or grants in one text). Throws SyntaxError.
function parseJsonOnce(text) {
  const doc = JSON.parse(text);
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top && top.keys && top.expectKey) {
        const key = JSON.parse(text.slice(i, j + 1));
        if (top.keys.has(key)) throw new SyntaxError('a key appears twice');
        top.keys.add(key);
        top.expectKey = false;
      }
      i = j;
    } else if (c === '{') stack.push({ keys: new Set(), expectKey: true });
    else if (c === '[') stack.push({});
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',' && stack[stack.length - 1]?.keys) stack[stack.length - 1].expectKey = true;
  }
  return doc;
}

export const checkAgentName = (name) => typeof name === 'string' && NAME.test(name);

// The agent key's public JWK, canonical (checkJwk) and on the curve (importPublic). Throws 'agent_key_format'.
async function agentJwk(jwk) {
  let clean;
  try { clean = checkJwk(jwk, 'ecdh', 'public'); await importPublic(clean, 'ecdh'); }
  catch { bad('the agent key is not an ECDH P-256 public key in canonical form', 'agent_key_format'); }
  return clean;
}

// Read an agent key from what the person pasted or scanned: JSON or compact text. -> { name, publicJwk, fingerprint }.
// Strict: exact fields, version 1, the kind, a name as checkAgentName, canonical x and y. Throws CryptoError
// 'agent_key_format'.
export async function parseAgentKey(text) {
  const format = (why) => bad(`not an agent key: ${why}`, 'agent_key_format');
  if (typeof text !== 'string') format('not text');
  // The cap applies to the text as given, before trim (review HC67-4), so no amount of padding is read.
  if (text.length > MAX_AGENT_KEY_TEXT) format('too long');
  const t = text.trim();
  if (!t) format('empty');
  let name, x, y;
  if (t.startsWith('{')) {
    let doc;
    try { doc = parseJsonOnce(t); } catch { format('not JSON, or a key appears twice'); }
    if (!exact(doc, ['v', 'kind', 'name', 'publicJwk'])) format('its fields');
    if (doc.v !== 1 || doc.kind !== AGENT_KEY_KIND) format('its version or kind');
    if (!checkAgentName(doc.name)) format('its name');
    const jwk = await agentJwk(doc.publicJwk);
    return { name: doc.name, publicJwk: jwk, fingerprint: await fingerprint(jwk) };
  }
  const parts = t.split('.');
  if (parts.length !== 4 || parts[0] !== AGENT_KEY_PREFIX) format(`compact text starts ${AGENT_KEY_PREFIX}. and has four parts`);
  [, x, y, name] = parts;
  if (!B64U43.test(x) || !B64U43.test(y) || !/^[A-Za-z0-9_-]{1,56}$/.test(name)) format('its parts');
  try { name = dec.decode(fromB64u(name)); } catch { format('its name'); }
  if (!checkAgentName(name) || agentNameText(name) !== parts[3]) format('its name');
  const jwk = await agentJwk({ kty: 'EC', crv: 'P-256', x, y });
  return { name, publicJwk: jwk, fingerprint: await fingerprint(jwk) };
}
const agentNameText = (name) => b64u(enc.encode(name));
// An agent key's compact text and JSON, from { name, publicJwk }.
export function agentKeyText({ name, publicJwk }) {
  if (!checkAgentName(name)) bad('the agent name is letters, digits, spaces and . _ - ( ), at most 40', 'agent_key_format');
  const jwk = checkJwk(publicJwk, 'ecdh', 'public');
  return `${AGENT_KEY_PREFIX}.${jwk.x}.${jwk.y}.${agentNameText(name)}`;
}
export function agentKeyJson({ name, publicJwk }) {
  if (!checkAgentName(name)) bad('the agent name is letters, digits, spaces and . _ - ( ), at most 40', 'agent_key_format');
  return JSON.stringify({ v: 1, kind: AGENT_KEY_KIND, name, publicJwk: checkJwk(publicJwk, 'ecdh', 'public') });
}
// A new agent key pair, as an agent makes one (and the page's "Example agent"): { name, publicJwk, privateJwk,
// fingerprint, text }. The private JWK is the agent's to keep; it never goes to the person.
export async function createAgentKey(name) {
  if (!checkAgentName(name)) bad('the agent name is letters, digits, spaces and . _ - ( ), at most 40', 'agent_key_format');
  const pair = await globalThis.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
  const priv = await globalThis.crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicJwk = checkJwk({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }, 'ecdh', 'public');
  const privateJwk = checkJwk({ kty: priv.kty, crv: priv.crv, x: priv.x, y: priv.y, d: priv.d }, 'ecdh', 'private');
  return { name, publicJwk, privateJwk, fingerprint: await fingerprint(publicJwk), text: agentKeyText({ name, publicJwk }) };
}

// A grant checked strictly: exact fields in a fixed order, the wrap's shape (opened only by unwrapWith). -> a copy
// whose JSON has every field in the same order, so the same grant gives the same bytes. Throws 'grant_format'.
const WRAP_FIELDS = ['v', 'kind', 'alg', 'context', 'to', 'epk', 'iv', 'ct'];
export function checkGrant(grant) {
  const format = (why) => bad(`not a grant: ${why}`, 'grant_format');
  if (!exact(grant, ['v', 'kind', 'to', 'name', 'wrapped', 'granted', 'by', 'signature'])) format('its fields');
  if (grant.v !== 1 || grant.kind !== GRANT_KIND) format('its version or kind');
  if (typeof grant.to !== 'string' || !HEX64.test(grant.to) || typeof grant.by !== 'string' || !HEX64.test(grant.by)) format('its fingerprints');
  if (!checkAgentName(grant.name)) format('its name');
  if (!isTime(grant.granted)) format('its time');
  if (typeof grant.signature !== 'string' || !SIG.test(grant.signature)) format('its signature');
  const w = grant.wrapped;
  if (!exact(w, WRAP_FIELDS) || w.context !== DATA_KEY_CONTEXT || w.to !== grant.to) format('its wrapped key');
  if (!plain(w.epk) || typeof w.iv !== 'string' || typeof w.ct !== 'string' || w.iv.length > 32 || w.ct.length > 256) format('its wrapped key');
  let epk;
  try { epk = checkJwk(w.epk, 'ecdh', 'public'); } catch { format('its wrapped key'); }
  const wrapped = { v: w.v, kind: w.kind, alg: w.alg, context: w.context, to: w.to, epk, iv: w.iv, ct: w.ct };
  return { v: 1, kind: GRANT_KIND, to: grant.to, name: grant.name, wrapped, granted: grant.granted, by: grant.by, signature: grant.signature };
}
// The bytes signed: the checked grant without its signature, as JSON.
export function grantBytes(grant) {
  const { signature: _s, ...rest } = checkGrant(grant.signature ? grant : { ...grant, signature: 'A'.repeat(86) + '==' });
  return JSON.stringify(rest);
}
// The grant's text: its checked JSON on one line.
export const grantText = (grant) => JSON.stringify(checkGrant(grant));
// Read a grant's text (or the object). Throws 'grant_format'.
export function readGrant(text) {
  let doc = text;
  if (typeof text === 'string') {
    if (text.length > MAX_GRANT_TEXT) bad('not a grant: too long', 'grant_format');
    try { doc = parseJsonOnce(text.trim()); } catch { bad('not a grant: not JSON, or a key appears twice', 'grant_format'); }
  }
  return checkGrant(doc);
}

// Make a grant: the data key's 32 bytes wrapped to the agent key, signed by the person. agentKey: parseAgentKey's
// result. personKeys: { ecdsa: { fingerprint, privateKey } } (drive-store's opened person keys). -> { grant, text }.
export async function grantTo(agentKey, dataKeyBytes, { personKeys, now = () => new Date().toISOString() } = {}) {
  if (!plain(agentKey) || !checkAgentName(agentKey.name)) bad('not an agent key', 'agent_key_format');
  const publicJwk = await agentJwk(agentKey.publicJwk);
  const to = await fingerprint(publicJwk);
  if (agentKey.fingerprint !== undefined && agentKey.fingerprint !== to) bad('the agent key does not match its fingerprint', 'agent_key_format');
  if (!(dataKeyBytes instanceof Uint8Array) || dataKeyBytes.length !== 32) bad('the data key is 32 bytes', 'data_format');
  const by = personKeys?.ecdsa?.fingerprint;
  if (typeof by !== 'string' || !HEX64.test(by) || !personKeys.ecdsa.privateKey) bad('the person\'s signing key is needed', 'key_type');
  const granted = now();
  const wrapped = await wrapTo(publicJwk, dataKeyBytes, DATA_KEY_CONTEXT);
  const unsigned = { v: 1, kind: GRANT_KIND, to, name: agentKey.name, wrapped, granted, by };
  const signature = await sign(personKeys.ecdsa.privateKey, grantBytes(unsigned), GRANT_SIGN_CONTEXT);
  const grant = checkGrant({ ...unsigned, signature });
  return { grant, text: JSON.stringify(grant) };
}
// True only when the grant was signed by the person whose ECDSA public key is given (and names that key as by).
export async function verifyGrant(grant, personPublicJwk) {
  let g;
  try { g = checkGrant(grant); } catch { return false; }
  if (await fingerprint(checkJwk(personPublicJwk, 'ecdsa', 'public')) !== g.by) return false;
  return verify(personPublicJwk, g.signature, grantBytes(g), GRANT_SIGN_CONTEXT);
}
// The reference unwrap for an agent: the grant's text (or object) and the agent's ECDH private JWK -> the data key's
// 32 bytes (import them as an AES-GCM 256 key). With personPublicJwk, the signature is checked too ('grant_signature'
// when it fails). Throws CryptoError: 'grant_format', 'wrong_key' (a grant for another key), 'unwrap_failed' (another
// key, or a byte of the wrap changed).
export async function openGrant(text, agentPrivateJwk, { personPublicJwk } = {}) {
  const grant = readGrant(text);
  if (personPublicJwk && !await verifyGrant(grant, personPublicJwk)) bad('the grant is not signed by that person', 'grant_signature');
  const bytes = await unwrapWith(agentPrivateJwk, grant.wrapped, DATA_KEY_CONTEXT);
  if (bytes.length !== 32) bad('the grant does not hold a data key', 'grant_format');
  return bytes;
}

// The grants list. Each entry: { fingerprint, publicJwk, name, granted, revoked? }.
const badList = (why) => bad(`not a grants list: ${why}`, 'grants_format');
export async function checkGrants(doc) {
  const fields = plain(doc) ? Object.keys(doc) : [];
  if (!plain(doc) || fields.some((k) => !['version', 'kind', 'revision', 'grants', 'signature'].includes(k)) || doc.version !== 1 || doc.kind !== GRANTS_KIND ||
      !Array.isArray(doc.grants)) badList('its fields');
  if ('revision' in doc && (!Number.isSafeInteger(doc.revision) || doc.revision < 1)) badList('its revision');
  if ('signature' in doc && (typeof doc.signature !== 'string' || !SIG.test(doc.signature))) badList('its signature');
  if (doc.grants.length > MAX_GRANTS) badList(`more than ${MAX_GRANTS} grants`);
  const seen = new Set();
  const out = [];
  for (const g of doc.grants) {
    const keys = plain(g) ? Object.keys(g) : [];
    if (!plain(g) || keys.some((k) => !['fingerprint', 'publicJwk', 'name', 'granted', 'revoked'].includes(k)) ||
        typeof g.fingerprint !== 'string' || !HEX64.test(g.fingerprint) || seen.has(g.fingerprint) || !checkAgentName(g.name) ||
        !isTime(g.granted) || ('revoked' in g && !isTime(g.revoked))) badList('a grant entry');
    let jwk;
    try { jwk = checkJwk(g.publicJwk, 'ecdh', 'public'); } catch { badList('an agent key'); }
    if (await fingerprint(jwk) !== g.fingerprint) badList('an agent fingerprint');
    seen.add(g.fingerprint);
    out.push({ fingerprint: g.fingerprint, publicJwk: jwk, name: g.name, granted: g.granted, ...('revoked' in g ? { revoked: g.revoked } : {}) });
  }
  return { version: 1, kind: GRANTS_KIND, ...('revision' in doc ? { revision: doc.revision } : {}), grants: out,
    ...('signature' in doc ? { signature: doc.signature } : {}) };
}
export async function grantsBytes(doc) {
  const { signature: _s, ...list } = await checkGrants(doc);
  return JSON.stringify(list);
}
export const grantsRevision = (doc) => (Number.isSafeInteger(doc?.revision) && doc.revision > 0 ? doc.revision : 0);
export async function signGrants(doc, personPrivateKey, revision = grantsRevision(doc) + 1) {
  if (!Number.isSafeInteger(revision) || revision < 1) badList('its revision');
  const { version, kind, grants } = await checkGrants(doc);
  const list = { version, kind, revision, grants };
  return { ...list, signature: await sign(personPrivateKey, JSON.stringify(list), GRANTS_SIGN_CONTEXT) };
}
export async function trustedGrants(doc, personPublicJwk) {
  if (!plain(doc) || typeof doc.signature !== 'string' || !personPublicJwk) return false;
  let bytes;
  try { bytes = await grantsBytes(doc); } catch { return false; }
  return verify(personPublicJwk, doc.signature, bytes, GRANTS_SIGN_CONTEXT);
}
const earliest = (a, b) => (a === undefined ? b : b === undefined ? a : Date.parse(a) <= Date.parse(b) ? a : b);
// Every grant of either list, each once, the earlier granted time and the earlier revoked time. No signature.
export function mergeGrants(a, b) {
  const by = new Map();
  for (const g of [...(a?.grants || []), ...(b?.grants || [])]) {
    const seen = by.get(g.fingerprint);
    if (!seen) { by.set(g.fingerprint, { ...g }); continue; }
    seen.granted = earliest(seen.granted, g.granted);
    const revoked = earliest(seen.revoked, g.revoked);
    if (revoked !== undefined) seen.revoked = revoked;
  }
  const grants = [...by.values()].sort((x, y) => Date.parse(x.granted) - Date.parse(y.granted) || (x.fingerprint < y.fingerprint ? -1 : 1));
  if (grants.length > MAX_GRANTS) badList(`more than ${MAX_GRANTS} grants`);
  return { version: 1, kind: GRANTS_KIND, grants };
}
// The list with every grant in revoked ({ fingerprint: time }) marked revoked, at the earlier time. No signature.
export function withRevocations(doc, revoked = {}) {
  if (!doc) return doc;
  const grants = doc.grants.map((g) => (revoked[g.fingerprint] === undefined ? { ...g } : { ...g, revoked: earliest(g.revoked, revoked[g.fingerprint]) }));
  return { version: 1, kind: GRANTS_KIND, ...('revision' in doc ? { revision: doc.revision } : {}), grants };
}
// One list entry for an agent key (parseAgentKey's result).
export const grantEntry = (agentKey, granted = new Date().toISOString()) =>
  ({ fingerprint: agentKey.fingerprint, publicJwk: checkJwk(agentKey.publicJwk, 'ecdh', 'public'), name: agentKey.name, granted });
