// identity.mjs (v0.6.0): who is signed in, without a pop-up, from Google's ID token (google.accounts.id).
// For a page load: auto_select signs a returning person back in with no click where Google and the browser allow it
// (one Google session that has approved this client; FedCM in Chrome). It never opens a pop-up window, but when Google
// cannot sign in silently it shows its own UI on the page before any click: the One Tap card or the browser's FedCM
// account chooser. A page that wants no UI at all at load must not call autoSignIn() then. It gives identity only
// (sub, email, name, picture) and no access token: Drive, Sheets or Gmail still need createSession() and a click.
// The ID token is checked here before anything is believed: RS256 signature against Google's published keys, issuer,
// audience (and azp), expiry, issue time, and a fresh nonce per attempt. Only the checked claims are kept, in memory;
// the raw token is dropped. Nothing is written to storage, a cookie, a URL or a log.
import { GoogleApiError } from './errors.mjs';

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const ID_ISSUERS = Object.freeze(['accounts.google.com', 'https://accounts.google.com']);
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const PART = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN = 8192;
const SKEW_S = 60;
const NO_AUTO = 'no automatic sign-in: Google or the browser needs the person to choose. Show the Sign in button.';

const refuse = (why, status = 401) => new GoogleApiError(status, `ID token refused: ${why}`);
function fromB64u(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const jsonOf = (s) => { const v = JSON.parse(new TextDecoder().decode(fromB64u(s))); if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error(); return v; };
// The nonce claim of a credential, unverified, or null when it cannot be read (verify() then refuses it as malformed).
function nonceOf(token) {
  try { const c = jsonOf(String(token).split('.')[1]); return typeof c.nonce === 'string' ? c.nonce : null; } catch { return null; }
}
function nonce() {
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * createIdentity({ clientId, domain, timeoutMs, env }) -> identity
 * clientId   the site's OAuth client ID (the same one createSession uses)
 * domain     optional, e.g. 'example.org': only accounts of that Workspace domain (hd claim and email) are let in
 * timeoutMs  how long autoSignIn() waits for Google before giving up (default 10000)
 * env.id     google.accounts.id (default: the one the GIS script puts on the page)
 * env.fetch  fetch, used only for GOOGLE_CERTS_URL; env.now: () => milliseconds
 * identity.autoSignIn()  -> { sub, email, emailVerified, name, picture, hd } or rejects (show the Sign in button)
 * identity.current()     -> the same, or null
 * identity.signOut()     forgets the person and turns automatic sign-in off for this site until the next sign-in
 */
export function createIdentity({ clientId = '', domain = null, timeoutMs = 10000, env = {} } = {}) {
  if (domain !== null && !HOST.test(String(domain))) throw new GoogleApiError(0, `not a domain name: ${domain}`);
  const idOf = () => env.id ?? globalThis.google?.accounts?.id;
  const doFetch = env.fetch ?? ((...a) => globalThis.fetch(...a));
  const now = env.now ?? (() => Date.now());
  let person = null, busy = false, keys = null;

  async function loadKeys() {
    const res = await doFetch(GOOGLE_CERTS_URL, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!res.ok) throw new GoogleApiError(res.status, 'could not read Google\'s signing keys');
    const body = await res.json().catch(() => null);
    if (!Array.isArray(body?.keys)) throw refuse('Google\'s signing keys could not be read');
    return body.keys.filter((k) => k && k.kty === 'RSA' && (k.use ?? 'sig') === 'sig' && (k.alg ?? 'RS256') === 'RS256'
      && typeof k.kid === 'string' && typeof k.n === 'string' && typeof k.e === 'string');
  }
  async function keyFor(kid) {
    keys ??= await loadKeys();
    let jwk = keys.find((k) => k.kid === kid);
    if (!jwk) { keys = await loadKeys(); jwk = keys.find((k) => k.kid === kid); } // Google rotates its keys
    if (!jwk) throw refuse('no Google signing key matches it');
    return crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }

  async function verify(token, expected) {
    if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN) throw refuse('malformed');
    const parts = token.split('.');
    if (parts.length !== 3 || !parts.every((p) => PART.test(p))) throw refuse('malformed');
    let header, claims;
    try { header = jsonOf(parts[0]); claims = jsonOf(parts[1]); } catch { throw refuse('malformed'); }
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) throw refuse('not an RS256 token from Google');
    let sig;
    try { sig = fromB64u(parts[2]); } catch { throw refuse('malformed'); } // AD6-2: a bad-length signature is malformed
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await keyFor(header.kid), sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) throw refuse('bad signature');
    const t = now() / 1000;
    if (!ID_ISSUERS.includes(claims.iss)) throw refuse('wrong issuer');
    if (claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId)) throw refuse('wrong audience');
    if (!Number.isFinite(claims.exp) || claims.exp <= t - SKEW_S) throw refuse('expired');
    if (!Number.isFinite(claims.iat) || claims.iat > t + SKEW_S) throw refuse('issued in the future');
    if (typeof claims.nonce !== 'string' || claims.nonce !== expected) throw refuse('wrong nonce');
    if (typeof claims.sub !== 'string' || !/^[0-9]{1,255}$/.test(claims.sub)) throw refuse('no subject');
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    if (claims.email_verified !== true || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw refuse('the email address is not verified');
    if (domain && (claims.hd !== domain || !email.endsWith(`@${domain}`))) throw new GoogleApiError(403, `This tool works only with ${domain} accounts. Your account was not let in.`);
    return {
      sub: claims.sub, email, emailVerified: true,
      name: typeof claims.name === 'string' ? claims.name.slice(0, 200) : '',
      picture: typeof claims.picture === 'string' ? claims.picture.slice(0, 2048) : '',
      hd: typeof claims.hd === 'string' ? claims.hd : '',
    };
  }

  return {
    /** Sign a returning person in with no click, where Google allows it. No pop-up window, but Google's One Tap card or
     *  the FedCM chooser may show on the page when it cannot sign in silently. */
    async autoSignIn() {
      if (!clientId) throw new GoogleApiError(0, 'no client ID configured: set it from clients.json (cl-1.gcp)');
      const id = idOf();
      if (!id) throw new GoogleApiError(0, 'Google Identity Services is not loaded');
      if (busy) throw new GoogleApiError(0, 'an automatic sign-in is already running');
      busy = true; person = null;
      const expected = nonce();
      let settled = false, timer;
      try {
        const credential = await new Promise((resolve, reject) => {
          const give = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
          const fail = () => { try { id.cancel?.(); } catch { /* nothing to cancel */ } give(reject, new GoogleApiError(401, NO_AUTO)); };
          timer = setTimeout(fail, timeoutMs);
          id.initialize({
            client_id: clientId, nonce: expected, auto_select: true, itp_support: true,
            cancel_on_tap_outside: true, context: 'signin', ...(domain ? { hd: domain } : {}),
            // AD6-1 (v0.8.0): a credential carrying another attempt's nonce (one that arrived after its own attempt timed
            // out) is ignored here, so it cannot end this attempt; this attempt waits for its own. The nonce read here
            // is only a filter: verify() still checks the signature and the nonce before anything is believed.
            callback: (r) => { if (nonceOf(r?.credential) !== null && nonceOf(r.credential) !== expected) return; give(resolve, r?.credential); },
          });
          id.prompt((m) => {
            if (m?.isSkippedMoment?.() || (m?.isDismissedMoment?.() && m.getDismissedReason?.() !== 'credential_returned')) fail();
          });
        });
        person = await verify(credential, expected);
        return { ...person };
      } finally { clearTimeout(timer); busy = false; }
    },
    current: () => (person ? { ...person } : null),
    /** Forget the person; Google will not sign them in automatically again until they sign in by choice. */
    signOut() { person = null; try { idOf()?.disableAutoSelect?.(); } catch { /* GIS not loaded: nothing to turn off */ } },
  };
}
