// The SovereignWeb family bar at the top of every page (Dinis, 14 Dec 2026: "reserve almost that top banner" for
// SovereignWeb, Powered by Risk Mandate and sign-in, "a single sign-on experience"; the version on one side, the
// GitHub star on the other; "use this template in your business").
// The bar is static HTML on each page. This module only:
//   1. folds the build's version strip (nav.sws-top, written by .github/ci/build.mjs) into the bar: its version number
//      goes into the bar's version link and its GitHub address into the bar's GitHub link, then the strip is removed;
//   2. shows the signed-in state. When this browser holds the Google visit's sealed sign-in, "Sign in with Google" becomes
//      "Your Digital Me" and the Health check logo goes to Digital Me rather than the home page.
//      On the home page the hero's main button (a.home-account, Sign in with Google) and its next-step line follow suit.
// Presence only: the sealed entry is never read, decrypted or sent; only the storage's key names are looked at. No
// storage is written and nothing goes over the network.

// The sign-in each G17 release can keep, as [storage, key prefix]. Each key ends with the site's Google client id.
// G17 v0.9.0 persist 'tab': sessionStorage `g17.tab.v1.<clientId>` (API v0.1 and v0.2).
// G17 v0.10.0 persist 'device' (API v0.3, which the site uses): localStorage `g17.device.v1.<clientId>` (G17's
// token.mjs, its TAB_KEY with persist 'device').
export const SIGN_IN_KEYS = Object.freeze([
  ['session', 'g17.tab.v1.'],
  ['local', 'g17.device.v1.'],
]);

// True when one of the stores holds a key starting with one of the prefixes. `stores` maps a name ('session',
// 'local') to a Storage-like object (length and key(i)); a missing or unreadable store counts as empty.
export function signedInHere(stores, keys = SIGN_IN_KEYS) {
  for (const [where, prefix] of keys) {
    try {
      const store = stores?.[where];
      const n = store?.length ?? 0;
      for (let i = 0; i < n; i++) if (String(store.key(i) ?? '').startsWith(prefix)) return true;
    } catch { /* storage blocked: treated as signed out */ }
  }
  return false;
}

// The browser's stores, each looked up lazily: reading window.sessionStorage can throw when storage is blocked.
function browserStores(win) {
  const get = name => { try { return win[name]; } catch { return null; } };
  return { get session() { return get('sessionStorage'); }, get local() { return get('localStorage'); } };
}

// "v0.1.116: what changed" or "v0.1.116 · 1a2b3c4 · 2026-12-14": the version at the start, or ''.
export const versionOf = text => (String(text || '').trim().match(/^v\d+(?:\.\d+)*(?:[-+][\w.-]+)?/) || [''])[0];

export function mountFamilyBar(doc, stores = browserStores(doc.defaultView || globalThis)) {
  const bar = doc.querySelector('nav.family-bar');
  if (!bar) return () => {};
  const login = bar.querySelector('a.google-login');
  const template = bar.querySelector('a.family-template');
  const version = bar.querySelector('a.family-version');
  const source = bar.querySelector('a.family-source');
  // The site's root, from the bar's own relative link to customise/ (so it works at any depth and on any host).
  const root = template ? new URL('../', template.href) : new URL('./', doc.baseURI);
  const home = root.href, digitalMe = new URL('digital-me/', root).href, google = new URL('google/', root).href;

  // 1. The build's strip, folded in.
  const strip = doc.querySelector('nav.sws-top');
  const built = versionOf(strip?.querySelector('a[href$="/changes/"]')?.textContent) ||
    versionOf(doc.querySelector('.sws-version')?.textContent);
  if (version && built) version.textContent = built;
  const repo = [...(strip?.querySelectorAll('a') || [])].find(a => /^https:\/\/github\.com\//.test(a.href));
  if (source && repo) source.href = repo.href;
  strip?.remove();

  // 2. The signed-in state.
  const logos = [...doc.querySelectorAll('header a.brand, header a.name')].filter(a => a.href === home);
  const here = () => doc.location?.href?.replace(/[?#].*$/, '').replace(/index\.html$/, '');
  function draw() {
    const signedIn = signedInHere(stores);
    if (login) {
      login.textContent = signedIn ? 'Your Digital Me' : 'Sign in with Google';
      login.href = signedIn ? digitalMe : google;
      login.classList.toggle('signed-in', signedIn);
      if (signedIn && here() === digitalMe) login.setAttribute('aria-current', 'page'); else login.removeAttribute('aria-current');
    }
    // The home page's hero action (a.home-account and #home-stage, PR #22) follows the same state, so ?home and a page
    // restored from the back/forward cache never offer "Use Google" beside "Your Digital Me". The sign-in is G17's
    // persist 'device' entry, kept by this browser (not only this tab).
    // B15 (Dinis, 14 Dec 2026: the main button "should be the login"): signed out, the hero's main button is Sign in
    // with Google, to the same google/ page as the bar's Sign in, and #home-next says what happens next: the
    // google/ page first (how Drive is used), then Google's account chooser (T-18 point 1).
    const action = doc.querySelector('a.home-account'), stage = doc.getElementById('home-stage'), next = doc.getElementById('home-next');
    if (action) {
      action.href = signedIn ? digitalMe : google;
      action.textContent = signedIn ? 'Open your Digital Me' : 'Sign in with Google';
    }
    if (stage) stage.textContent = signedIn ? 'This browser is signed in. Examples stay separate.' :
      'Examples stay in this tab, with sample data.';
    if (next) next.textContent = signedIn ? 'Your Digital Me opens with your checks, kept in your own Drive.' :
      'Next, see how this template uses your Drive, then choose your Google account.';
    for (const a of logos) a.href = signedIn ? digitalMe : home;
    return signedIn;
  }
  // Dinis, 14 Dec: "if I come here and I'm logged in, I should go to this page" (Digital Me). Signed in, the home page
  // opens Digital Me in its place; ?home keeps the home page (a way back for anyone who wants it).
  if (draw() && here() === home && !/[?&]home\b/.test(doc.location?.search || '')) { doc.location.replace(digitalMe); return () => {}; }
  // The visit's own chip (#session) changes on sign-in and End session; the sealed entry is written just after a
  // sign-in, so the bar looks again then, a moment later, and whenever the tab comes back into view.
  const win = doc.defaultView;
  const later = () => { draw(); win?.setTimeout?.(draw, 1500); };
  const chip = doc.getElementById('session');
  const watch = chip && win?.MutationObserver ? new win.MutationObserver(later) : null;
  watch?.observe(chip, { childList: true, subtree: true, characterData: true });
  win?.addEventListener?.('pageshow', draw);
  doc.addEventListener?.('visibilitychange', draw);
  return () => {
    watch?.disconnect();
    win?.removeEventListener?.('pageshow', draw);
    doc.removeEventListener?.('visibilitychange', draw);
  };
}

if (typeof document !== 'undefined') mountFamilyBar(document);
