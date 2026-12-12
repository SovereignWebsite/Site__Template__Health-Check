// token.mjs: Google sign-in with the Google Identity Services (GIS) token model.
// The access token lives in this module's memory only: never in storage, a cookie, a URL or a log.
// Scopes are a fixed allow-list of five; Drive scopes are asked for only by an explicit grant() call,
// which a page makes from a user action (incremental authorisation).
import { GoogleApiError } from './errors.mjs';

export const SCOPES = Object.freeze({
  openid: 'openid',
  email: 'email',
  profile: 'profile',
  appdata: 'https://www.googleapis.com/auth/drive.appdata',
  file: 'https://www.googleapis.com/auth/drive.file',
});
export const SIGN_IN_SCOPES = Object.freeze([SCOPES.openid, SCOPES.email, SCOPES.profile]);
const ALLOWED = new Set(Object.values(SCOPES));
// Google may report the identity scopes in their long form; both mean the same grant.
const ALIASES = { 'https://www.googleapis.com/auth/userinfo.email': SCOPES.email, 'https://www.googleapis.com/auth/userinfo.profile': SCOPES.profile };
// The only hosts the token is ever sent to.
export const TOKEN_HOSTS = Object.freeze(['www.googleapis.com', 'sheets.googleapis.com']);

const norm = (s) => ALIASES[s] || s;
const parseScopes = (s) => String(s || '').split(/\s+/).filter(Boolean).map(norm);

/**
 * createSession({ clientId, env }) -> session
 * env.gis: google.accounts.oauth2 (default: the one the GIS script puts on the page)
 * env.fetch: fetch (default: globalThis.fetch)
 * env.now: () => milliseconds (default: Date.now)
 */
export function createSession({ clientId = '', env = {} } = {}) {
  const gis = env.gis ?? globalThis.google?.accounts?.oauth2;
  const doFetch = env.fetch ?? ((...a) => globalThis.fetch(...a));
  const now = env.now ?? (() => Date.now());
  let token = null; // { value, expires, scopes:Set }
  let wanted = new Set();

  function request(scopes) {
    if (!clientId) return Promise.reject(new GoogleApiError(0, 'no client ID configured: set it from clients.json (cl-1.gcp)'));
    if (!gis) return Promise.reject(new GoogleApiError(0, 'Google Identity Services is not loaded'));
    for (const s of scopes) if (!ALLOWED.has(s)) return Promise.reject(new GoogleApiError(0, `scope not allowed: ${s}`));
    const asked = [...new Set(scopes)];
    return new Promise((resolve, reject) => {
      const client = gis.initTokenClient({
        client_id: clientId,
        scope: asked.join(' '),
        include_granted_scopes: false,
        callback: (r) => {
          if (!r || r.error) return reject(new GoogleApiError(401, `sign-in refused: ${r?.error || 'no response'}`));
          const granted = parseScopes(r.scope);
          const extra = granted.filter((s) => !asked.includes(s));
          if (extra.length) return reject(new GoogleApiError(403, `token has more access than was asked: ${extra.join(' ')}`));
          const missing = asked.filter((s) => !granted.includes(s));
          if (missing.length) return reject(new GoogleApiError(403, `access not granted: ${missing.join(' ')}`));
          token = { value: r.access_token, expires: now() + (Number(r.expires_in) || 0) * 1000, scopes: new Set(granted) };
          wanted = new Set(asked);
          resolve({ scopes: granted });
        },
        error_callback: (e) => reject(new GoogleApiError(401, `sign-in did not finish: ${e?.type || 'unknown'}`)),
      });
      client.requestAccessToken();
    });
  }

  return {
    /** Sign in with openid, email and profile only. Call from a user action. */
    signIn: () => request(SIGN_IN_SCOPES),
    /** Add Drive access (names: 'appdata', 'file'). Call from a user action. Asks for the union with what is held. */
    grant(names) {
      const add = names.map((n) => SCOPES[n] ?? n);
      return request([...SIGN_IN_SCOPES, ...wanted, ...add]);
    },
    isSignedIn: () => !!token && token.expires > now(),
    has: (name) => !!token && token.expires > now() && token.scopes.has(SCOPES[name] ?? name),
    scopes: () => (token ? [...token.scopes] : []),
    /** fetch with the token, only to TOKEN_HOSTS over https. */
    async fetch(url, init = {}) {
      const u = new URL(url);
      if (u.protocol !== 'https:' || !TOKEN_HOSTS.includes(u.hostname)) throw new GoogleApiError(0, `refused: the token is never sent to ${u.origin}`);
      if (!token || token.expires <= now()) throw new GoogleApiError(401, 'not signed in, or the session expired');
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token.value}`);
      return doFetch(u.href, { ...init, headers, referrerPolicy: 'no-referrer', credentials: 'omit' });
    },
    /** Revoke the token at Google and forget it. */
    async signOut() {
      const t = token?.value; token = null; wanted = new Set();
      if (t && gis?.revoke) await new Promise((ok) => gis.revoke(t, () => ok()));
    },
  };
}
