// token.mjs: Google sign-in with the Google Identity Services (GIS) token model.
// The access token lives in this module's memory only: never in storage, a cookie, a URL or a log.
// Scopes come from an allow-list (by default the five of the health check); anything beyond identity is asked for only
// by an explicit grant() call, which a page makes from a user action (incremental authorisation).
// Configurable since v0.2.0 (G24): createSession({ clientId, scopes, hosts, domain }) for other Google tools.
import { GoogleApiError } from './errors.mjs';
import { createTabSeal } from './tabseal.mjs';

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
const POPUP = { popup_failed_to_open: 'popup_blocked', popup_closed: 'popup_closed' };
export const GIS_URL = 'https://accounts.google.com/gsi/client';

/**
 * loadGis({ document, timeoutMs }) -> Promise of google.accounts (v0.8.0, AD8-2). Call it at page load, never in a
 * click: Safari opens Google's window only when signIn()/grant() run in the tap itself, with nothing awaited first.
 * One script tag per document; a failed load can be tried again. v0.11.0: a GIS script tag already on the page (the
 * page's own, or one whose google.accounts.id is there before oauth2) is waited on, never doubled; its handlers are
 * left alone and it is never removed.
 */
let gisLoading = null;
export function loadGis({ document = globalThis.document, timeoutMs = 15000 } = {}) {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve(globalThis.google.accounts);
  if (gisLoading) return gisLoading;
  if (!document) return Promise.reject(new GoogleApiError(0, 'Google Identity Services is not loaded', undefined, 'gis_missing'));
  gisLoading = new Promise((resolve, reject) => {
    const found = document.querySelector?.(`script[src="${GIS_URL}"]`) ?? null;
    const s = found ?? document.createElement('script');
    const settle = () => { clearTimeout(timer); gisLoading = null; if (found) { found.removeEventListener('load', loaded); found.removeEventListener('error', fail); } };
    function fail() { settle(); if (!found) s.remove(); reject(new GoogleApiError(0, 'Google Identity Services could not be loaded', undefined, 'gis_missing')); }
    function loaded() { if (globalThis.google?.accounts?.oauth2) { settle(); resolve(globalThis.google.accounts); } else fail(); }
    const timer = setTimeout(fail, timeoutMs);
    if (found) { found.addEventListener('load', loaded); found.addEventListener('error', fail); return; }
    s.src = GIS_URL; s.async = true;
    s.onload = loaded;
    s.onerror = fail;
    document.head.append(s);
  });
  return gisLoading;
}

const norm = (s) => ALIASES[s] || s;
const parseScopes = (s) => String(s || '').split(/\s+/).filter(Boolean).map(norm);

/**
 * createSession({ clientId, scopes, hosts, domain, env }) -> session
 * scopes  { name: scope URL } that grant() may ask for, besides openid, email and profile (default: appdata, file)
 * hosts   host names the token may be sent to (default: TOKEN_HOSTS)
 * domain  optional, e.g. 'example.org': only accounts of that Google Workspace domain are let in. The account is
 *         checked (userinfo, with the new token) before the token is held; a token from any other account is revoked.
 * account optional, 'verified' (v0.5.0, for External clients): any Google account with a verified email address,
 *         checked the same way, without a domain. With domain or account set, a later grant from another account than
 *         the one held is refused and its token revoked (the held session stays); sign out first to switch.
 * remember optional, { days: 1 to 7 } (v0.7.0; needs domain or account): remembers on this browser (local storage)
 *         the checked account's email and the permissions it granted, never the token, for that many days after the
 *         last sign-in or grant. The next signIn() sends that email as login_hint and asks for those permissions
 *         together, so Google's pop-up can close by itself with no chooser or consent. Every check still runs. Another
 *         account, a refusal, signOut() or forget() clears it. The pop-up itself still opens, from a click.
 * env.gis: google.accounts.oauth2 (default: the one the GIS script puts on the page)
 * env.fetch: fetch (default: globalThis.fetch); env.now: () => milliseconds (default: Date.now)
 * env.storage: a Storage for remember (default: the browser's local storage)
 */
export function createSession({ clientId = '', scopes, hosts = TOKEN_HOSTS, domain = null, account = null, remember = null, persist = null, env = {} } = {}) {
  const named = scopes ? { openid: 'openid', email: 'email', profile: 'profile', ...scopes } : { ...SCOPES };
  for (const [k, v] of Object.entries(named)) {
    if (!IDENTITY.includes(v) && !/^https:\/\/www\.googleapis\.com\/auth\/[a-z0-9._-]+$/.test(String(v))) throw new GoogleApiError(0, `not a Google scope: ${k}`);
  }
  for (const h of hosts) if (!HOST.test(String(h))) throw new GoogleApiError(0, `not a host name: ${h}`);
  if (domain !== null && !HOST.test(String(domain))) throw new GoogleApiError(0, `not a domain name: ${domain}`);
  if (account !== null && account !== 'verified') throw new GoogleApiError(0, 'account must be "verified" or left out');
  const CHECK = Boolean(domain) || account === 'verified';
  if (remember !== null) {
    if (!remember || !Number.isInteger(remember.days) || remember.days < 1 || remember.days > 7) throw new GoogleApiError(0, 'remember.days must be a whole number from 1 to 7');
    if (!CHECK) throw new GoogleApiError(0, 'remember needs domain or account: \'verified\', so the remembered account is checked');
  }
  if (persist !== null) {
    if (persist !== 'tab' && persist !== 'device') throw new GoogleApiError(0, 'persist must be "tab" or "device", or left out');
    if (!CHECK) throw new GoogleApiError(0, 'persist needs domain or account: \'verified\', so the kept token\'s account is checked again');
  }
  const ALLOWED = new Set(Object.values(named));
  const NOT_THIS_DOMAIN = domain ? `This tool works only with ${domain} accounts. Your account was not let in; nothing was shared.` : '';
  const gisOf = () => env.gis ?? globalThis.google?.accounts?.oauth2;
  const doFetch = env.fetch ?? ((...a) => globalThis.fetch(...a));
  const now = env.now ?? (() => Date.now());
  let token = null; // { value, expires, scopes:Set, email }
  let wanted = new Set();

  // remember (v0.7.0): { email, scopes, expires } on this browser; never the token. Every storage call is guarded.
  const KEEP_MS = remember ? remember.days * 24 * 60 * 60 * 1000 : 0;
  const KEY = `g17.remember.v1.${clientId}`;
  const store = () => (remember ? env.storage ?? globalThis.localStorage : null);
  function forget() { try { store()?.removeItem(KEY); } catch { /* storage unavailable: nothing kept */ } }
  function recall() {
    if (!remember) return null;
    let raw;
    try { raw = store()?.getItem(KEY); } catch { return null; }
    if (raw == null) return null;
    try {
      const v = JSON.parse(raw);
      const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().join() : '';
      const t = now();
      if (keys === 'email,expires,scopes' && typeof v.email === 'string' && v.email.length <= 320 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)
        && Array.isArray(v.scopes) && v.scopes.length <= 20 && v.scopes.every((x) => typeof x === 'string' && ALLOWED.has(x))
        && Number.isFinite(v.expires) && v.expires > t && v.expires <= t + KEEP_MS) {
        return { email: v.email, scopes: [...new Set(v.scopes)], expires: v.expires };
      }
    } catch { /* not JSON: removed below */ }
    forget();
    return null;
  }
  function keep(email, granted) {
    if (!remember) return;
    const scopes = [...new Set(granted)], expires = now() + KEEP_MS;
    try { store()?.setItem(KEY, JSON.stringify({ email, scopes, expires })); } catch { /* storage unavailable: not remembered */ }
  }

  // persist: 'tab' (v0.9.0): the token, its scopes, expiry and checked email, sealed (tabseal.mjs) to a key pair made
  // in this browser and kept in its IndexedDB (private key non-extractable), in this tab's sessionStorage; gone when the
  // tab closes. persist: 'device' (v0.10.0, Dinis 14 Dec 2026 ~01:43Z: "Keep it in local storage, I think"): the same
  // sealed entry under its own name (so neither can be moved to the other), in this browser's localStorage, so it
  // outlives the tab, but never the token's own hour. Read back only by resume(), which checks it and the account again.
  const TAB_KEY = persist === 'device' ? `g17.device.v1.${clientId}` : `g17.tab.v1.${clientId}`;
  const tabStore = () => (persist === 'device' ? env.deviceStorage ?? globalThis.localStorage
    : persist ? env.tabStorage ?? globalThis.sessionStorage : null);
  let tabSeal = null;
  const sealer = () => (tabSeal ??= createTabSeal({ name: TAB_KEY, ...(env.tabKeys ? { keys: env.tabKeys } : {}) }));
  // HC72-1 (v0.11.0): the exact text this session last read (resume) or wrote (a sign-in or grant). Another session, a
  // page that gave up on a resume and signed in again, or another tab (device storage is shared) can write a newer entry
  // under the same name; a drop removes the stored entry only while it is still this text, so a late failure of an old
  // resume, or a signOut() of an abandoned session, never removes the newer one.
  // The key pair that seals the entry (tabseal.mjs, IndexedDB) is never removed by a drop, here or before: there is one
  // per name, the newer entry is sealed with the same pair, and removing it would make that entry unreadable. It holds
  // nothing about the person (no token, no email); clearing the site's data removes it.
  let tabRaw = null;
  function dropAny() { tabRaw = null; try { tabStore()?.removeItem(TAB_KEY); } catch { /* storage unavailable: nothing kept */ } }
  function dropTab(expected = tabRaw) {
    if (expected == null) return;
    if (tabRaw === expected) tabRaw = null;
    try { const st = tabStore(); if (st && st.getItem(TAB_KEY) === expected) st.removeItem(TAB_KEY); } catch { /* storage unavailable: nothing kept */ }
  }
  async function saveTab(t) {
    if (!persist) return;
    try {
      const sealed = await sealer().seal({ token: t.value, scopes: [...t.scopes], expires: t.expires, email: t.email });
      if (token === t) { tabStore()?.setItem(TAB_KEY, sealed); tabRaw = sealed; } // still the held token (no sign-out meanwhile)
    } catch { /* not kept: a reload will ask for a tap */ }
  }
  // -> { kept, raw } or null. A bad entry is removed, unless stale() (the resume was aborted or the session ended).
  async function readTab(stale) {
    let raw;
    try { raw = tabStore()?.getItem(TAB_KEY); } catch { return null; }
    if (raw == null) return null;
    tabRaw = raw;
    try {
      const v = await sealer().open(raw);
      const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().join() : '';
      if (keys === 'email,expires,scopes,token' && typeof v.token === 'string' && /^[A-Za-z0-9._~+\/=-]{10,4096}$/.test(v.token)
        && typeof v.email === 'string' && v.email.length <= 320 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)
        && Array.isArray(v.scopes) && v.scopes.length <= 20 && v.scopes.every((x) => typeof x === 'string' && ALLOWED.has(x))
        && Number.isFinite(v.expires) && v.expires > now() + 60000 && v.expires <= now() + 3600 * 1000) {
        return { kept: { value: v.token, expires: v.expires, scopes: new Set(v.scopes), email: v.email }, raw };
      }
    } catch { /* not JSON: removed below */ }
    if (!stale()) dropTab(raw);
    return null;
  }
  // Counts signOut() calls, so a resume that was under way when the session ended neither signs it back in nor drops.
  let ends = 0;
  let touched = false; // this session began a resume: its signOut() without a token keeps to its own entry
  async function resumeOnce(signal) {
    if (!persist || token) return token ? { scopes: [...token.scopes], email: token.email } : null;
    if (signal?.aborted) return null;
    const at = ends;
    touched = true;
    const stale = () => Boolean(signal?.aborted) || ends !== at;
    const read = await readTab(stale);
    if (!read || stale()) return null;
    const { kept, raw } = read;
    let email;
    try { email = await checkAccount(kept); } catch { if (!stale()) dropTab(raw); return null; }
    if (stale()) return null;
    if (token) return { scopes: [...token.scopes], email: token.email }; // a sign-in finished meanwhile: it wins
    if (email !== kept.email) { dropTab(raw); return null; }
    token = kept; wanted = new Set(kept.scopes);
    return { scopes: [...kept.scopes], email };
  }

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
    if (domain) {
      if (!email.endsWith(`@${domain}`) || me.email_verified !== true || (me.hd !== undefined && me.hd !== domain)) throw new GoogleApiError(403, NOT_THIS_DOMAIN);
    } else if (me.email_verified !== true || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new GoogleApiError(403, 'Your Google account could not be verified (it needs a verified email address). Your account was not let in; nothing was shared.');
    }
    return email;
  }

  function request(asking, hint = null) {
    if (!clientId) return Promise.reject(new GoogleApiError(0, 'no client ID configured: set it from clients.json (cl-1.gcp)'));
    const gis = gisOf();
    if (!gis) return Promise.reject(new GoogleApiError(0, 'Google Identity Services is not loaded', undefined, 'gis_missing'));
    for (const s of asking) if (!ALLOWED.has(s)) return Promise.reject(new GoogleApiError(0, `scope not allowed: ${s}`));
    const asked = [...new Set(asking)];
    return new Promise((resolve, reject) => {
      const client = gis.initTokenClient({
        client_id: clientId,
        scope: asked.join(' '),
        include_granted_scopes: false,
        ...(domain ? { hd: domain } : {}),
        ...(hint ? { login_hint: hint } : {}),
        callback: async (r) => {
          if (!r || r.error) {
            forget(); if (!token) dropTab();
            const code = `${r?.error || ''} ${r?.error_description || ''}`;
            return reject(new GoogleApiError(401, domain && OUTSIDE.test(code) ? NOT_THIS_DOMAIN : r?.error === 'access_denied' ? 'Sign-in was cancelled, or Google refused it.' : `sign-in refused: ${r?.error || 'no response'}`,
              undefined, domain && OUTSIDE.test(code) ? 'not_this_domain' : r?.error === 'access_denied' ? 'cancelled' : 'refused'));
          }
          const granted = parseScopes(r.scope);
          const extra = granted.filter((s) => !asked.includes(s));
          const missing = asked.filter((s) => !granted.includes(s));
          if (extra.length || missing.length) {
            // Revoking removes the app's grant for that account, so a session held for the same account ends with it.
            await revoke(r.access_token);
            token = null; wanted = new Set(); forget(); dropTab();
            return reject(new GoogleApiError(403, extra.length ? `token has more access than was asked: ${extra.join(' ')}` : `access not granted: ${missing.join(' ')}`));
          }
          const held = { value: r.access_token, expires: now() + (Number(r.expires_in) || 0) * 1000, scopes: new Set(granted), email: '' };
          if (CHECK) {
            try { held.email = await checkAccount(held); } catch (e) { await revoke(held.value); forget(); return reject(e instanceof GoogleApiError ? e : new GoogleApiError(0, 'could not check which account signed in')); }
          }
          // A later grant must come from the account already held (v0.5.0); sign out first to switch.
          if (CHECK && token && token.expires > now() && token.email && held.email !== token.email) {
            await revoke(held.value);
            return reject(new GoogleApiError(403, `This page is signed in as ${token.email}. Sign out first to use another account.`));
          }
          // A remembered sign-in must come back as the remembered account; another person is never signed in with
          // permissions granted by someone else on this browser. The memory is cleared; signing in again asks identity only.
          if (hint && held.email !== hint) {
            await revoke(held.value); forget();
            return reject(new GoogleApiError(403, 'Another Google account than the remembered one signed in. Nothing was shared; the remembered account was forgotten. Sign in again.'));
          }
          token = held;
          await saveTab(held);
          wanted = new Set(asked);
          keep(held.email, asked);
          resolve({ scopes: granted, ...(CHECK ? { email: held.email } : {}) });
        },
        // AD8-1: Safari blocks Google's window unless requestAccessToken runs in the tap itself (popup_failed_to_open).
        error_callback: (e) => reject(new GoogleApiError(401, `sign-in did not finish: ${e?.type || 'unknown'}`, undefined, POPUP[e?.type] ?? 'unknown')),
      });
      client.requestAccessToken();
    });
  }

  return {
    /** Sign in with openid, email and profile only. Call from a user action. */
    signIn() {
      const r = recall();
      return r ? request([...SIGN_IN_SCOPES, ...r.scopes], r.email) : request(SIGN_IN_SCOPES);
    },
    /** Add access by name (e.g. 'appdata', 'file'). Call from a user action. Asks for the union with what is held. */
    grant(names) {
      const add = names.map((n) => named[n] ?? n);
      return request([...SIGN_IN_SCOPES, ...wanted, ...add], remember && token?.email ? token.email : null);
    },
    /** v0.7.0: what remember keeps on this browser ({ email, scopes, expires }), or null. */
    remembered: () => recall(),
    /** v0.7.0: forget the remembered account on this browser; the page's current session stays. */
    forget,
    isSignedIn: () => !!token && token.expires > now(),
    has: (name) => !!token && token.expires > now() && token.scopes.has(named[name] ?? name),
    scopes: () => (token ? [...token.scopes] : []),
    /** The checked account's email, when a domain is set. */
    email: () => token?.email || '',
    /** fetch with the token, only over https to the configured hosts. */
    fetch: async (url, init = {}) => {
      const held = token;
      const res = await sendWith(held, url, init);
      // v0.9.0: Google no longer accepts this token (revoked elsewhere, or expired early): drop it here and in the tab.
      if (res.status === 401 && token === held) { token = null; dropTab(); }
      return res;
    },
    /**
     * v0.9.0, with persist: 'tab' (v0.10.0 also 'device'): take back the token this tab (or this browser) kept, after a
     * reload or a restart, if it is unexpired (over a minute
     * left), names only permissions on this session's list, and its account checks again (userinfo) as the same
     * email. Resolves { scopes, email } or null (then show Sign in). Makes no pop-up, so it can run at page load.
     * v0.11.0: resume({ signal }) with an AbortSignal: once aborted it resolves null at once, takes nothing back and
     * removes nothing (a page that stops waiting after a time limit). A failure removes the entry only if it is still
     * the one this resume read (HC72-1).
     */
    resume({ signal } = {}) {
      const run = resumeOnce(signal);
      if (!signal || signal.aborted) return run;
      return Promise.race([run, new Promise((ok) => signal.addEventListener('abort', () => ok(null), { once: true }))]);
    },
    /** Revoke the token at Google and forget it. Removes the kept entry only if it is this session's own (v0.11.0). */
    // v0.11.0: a session that holds a token is a person signing out here, so whatever this browser keeps under this
    // name goes, even an entry another tab wrote later (End session on a shared computer must leave nothing kept). A
    // session without a token that began a resume (it failed or was abandoned) removes only the entry it read itself
    // (review HC72-1). One that never resumed or signed in (End session run before resume() at load) removes it all.
    async signOut() { const t = token?.value; const held = Boolean(token); token = null; wanted = new Set(); ends++; forget(); if (held || !touched) dropAny(); else dropTab(); await revoke(t); },
  };
}
