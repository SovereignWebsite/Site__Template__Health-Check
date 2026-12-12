// token.mjs: Google sign-in with the Google Identity Services (GIS) token model.
// The access token lives in this module's memory only: never in storage, a cookie, a URL or a log.
// Scopes come from an allow-list (by default the five of the health check); anything beyond identity is asked for only
// by an explicit grant() call, which a page makes from a user action (incremental authorisation).
// Configurable since v0.2.0 (G24): createSession({ clientId, scopes, hosts, domain }) for other Google tools.
import { GoogleApiError } from './errors.mjs';

export const SCOPES = Object.freeze({
  openid: 'openid',
  email: 'email',
  profile: 'profile',
  appdata: 'https://www.googleapis.com/auth/drive.appdata',
  file: 'https://www.googleapis.com/auth/drive.file',
});
export const SIGN_IN_SCOPES = Object.freeze([SCOPES.openid, SCOPES.email, SCOPES.profile]);
// The hosts the token is sent to by default.
export const TOKEN_HOSTS = Object.freeze(['www.googleapis.com', 'sheets.googleapis.com']);
// Where the account is checked when a domain is set (its host is allowed for that one call only).
export const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
// Google may report the identity scopes in their long form; both mean the same grant.
const ALIASES = { 'https://www.googleapis.com/auth/userinfo.email': SCOPES.email, 'https://www.googleapis.com/auth/userinfo.profile': SCOPES.profile };
// Google's codes when an Internal client refuses an outside account. access_denied is not one: it also means "cancelled".
const OUTSIDE = /org_internal|admin_policy_enforced/i;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const IDENTITY = ['openid', 'email', 'profile'];

const norm = (s) => ALIASES[s] || s;
const parseScopes = (s) => String(s || '').split(/\s+/).filter(Boolean).map(norm);

/**
 * createSession({ clientId, scopes, hosts, domain, env }) -> session
 * scopes  { name: scope URL } that grant() may ask for, besides openid, email and profile (default: appdata, file)
 * hosts   host names the token may be sent to (default: TOKEN_HOSTS)
 * domain  optional, e.g. 'example.org': only accounts of that Google Workspace domain are let in. The account is
 *         checked (userinfo, with the new token) before the token is held; a token from any other account is revoked.
 * env.gis: google.accounts.oauth2 (default: the one the GIS script puts on the page)
 * env.fetch: fetch (default: globalThis.fetch); env.now: () => milliseconds (default: Date.now)
 */
export function createSession({ clientId = '', scopes, hosts = TOKEN_HOSTS, domain = null, env = {} } = {}) {
  const named = scopes ? { openid: 'openid', email: 'email', profile: 'profile', ...scopes } : { ...SCOPES };
  for (const [k, v] of Object.entries(named)) {
    if (!IDENTITY.includes(v) && !/^https:\/\/www\.googleapis\.com\/auth\/[a-z0-9._-]+$/.test(String(v))) throw new GoogleApiError(0, `not a Google scope: ${k}`);
  }
  for (const h of hosts) if (!HOST.test(String(h))) throw new GoogleApiError(0, `not a host name: ${h}`);
  if (domain !== null && !HOST.test(String(domain))) throw new GoogleApiError(0, `not a domain name: ${domain}`);
  const ALLOWED = new Set(Object.values(named));
  const NOT_THIS_DOMAIN = domain ? `This tool works only with ${domain} accounts. Your account was not let in; nothing was shared.` : '';
  const gisOf = () => env.gis ?? globalThis.google?.accounts?.oauth2;
  const doFetch = env.fetch ?? ((...a) => globalThis.fetch(...a));
  const now = env.now ?? (() => Date.now());
  let token = null; // { value, expires, scopes:Set, email }
  let wanted = new Set();

  const revoke = (value) => { const g = gisOf(); return value && g?.revoke ? new Promise((ok) => g.revoke(value, () => ok())) : Promise.resolve(); };
  async function sendWith(t, url, init = {}, extraHost = null) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '' || !(hosts.includes(u.hostname) || u.hostname === extraHost)) {
      throw new GoogleApiError(0, `refused: the token is never sent to ${u.origin}`);
    }
    if (!t || t.expires <= now()) throw new GoogleApiError(401, 'not signed in, or the session expired');
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${t.value}`);
    return doFetch(u.href, { ...init, headers, referrerPolicy: 'no-referrer', credentials: 'omit' });
  }

  // The account behind a new token, checked with that token before it is held.
  async function checkAccount(held) {
    const res = await sendWith(held, USERINFO_URL, {}, new URL(USERINFO_URL).hostname);
    if (!res.ok) throw new GoogleApiError(res.status, 'could not check which account signed in');
    const me = await res.json();
    const email = String(me.email || '').toLowerCase();
    if (!email.endsWith(`@${domain}`) || me.email_verified !== true || (me.hd !== undefined && me.hd !== domain)) throw new GoogleApiError(403, NOT_THIS_DOMAIN);
    return email;
  }

  function request(asking) {
    if (!clientId) return Promise.reject(new GoogleApiError(0, 'no client ID configured: set it from clients.json (cl-1.gcp)'));
    const gis = gisOf();
    if (!gis) return Promise.reject(new GoogleApiError(0, 'Google Identity Services is not loaded'));
    for (const s of asking) if (!ALLOWED.has(s)) return Promise.reject(new GoogleApiError(0, `scope not allowed: ${s}`));
    const asked = [...new Set(asking)];
    return new Promise((resolve, reject) => {
      const client = gis.initTokenClient({
        client_id: clientId,
        scope: asked.join(' '),
        include_granted_scopes: false,
        ...(domain ? { hd: domain } : {}),
        callback: async (r) => {
          if (!r || r.error) {
            const code = `${r?.error || ''} ${r?.error_description || ''}`;
            return reject(new GoogleApiError(401, domain && OUTSIDE.test(code) ? NOT_THIS_DOMAIN : r?.error === 'access_denied' ? 'Sign-in was cancelled, or Google refused it.' : `sign-in refused: ${r?.error || 'no response'}`));
          }
          const granted = parseScopes(r.scope);
          const extra = granted.filter((s) => !asked.includes(s));
          const missing = asked.filter((s) => !granted.includes(s));
          if (extra.length || missing.length) {
            // Revoking removes the app's grant for that account, so a session held for the same account ends with it.
            await revoke(r.access_token);
            token = null; wanted = new Set();
            return reject(new GoogleApiError(403, extra.length ? `token has more access than was asked: ${extra.join(' ')}` : `access not granted: ${missing.join(' ')}`));
          }
          const held = { value: r.access_token, expires: now() + (Number(r.expires_in) || 0) * 1000, scopes: new Set(granted), email: '' };
          if (domain) {
            try { held.email = await checkAccount(held); } catch (e) { await revoke(held.value); return reject(e instanceof GoogleApiError ? e : new GoogleApiError(0, 'could not check which account signed in')); }
          }
          token = held;
          wanted = new Set(asked);
          resolve({ scopes: granted, ...(domain ? { email: held.email } : {}) });
        },
        error_callback: (e) => reject(new GoogleApiError(401, `sign-in did not finish: ${e?.type || 'unknown'}`)),
      });
      client.requestAccessToken();
    });
  }

  return {
    /** Sign in with openid, email and profile only. Call from a user action. */
    signIn: () => request(SIGN_IN_SCOPES),
    /** Add access by name (e.g. 'appdata', 'file'). Call from a user action. Asks for the union with what is held. */
    grant(names) {
      const add = names.map((n) => named[n] ?? n);
      return request([...SIGN_IN_SCOPES, ...wanted, ...add]);
    },
    isSignedIn: () => !!token && token.expires > now(),
    has: (name) => !!token && token.expires > now() && token.scopes.has(named[name] ?? name),
    scopes: () => (token ? [...token.scopes] : []),
    /** The checked account's email, when a domain is set. */
    email: () => token?.email || '',
    /** fetch with the token, only over https to the configured hosts. */
    fetch: (url, init = {}) => sendWith(token, url, init),
    /** Revoke the token at Google and forget it. */
    async signOut() { const t = token?.value; token = null; wanted = new Set(); await revoke(t); },
  };
}
