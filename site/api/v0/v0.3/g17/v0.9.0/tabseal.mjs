// tabseal.mjs (v0.9.0): seal a small JSON value to a key pair made in, and kept by, this browser.
// Dinis (13 Dec 2026 ~23:25Z): "Yes to keep the sign in in tab storage, encrypted to a PKI created and also stored on
// that browser". The pair is ECDH P-256, made with WebCrypto; its private key is non-extractable (its bytes can never be
// read out, only used) and is kept in this origin's IndexedDB. Each seal uses a fresh ephemeral ECDH key, HKDF-SHA256
// and AES-GCM-256, with the purpose and client ID bound in as associated data, so a sealed value cannot be moved to
// another use or client. Used by token.mjs for persist: 'tab'.
const ALG = { name: 'ECDH', namedCurve: 'P-256' };
const enc = new TextEncoder(), dec = new TextDecoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

/** The default key store: one record per name in IndexedDB "g17-tabseal", object store "keys". */
export function indexedDbKeys({ idb = globalThis.indexedDB } = {}) {
  const db = () => new Promise((ok, no) => {
    const r = idb.open('g17-tabseal', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('keys');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const run = async (mode, fn) => {
    const d = await db();
    try {
      return await new Promise((ok, no) => {
        const t = d.transaction('keys', mode); const r = fn(t.objectStore('keys'));
        t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
      });
    } finally { d.close(); }
  };
  return {
    get: (name) => run('readonly', (s) => s.get(name)),
    put: (name, pair) => run('readwrite', (s) => s.put(pair, name)),
  };
}

/**
 * createTabSeal({ name, keys }) -> { seal(value) -> string, open(string) -> value }
 * name  the key pair's record name and the associated data (e.g. 'g17.tab.v1.<clientId>')
 * keys  { get(name), put(name, pair) } (default: indexedDbKeys())
 */
export function createTabSeal({ name, keys = indexedDbKeys() } = {}) {
  let pair = null;
  async function myPair() {
    if (pair) return pair;
    const kept = await keys.get(name);
    if (kept?.privateKey?.type === 'private' && kept.privateKey.extractable === false && kept.publicKey?.type === 'public') return (pair = kept);
    const made = await crypto.subtle.generateKey(ALG, false, ['deriveBits']); // private key non-extractable
    await keys.put(name, made);
    return (pair = made);
  }
  async function aesKey(privateKey, publicKey, salt) {
    const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
    const hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(name) }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  return {
    async seal(value) {
      const { publicKey } = await myPair();
      const eph = await crypto.subtle.generateKey(ALG, true, ['deriveBits']);
      const epk = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await aesKey(eph.privateKey, publicKey, epk);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, enc.encode(JSON.stringify(value)));
      return `s1.${b64u(epk)}.${b64u(iv)}.${b64u(ct)}`;
    },
    async open(text) {
      const m = /^s1\.([A-Za-z0-9_-]{87})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,16384})$/.exec(String(text));
      if (!m) throw new Error('not a sealed value');
      const epk = unb64u(m[1]);
      const { privateKey } = await myPair();
      const pub = await crypto.subtle.importKey('raw', epk, ALG, false, []);
      const key = await aesKey(privateKey, pub, epk);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(m[2]), additionalData: enc.encode(name) }, key, unb64u(m[3]));
      return JSON.parse(dec.decode(pt));
    },
  };
}
