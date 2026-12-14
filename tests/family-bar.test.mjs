// The SovereignWeb family bar on every page (Dinis, 14 Dec 2026) and its signed-in check (presence of the visit's
// sealed sign-in in this tab: key names only, never an item).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signedInHere, SIGN_IN_KEYS, versionOf, mountFamilyBar } from '../site/js/family-bar.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const pages = walk(site).filter(f => f.endsWith('.html'));
const REPO = 'https://github.com/SovereignWebsite/Site__Template__Health-Check';

test('every page has the family bar, first after the skip link, with its links', () => {
  assert.ok(pages.length >= 40, pages.length + ' pages');
  for (const f of pages) {
    const p = relative(site, f), up = '../'.repeat(p.split('/').length - 1);
    const s = readFileSync(f, 'utf8');
    const bars = s.match(/<nav class="family-bar" aria-label="SovereignWeb">[\s\S]*?<\/nav>/g) ?? [];
    assert.equal(bars.length, 1, `${p}: one family bar`);
    const bar = bars[0];
    // The four links Dinis asked for, then the version and the GitHub star folded in from the build's strip.
    assert.match(bar, /<a class="family-mark" href="https:\/\/sovereignwebsite\.org\/">[\s\S]*?Sovereign<span>Web<\/span>/, `${p}: SovereignWeb`);
    assert.ok(bar.includes('<a class="backer" href="https://riskmandate.ai/">Powered by Risk Mandate</a>'), `${p}: Risk Mandate`);
    assert.ok(bar.includes(`<a class="family-template" href="${up}customise/">Use this template</a>`), `${p}: Use this template`);
    assert.ok(bar.includes(`<a class="google-login" href="${up}google/">Sign in with Google</a>`), `${p}: Sign in with Google`);
    assert.ok(bar.includes(`<a class="family-version" href="${up}changes/" title="What changed in each version">Version</a>`), `${p}: version`);
    assert.ok(bar.includes(`<a class="family-source" href="${REPO}" title="This site's source on GitHub">★ GitHub</a>`), `${p}: GitHub`);
    // Straight after the skip link (or <body>), so the skip link stays first and the bar is the top of the page.
    assert.match(s, /<body\b[^>]*>\n(?:<a\b[^>]*class="skip"[^>]*>[^<]*<\/a>\n)?<nav class="family-bar"/, `${p}: bar at the top`);
    assert.ok(s.includes(`<link rel="stylesheet" href="${up}assets/family-bar.css">`), `${p}: family-bar.css`);
    const script = `<script type="module" src="${up}js/family-bar.mjs"></script>`;
    assert.ok(s.includes(script), `${p}: family-bar.mjs`);
  }
});

test('the bar CSS lives in one shared stylesheet, which hides the build\'s separate version strip', () => {
  const css = readFileSync(join(site, 'assets/family-bar.css'), 'utf8');
  assert.match(css, /nav\.sws-top, \.family-bar ~ \.family-credit \{ display:none \}/);
  assert.doesNotMatch(readFileSync(join(site, 'assets/landing.css'), 'utf8'), /\.family-bar/);
});

test('the module looks at key names only: it never reads, writes or removes a stored item, and sends nothing', () => {
  const js = readFileSync(join(site, 'js/family-bar.mjs'), 'utf8');
  assert.doesNotMatch(js, /\.(?:getItem|setItem|removeItem|clear)\s*\(|\bindexedDB\b|\bfetch\s*\(|sendBeacon|XMLHttpRequest|WebSocket|^import /m);
  assert.deepEqual(SIGN_IN_KEYS.map(k => [...k]), [['session', 'g17.tab.v1.'], ['local', 'g17.device.v1.']]);
  // The prefixes are the ones G17 v0.10.0 seals the sign-in under: in this browser (persist 'device', the one the site
  // uses) or in a tab (persist 'tab').
  assert.match(readFileSync(join(site, 'api/latest/g17/v0.11.0/token.mjs'), 'utf8'), /const TAB_KEY = persist === 'device' \? `g17\.device\.v1\.\$\{clientId\}` : `g17\.tab\.v1\.\$\{clientId\}`;/);
});

// A Storage-like object that fails the test if anything but its key names is touched.
function storage(keys, { throws = false } = {}) {
  const deny = () => { throw new Error('item read'); };
  return {
    get length() { if (throws) throw new Error('SecurityError'); return keys.length; },
    key: i => keys[i] ?? null,
    getItem: deny, setItem: deny, removeItem: deny, clear: deny,
  };
}

test('signedInHere: true only when the tab holds the sealed sign-in key', () => {
  const id = '374618197906-abc.apps.googleusercontent.com';
  assert.equal(signedInHere({ session: storage(['hc.view.home', 'g17.tab.v1.' + id]) }), true);
  assert.equal(signedInHere({ session: storage(['hc.view.home', 'health.balance.v1']) }), false);
  assert.equal(signedInHere({ session: storage([]) }), false);
  // The remembered-email flag in localStorage (G17 remember) is not a sign-in this tab holds.
  assert.equal(signedInHere({ session: storage([]), local: storage(['g17.remember.v1.' + id]) }), false);
  assert.equal(signedInHere({ session: storage(['x.g17.tab.v1.' + id]) }), false, 'a prefix, not a substring');
  // Missing or blocked storage counts as signed out, never as an error.
  assert.equal(signedInHere({}), false);
  assert.equal(signedInHere(null), false);
  assert.equal(signedInHere({ session: storage(['g17.tab.v1.' + id], { throws: true }) }), false);
  // G17 v0.10.0's persist 'device', the sign-in the site keeps: in this browser's local storage.
  assert.equal(signedInHere({ session: storage([]), local: storage(['hc.view.home', 'g17.device.v1.' + id]) }), true);
  assert.equal(signedInHere({ local: storage(['g17.device.v1.' + id]) }), true, 'no session storage needed');
  assert.equal(signedInHere({ local: storage(['x.g17.device.v1.' + id]) }), false, 'a prefix, not a substring');
  assert.equal(signedInHere({ local: storage(['g17.device.v1.' + id], { throws: true }) }), false);
  // Each prefix only in its own store.
  assert.equal(signedInHere({ session: storage(['g17.device.v1.' + id]), local: storage(['g17.tab.v1.' + id]) }), false);
});

test('versionOf: the version from the build\'s strip or its footer chip', () => {
  assert.equal(versionOf('v0.1.116: what changed'), 'v0.1.116');
  assert.equal(versionOf(' v0.1.116 · 1a2b3c4 · 2026-12-14'), 'v0.1.116');
  assert.equal(versionOf('v0.0.0'), 'v0.0.0');
  assert.equal(versionOf(''), '');
  assert.equal(versionOf(undefined), '');
  assert.equal(versionOf('what changed'), '');
});

test('signed in, the home page opens Digital Me in its place; ?home keeps it; signed out, nothing moves (Dinis, 14 Dec)', () => {
  const run = (href, signedIn) => {
    const replaced = [];
    const link = (h) => ({ href: h, textContent: '', classList: { toggle() {} }, setAttribute() {}, removeAttribute() {} });
    const login = link('https://site.test/google/');
    const template = link('https://site.test/customise/');
    const bar = { querySelector: (s) => ({ 'a.google-login': login, 'a.family-template': template })[s] || null };
    const url = new URL(href);
    const doc = {
      baseURI: href,
      location: { href, search: url.search, replace: (u) => replaced.push(u) },
      querySelector: (s) => (s === 'nav.family-bar' ? bar : null),
      querySelectorAll: () => [],
      getElementById: () => null,
      defaultView: null,
    };
    const store = { length: signedIn ? 1 : 0, key: () => 'g17.tab.v1.client' };
    mountFamilyBar(doc, { session: store, local: null });
    return replaced;
  };
  assert.deepEqual(run('https://site.test/', true), ['https://site.test/digital-me/']);
  assert.deepEqual(run('https://site.test/?home', true), []);
  assert.deepEqual(run('https://site.test/', false), []);
  assert.deepEqual(run('https://site.test/how-it-works/', true), []);
});

test('the retained home hero reflects the browser sign-in on pageshow, without touching credentials',()=>{
  const hero={},stage={},events={};
  const doc={baseURI:'https://site.test/?home',location:{href:'https://site.test/?home',search:'?home'},
    querySelector:s=>s==='nav.family-bar'?{querySelector:()=>null}:s==='a.home-account'?hero:null,
    defaultView:{addEventListener:(key,fn)=>{events[key]=fn;}},querySelectorAll:()=>[],getElementById:id=>id==='home-stage'?stage:null};
  const stores={session:storage([])};
  mountFamilyBar(doc,stores);
  assert.equal(hero.href,'https://site.test/google/');
  stores.local=storage(['g17.device.v1.example']);events.pageshow();
  assert.equal(hero.href,'https://site.test/digital-me/');assert.match(stage.textContent,/This browser is signed in/);
  stores.local=storage([]);events.pageshow();assert.equal(hero.textContent,'Sign in with Google');
});

test('B15: the home page main button is Sign in with Google, to the same google/ page as the bar, with the next step said',()=>{
  const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
  const actions=/<div class="actions">([\s\S]*?)<\/div>/.exec(html)[1];
  const links=[...actions.matchAll(/<a([^>]*)>([^<]*)<\/a>/g)].map(m=>({attrs:m[1],text:m[2].trim()}));
  assert.equal(links[0].text,'Sign in with Google','the first, main action signs in');
  assert.match(links[0].attrs,/class="try-body home-account"/);
  assert.match(links[0].attrs,/href="google\/"/);
  assert.match(html,/<a class="google-login" href="google\/">Sign in with Google<\/a>/,'the family bar goes to the same page');
  assert.deepEqual(links.slice(1).map(l=>l.text),['Try Digital Me','Choose an example'],'sample data is a secondary link');
  assert.match(html,/id="home-next">Next, see how this template uses your Drive, then choose your Google account\.<\/p>/,'T-18: the button goes to the Google entry page first');
  assert.match(/<div class="invitation">([\s\S]*?)<\/div>\s*<section/.exec(html)[1],/class="fine">Use fictional answers\./,'the fictional-data warning stays beside the main action');
  // Signed in, the same button and line follow the bar.
  const hero={},stage={},next={};
  const doc={baseURI:'https://site.test/?home',location:{href:'https://site.test/?home',search:'?home'},
    querySelector:s=>s==='nav.family-bar'?{querySelector:()=>null}:s==='a.home-account'?hero:null,
    defaultView:{addEventListener(){}},querySelectorAll:()=>[],getElementById:id=>({'home-stage':stage,'home-next':next})[id]};
  mountFamilyBar(doc,{local:storage(['g17.device.v1.example'])});
  assert.equal(hero.textContent,'Open your Digital Me');assert.equal(hero.href,'https://site.test/digital-me/');
  assert.match(next.textContent,/^Your Digital Me opens/);
  mountFamilyBar(doc,{local:storage([])});
  assert.equal(hero.textContent,'Sign in with Google');assert.equal(hero.href,'https://site.test/google/');
  assert.equal(next.textContent,'Next, see how this template uses your Drive, then choose your Google account.');
});
