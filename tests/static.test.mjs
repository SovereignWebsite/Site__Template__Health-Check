import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const site = join(root, 'site');
const NOTICE = 'A template, not medical advice. Please enter test data only. Your data stays in your own Google account.';
const TEST_NOTICE = 'A template, not medical advice. Please enter test data only. Share only with a test account you control.';
const CHECK = 'check/index.html';
const GOOGLE = 'google/index.html';
const REHEARSAL = 'visit/index.html';
const FEEDBACK = 'designs/feedback/index.html';
const OBSERVATORY = 'designs/observatory/index.html';
const EXPERIMENTS = 'designs/experiments/index.html';
const LAB = 'designs/lab/index.html';
const DESIGNS = 'designs/index.html';
const CHANGES = 'changes/index.html';
// R9-04: the doctor view speaks to the doctor, not to the patient whose Google account holds the data.
const DOCTOR_NOTICE = 'A template, not medical advice. Test data only: the answers in this link should be fictional.';
const LAB_NOTICE = 'Fictional demo only. No medical advice. Nothing is sent to Google.';
const LAB_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
const TEST_NOTICE_PAGES = new Set(['index.html', 'customise/index.html', 'agent-access/index.html', 'how-it-works/index.html', 'privacy/index.html', 'terms/index.html', GOOGLE, REHEARSAL, CHANGES, 'admin/digital-me/index.html', 'admin/questions/index.html', 'admin/decisions/index.html', 'articles/index.html', 'articles/sovereign-health-check/index.html', 'articles/patient-journey/index.html', 'articles/doctor-and-data/index.html'].map(p => join(site, p)));
const GIS = 'https://accounts.google.com/gsi/client';
const GIS_STYLE = 'https://accounts.google.com/gsi/style';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://accounts.google.com; frame-src https://accounts.google.com; base-uri 'none'; form-action 'none'";
const CHECK_CSP = "default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://oauth2.googleapis.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; base-uri 'none'; form-action 'none'";
const GOOGLE_CSP = `default-src 'none'; script-src 'self' ${GIS}; style-src 'self' ${GIS_STYLE}; img-src 'self' data: https://lh3.googleusercontent.com; connect-src 'self' https://www.googleapis.com https://sheets.googleapis.com https://openidconnect.googleapis.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; base-uri 'none'; form-action 'none'; object-src 'none'`;
const REHEARSAL_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const ADMIN_AGENTS = 'admin/agents/index.html';
const DOCTOR = 'doctor/index.html';
// /admin/digital-me/: Google sign-in from a click, Drive app data only (www.googleapis.com), revoke at oauth2.
const ADMIN_MAPPING = 'admin/digital-me/index.html';
const ADMIN_MAPPING_CSP = "default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self'; img-src 'self' data:; connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; base-uri 'none'; form-action 'none'; object-src 'none'";
// /admin/agents/, the agent observatory: static HTML from public records; its one script (js/admin-agents.mjs) only
// hides and shows what is already on the page, so it needs no connection beyond the meter's own.
const ADMIN_AGENTS_CSP = REHEARSAL_CSP;
const ROUTE_POLICIES = new Map([['index.html', REHEARSAL_CSP], [CHECK, CHECK_CSP], [GOOGLE, GOOGLE_CSP], [REHEARSAL, REHEARSAL_CSP], [ADMIN_AGENTS, ADMIN_AGENTS_CSP]]);
ROUTE_POLICIES.set(LAB, LAB_CSP);
ROUTE_POLICIES.set(EXPERIMENTS, LAB_CSP);
ROUTE_POLICIES.set(OBSERVATORY, REHEARSAL_CSP);
ROUTE_POLICIES.set(ADMIN_MAPPING, ADMIN_MAPPING_CSP);
ROUTE_POLICIES.set(FEEDBACK, LAB_CSP);
ROUTE_POLICIES.set(DESIGNS, LAB_CSP);
ROUTE_POLICIES.set(CHANGES, REHEARSAL_CSP);
ROUTE_POLICIES.set(DOCTOR, REHEARSAL_CSP);
ROUTE_POLICIES.set('admin/questions/index.html', REHEARSAL_CSP);
ROUTE_POLICIES.set('admin/decisions/index.html', REHEARSAL_CSP);
// /admin/timeline/ (B20): reads the timeline kept in this browser; no Google calls, so the strict policy.
const ADMIN_TIMELINE = 'admin/timeline/index.html';
ROUTE_POLICIES.set(ADMIN_TIMELINE, REHEARSAL_CSP);
TEST_NOTICE_PAGES.add(join(site, ADMIN_TIMELINE));
const NEW_PAGES = ['index.html', CHECK, 'demo/index.html', 'how-it-works/index.html', 'privacy/index.html', 'terms/index.html', 'customise/index.html', 'agent-access/index.html'];
// The credit activity (Dinis, 14 Dec 2026), opened from the credit chip: no Google calls, so the strict policy.
const ACTIVITY = 'activity/index.html';
NEW_PAGES.push(ACTIVITY);
ROUTE_POLICIES.set(ACTIVITY, REHEARSAL_CSP);
const SEEDED_PAGES = ['start/index.html', 'agents/index.html', 'admin/index.html', 'policy/index.html'];
// The slide decks (site/presentations/): plain pages with the meter and no Google calls.
const PRESENTATIONS = ['presentations/index.html', 'presentations/sovereign-health-check/index.html', 'presentations/patient-journey/index.html', 'presentations/doctor-and-data/index.html'];
for (const p of PRESENTATIONS) ROUTE_POLICIES.set(p, REHEARSAL_CSP);
// The articles (site/articles/): the decks written out as prose, document pages with no Google calls.
const ARTICLES = ['articles/index.html', 'articles/sovereign-health-check/index.html', 'articles/patient-journey/index.html', 'articles/doctor-and-data/index.html'];
for (const p of ARTICLES) ROUTE_POLICIES.set(p, REHEARSAL_CSP);
// /api/: the human page about the API (site/api/index.html); static, like the articles.
const API_PAGE = 'api/index.html';
ROUTE_POLICIES.set(API_PAGE, REHEARSAL_CSP);
// The visit's ten destination pages: committed copies of the two shells (tools/visit-pages.mjs), each with its shell's CSP.
const LIVE_DESTINATIONS = ['digital-me', 'review', 'history', 'sharing', 'my-data'].map(d => d + '/index.html');
const EXAMPLE_DESTINATIONS = LIVE_DESTINATIONS.map(p => 'example-' + p);
for (const p of LIVE_DESTINATIONS) ROUTE_POLICIES.set(p, GOOGLE_CSP);
for (const p of EXAMPLE_DESTINATIONS) ROUTE_POLICIES.set(p, REHEARSAL_CSP);
for (const p of [...LIVE_DESTINATIONS, ...EXAMPLE_DESTINATIONS]) TEST_NOTICE_PAGES.add(join(site, p));
const htmlFiles = () => walk(site).filter((x) => x.endsWith('.html'));

test('only the meter, trusted device and layout preference modules use browser storage, no cookies or eval and only gis.mjs can create a script', () => {
  const banned = [/\blocalStorage\b/, /\bsessionStorage\b/, /\bindexedDB\b/i, /document\s*\.\s*cookie/, /\bcookieStore\b/, /\beval\s*\(/, /\bnew\s+Function\s*\(/,
    /import\s*\(\s*['"`]https?:/, /from\s+['"]https?:/, /\.src\s*=\s*['"`]https?:/, /<script[^>]+src=["']?https?:/i];
  // The site's page code and the API version it runs (its modules; G17 and the data files have their own tests).
  const api = join(site, 'api/latest');
  const files = [...walk(join(site, 'js')), ...walk(api).filter((f) => /\.m?js$/.test(f) && !f.includes('/g17/'))];
  const loader = join(api, 'gis.mjs');
  const canUseGis = new Set([loader, join(site, 'js/check-page.mjs'), join(site, 'js/visit-page.mjs'), join(site, 'js/admin-mapping.mjs'), join(site, 'js/api.mjs')]);
  assert.ok(files.length >= 6);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    // The family bar looks at storage key names only (presence of the visit's sealed sign-in): never an item.
    const rules = f === join(site, 'js/meter.mjs') ? banned.slice(2) :
      f === join(site, 'js/family-bar.mjs') ? banned.slice(2) :
      f === join(api, 'device.mjs') ? banned.filter((_,i) => i !== 0 && i !== 2) :
      // This device's key pair (B2): a non-extractable key in the browser's own key database, nothing else.
      f === join(api, 'device-key.mjs') ? banned.filter((_,i) => i !== 2) :
      f === join(site, 'js/visit-layout.mjs') || f === join(site, 'js/admin-mapping.mjs') || f === join(site, 'js/timeline-recorder.mjs') ? banned.slice(1) : banned;
    for (const re of rules) assert.ok(!re.test(s), `${f}: ${re}`);
    const scripts = s.match(/createElement\s*\(\s*['"`]script['"`]\s*\)/gi) ?? [];
    assert.equal(scripts.length, f === loader ? 1 : 0, f);
    if (!canUseGis.has(f)) assert.doesNotMatch(s, /loadGis|gis\.mjs/, f);
  }
  // The visit layout keeps two layout preferences (collapsed, width) under one key, never anything about the person.
  const prefs = readFileSync(join(site, 'js/visit-layout.mjs'), 'utf8');
  assert.match(prefs, /export const LAYOUT_KEY = 'health\.layout\.v1';/);
  assert.deepEqual(prefs.match(/\.(?:get|set|remove)Item\([^,)]*/g), ['.getItem(LAYOUT_KEY', '.setItem(LAYOUT_KEY']);
  assert.match(prefs, /JSON\.stringify\(\{ collapsed: prefs\.collapsed, width: prefs\.width \}\)/);
  // The Digital Me mapping admin keeps the mapping override only (never answers) under one key.
  const mapping = readFileSync(join(site, 'js/admin-mapping.mjs'), 'utf8');
  assert.match(mapping, /export const MAPPING_KEY = 'health\.mapping\.v1';/);
  assert.deepEqual(mapping.match(/\.(?:get|set|remove)Item\([^,)]*/g), ['.getItem(MAPPING_KEY', '.setItem(MAPPING_KEY']);
  // The visit timeline (B20) keeps addresses, timings and sizes only, under one key, and its off switch (HC73-3) under another.
  const timeline = readFileSync(join(site, 'js/timeline-recorder.mjs'), 'utf8');
  assert.match(timeline, /export const TIMELINE_KEY = 'health\.timeline\.v1';/);
  assert.match(timeline, /export const OFF_KEY = 'health\.timeline\.off';/);
  assert.deepEqual(timeline.match(/\.(?:get|set|remove)Item\([^,)]*/g), ['.getItem(TIMELINE_KEY', '.removeItem(TIMELINE_KEY', '.getItem(OFF_KEY', '.setItem(OFF_KEY', '.removeItem(OFF_KEY', '.setItem(TIMELINE_KEY']);
  const gis = readFileSync(loader, 'utf8');
  assert.deepEqual([...new Set(gis.match(/https?:\/\/[^'"`\s]+/g))], [GIS]);
  assert.deepEqual(gis.match(/\b\w+\.src\s*=[^;]*;/g), ['s.src = GIS_URL;']);
});

test('the check page loads Google sign-in only after choosing Google mode and explains both modes', () => {
  const html = readFileSync(join(site, CHECK), 'utf8');
  assert.doesNotMatch(html, /<script[^>]*accounts\.google\.com/);
  assert.ok(html.includes('Demo (nothing leaves this page)'));
  assert.ok(html.includes('My Google account (your own Drive and Sheets)'));
  for (const words of ['A spreadsheet in your Drive', 'hidden app data folder', 'Nothing is stored with us', 'Sovereign Web Platform']) assert.ok(html.includes(words), words);
  const page = readFileSync(join(site, 'js/check-page.mjs'), 'utf8');
  assert.match(page, /if \(!google\) \{[\s\S]*?return;[\s\S]*?await loadGis\(\)/);
  assert.equal(page.match(/\bloadGis\(/g)?.length, 1);
});

test('the visit entry loads GIS only on the Google route at the registered origin', () => {
  const entry = readFileSync(join(site, 'js/visit-page.mjs'), 'utf8');
  const config = readFileSync(join(site, 'js/visit-config.mjs'), 'utf8');
  // The registered origin is config.origin (config.js), so a site reusing this code sets it once.
  assert.match(config, /export const liveOrigin = siteOrigin\(config\);/);
  assert.match(readFileSync(join(site, 'api/latest/config.js'), 'utf8'), /origin: 'https:\/\/health-check\.template\.sovereignweb\.site',/);
  assert.match(entry, /if \(document\.body\.dataset\.mode === 'google' && location\.origin === liveOrigin\)\s*(?:\{\s*)?await loadGis\(\)/);
  assert.equal(entry.match(/\bloadGis\(/g)?.length, 1);
});

test('no HTML page embeds a script from another host', () => {
  for (const f of htmlFiles()) {
    const tags = readFileSync(f, 'utf8').match(/<script\b[^>]*>/gi) ?? [];
    const external = tags.filter(tag => /\bsrc\s*=\s*["']?\s*(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(tag));
    assert.deepEqual(external, [], f);
  }
});

test('every HTML page carries the exact notice for its route', () => {
  for (const f of htmlFiles()) {
    const notice = f === join(site, DOCTOR) ? DOCTOR_NOTICE : [join(site, OBSERVATORY), join(site, LAB), join(site, EXPERIMENTS), join(site, FEEDBACK), join(site, DESIGNS)].includes(f) ? LAB_NOTICE : TEST_NOTICE_PAGES.has(f) ? TEST_NOTICE : NOTICE;
    assert.ok(readFileSync(f, 'utf8').includes(notice), f);
  }
});

test('every page carries its exact Content-Security-Policy, og:url and canonical', () => {
  const pages = [...NEW_PAGES, ...SEEDED_PAGES, REHEARSAL, GOOGLE, ADMIN_AGENTS, ADMIN_MAPPING, 'admin/questions/index.html', 'admin/decisions/index.html', ADMIN_TIMELINE, LAB, OBSERVATORY, EXPERIMENTS, FEEDBACK, DESIGNS, CHANGES, DOCTOR, ...PRESENTATIONS, ...ARTICLES, API_PAGE, ...LIVE_DESTINATIONS, ...EXAMPLE_DESTINATIONS];
  assert.deepEqual(htmlFiles().sort(), pages.map(p => join(site, p)).sort());
  for (const p of pages) {
    const s = readFileSync(join(site, p), 'utf8');
    const policy = ROUTE_POLICIES.get(p) ?? CSP;
    assert.deepEqual(s.match(/<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi),
      [`<meta http-equiv="Content-Security-Policy" content="${policy}">`], `${p}: CSP`);
    const url = `https://health-check.template.sovereignweb.site/${p.replace(/index\.html$/, '')}`;
    assert.ok(s.includes(`<meta property="og:url" content="${url}">`), `${p}: og:url`);
    assert.ok(s.includes(`<link rel="canonical" href="${url}">`), `${p}: canonical`);
  }
});

test('the rehearsal loads local assets and explicitly selects the offline visit', () => {
  const offline = readFileSync(join(site, REHEARSAL), 'utf8');
  const live = readFileSync(join(site, GOOGLE), 'utf8');
  assert.match(offline, /<body data-mode="rehearsal">/);
  assert.match(live, /<body data-mode="google">/);
  const visitScripts = ['<script src="../js/load-guard.js">', '<script type="module" src="../js/visit-page.mjs">', '<script type="module" src="../js/meter.mjs">', '<script type="module" src="../js/family-bar.mjs">'];
  assert.deepEqual(offline.match(/<script\b[^>]*>/gi), visitScripts);
  assert.deepEqual(live.match(/<script\b[^>]*>/gi), visitScripts);
  assert.doesNotMatch(offline, /accounts\.google\.com|googleapis\.com|<iframe\b/i);
  for (const [tag] of offline.matchAll(/<(?:link|img|source|video|audio|object|embed)\b[^>]*>/gi)) {
    if (/\brel="canonical"/i.test(tag)) continue;
    assert.doesNotMatch(tag, /(?:src|href|data|srcset)\s*=\s*["']?\s*(?:https?:|\/\/)/i);
  }
});

test('the design lab uses bundled assets and keeps fictional answers offline', () => {
  const html = readFileSync(join(site, LAB), 'utf8');
  assert.doesNotMatch(html, /accounts\.google\.com|googleapis\.com|<(?:iframe|object|embed|base)\b/i);
  assert.match(html, /<script\b[^>]*\bsrc=/i);
  assert.match(html, /<link\b[^>]*\brel=["']stylesheet["']/i);
  // The simulated credit meter is the one shared asset from outside the bundle (Dinis, 13 Dec 2026: every page costs 10p).
  // So is the SovereignWeb family bar at the top of every page (Dinis, 14 Dec 2026).
  const shared = ['<link rel="stylesheet" href="../../assets/meter.css">', '<script type="module" src="../../js/meter.mjs">',
    '<link rel="stylesheet" href="../../assets/family-bar.css">', '<script type="module" src="../../js/family-bar.mjs">'];
  for (const tag of shared) assert.equal(html.split(tag).length, 2, tag);
  for (const [tag] of html.matchAll(/<(?:script|link|img|source|video|audio)\b[^>]*>/gi)) {
    if (/\brel=["']canonical["']/i.test(tag) || shared.includes(tag)) continue;
    const path = tag.match(/\s(?:src|href)=["']([^"'?#]+)(?:[?#][^"']*)?["']/i)?.[1];
    assert.ok(path && /^(?:\.\/)?[\w.-]+(?:\/[\w.-]+)*$/.test(path) && !path.split('/').includes('..'), tag);
    assert.ok(readFileSync(join(site, 'designs/lab', path)).length, tag);
  }
  for (const file of walk(join(site, 'designs/lab'))) {
    if (!/\.m?js$/i.test(file)) continue;
    const js = readFileSync(file, 'utf8');
    assert.doesNotMatch(js, /\b(?:fetch|sendBeacon|WebSocket|XMLHttpRequest|EventSource)\s*\(|loadGis|accounts\.google\.com|googleapis\.com/i, file);
    assert.doesNotMatch(js, /\b(?:localStorage|sessionStorage|indexedDB|cookieStore)\b|document\s*\.\s*cookie/i, file);
  }
});

test('no em dash anywhere in the site, the tests or the README', () => {
  const files = [...walk(site), ...walk(join(root, 'tests')), join(root, 'README.md')].filter((f) => /\.(html|mjs|js|json|css|md|txt)$/.test(f));
  for (const f of files) assert.ok(!readFileSync(f, 'utf8').includes(String.fromCharCode(0x2014)), f);
});

test('HC-3 / H7: no page allows unsafe-inline, has a style element or a style attribute', () => {
  const files = htmlFiles();
  assert.ok(files.length >= 10);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!s.includes('unsafe-inline'), `${f}: unsafe-inline`);
    assert.ok(!/<style\b/i.test(s), `${f}: <style>`);
    assert.ok(!/<[^>]*\sstyle\s*=/i.test(s), `${f}: style attribute`);
    if (f === join(site, GOOGLE) || LIVE_DESTINATIONS.some(p => f === join(site, p))) {
      assert.ok(s.includes(`<meta http-equiv="Content-Security-Policy" content="${GOOGLE_CSP}">`), `${f}: GIS stylesheet only`);
    } else {
      assert.match(s, /<meta http-equiv="Content-Security-Policy" content="[^"]*style-src 'self';/, `${f}: CSP style-src 'self'`);
    }
  }
  for (const f of [...walk(join(site, 'js')), ...walk(join(site, 'api/latest')).filter((x) => /\.m?js$/.test(x) && !x.includes('/g17/'))]) assert.ok(!/setAttribute\(\s*['"]style['"]|\.style\.cssText|innerHTML/.test(readFileSync(f, 'utf8')), f);
});

test('the family credit styles live in a stylesheet every seeded page links', () => {
  const css = readFileSync(join(site, 'policy/policy.css'), 'utf8');
  for (const rule of ['.family-credit{', '.family-credit summary{', '.family-credit ul{', '[data-family-credit="off"] .family-credit{display:none}', '.notice{', '.links{']) assert.ok(css.includes(rule), rule);
  for (const p of SEEDED_PAGES) {
    const s = readFileSync(join(site, p), 'utf8');
    const up = '../'.repeat(p.split('/').length - 1);
    assert.ok(s.includes(`<link rel="stylesheet" href="${up}policy/policy.css">`), `${p}: links policy.css`);
  }
});

test('no root-absolute links: every href and src is relative or an external https link', () => {
  for (const f of htmlFiles()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\s(?:href|src)="([^"]*)"/gi)) {
      const v = m[1];
      assert.ok(!v.startsWith('/'), `${f}: root-absolute or protocol-relative ${v}`);
      if (/^[a-z][a-z0-9+.-]*:/i.test(v)) assert.match(v, /^(https:|mailto:)/, `${f}: ${v}`);
    }
  }
});

test('the home page is a static product page: Google sign-in and the rehearsal are links, never scripts. Every page carries the meter', () => {
  const home = readFileSync(join(site, 'index.html'), 'utf8');
  // Dinis, 13 Dec 2026: "make this home page as professional as possible (vs being a demo)". The rehearsal moved to
  // /visit/ (it already served the same visit); the home page only links to it and to the Google visit.
  assert.doesNotMatch(home, /accounts\.google\.com|googleapis\.com|data-mode=|id="(?:steps|screen|session|status)"/);
  assert.deepEqual(home.match(/<script\b[^>]*>/gi), ['<script type="module" src="js/home.mjs">', '<script type="module" src="js/meter.mjs">', '<script type="module" src="js/family-bar.mjs">']);
  assert.match(home, /<a class="google-login" href="google\/">Sign in with Google<\/a>/);
  assert.ok(home.includes('<a href="visit/?example=1">Explore a sample</a>'));
  assert.match(home, /<nav aria-label="Health check"><a href="visit\/\?example=1">Try an example<\/a><a href="designs\/">Designs<\/a><a href="admin\/digital-me\/">Admin<\/a><a href="privacy\/">Privacy<\/a><\/nav>/);
  // The five designs stay visible (Dinis, 13 Dec 2026): a strip of five thumbnails near the top, each opening its design in the lab.
  const strip = home.slice(home.indexOf('<section class="design-strip"'), home.indexOf('</section>', home.indexOf('<section class="design-strip"')));
  assert.ok(home.indexOf('<section class="design-strip"') > 0 && home.indexOf('<section class="design-strip"') < home.indexOf('<section class="benefits"'), 'design strip right after the hero');
  for (let n = 1; n <= 5; n++) assert.ok(strip.includes(`href="designs/lab/?design=${n}"`), 'strip design ' + n);
  assert.ok(home.includes('href="visit/"'), 'the rehearsal without an account');
  for (const href of ['how-it-works/', 'privacy/', 'terms/', 'designs/']) assert.ok(home.slice(home.indexOf('<footer')).includes(`href="${href}"`), href);
  const module = readFileSync(join(site, 'js/home.mjs'), 'utf8');
  assert.deepEqual([...module.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]), ['./dashboard.mjs']);
  assert.doesNotMatch(module, /\b(?:fetch|localStorage|sessionStorage|indexedDB|loadGis)\b|gis\.mjs|googleapis|accounts\.google/);
  for (const f of htmlFiles()) {
    const html = readFileSync(f,'utf8');
    // Dinis, 13 Dec 2026: "note that all pages, including the home page should cost 10p" (superseding the earlier
    // demo-only meter). The agent observatory (/admin/agents/) is metered too since it became searchable.
    assert.equal(html.split('id="hc-credit"').length, 2, f);
    assert.equal(html.split('js/meter.mjs').length, 2, f);
  }
  for (const [path, up] of [[REHEARSAL, '../'], [GOOGLE, '../']]) {
    const html = readFileSync(join(site, path), 'utf8');
    for (const asset of ['assets/visit.css', 'assets/inspector.css', 'js/visit-page.mjs']) {
      assert.ok(html.includes('"' + up + asset + '"'));
    }
    for (const id of ['steps', 'screen', 'session', 'status']) assert.equal(html.split('id="' + id + '"').length, 2);
  }
});

test('the designs page links to every Design lab design, theme and pack, Digital Me and the example visits, with static links only', () => {
  const page = readFileSync(join(site, DESIGNS), 'utf8');
  const section = page.slice(page.indexOf('<section class="designs"'), page.indexOf('</section>', page.indexOf('<section class="designs"')));
  for (let n = 1; n <= 5; n++) {
    assert.ok(section.includes(`href="lab/?design=${n}"`), 'design ' + n);
    assert.ok(section.includes(`href="lab/?pack=${n}"`), 'pack ' + n);
  }
  const lab = readFileSync(join(site, 'designs/lab/tokens.js'), 'utf8');
  for (const theme of ['clay', 'lagoon', 'lilac', 'carbon', 'ink']) {
    assert.match(lab, new RegExp('\\b' + theme + ':'));
    assert.ok(section.includes(`theme=${theme}"`), theme);
  }
  for (const href of ['lab/?gallery=1', '../visit/', '../visit/?example=1']) assert.ok(section.includes(`href="${href}"`), href);
  assert.deepEqual(page.match(/<script\b[^>]*>/gi), ['<script type="module" src="../js/meter.mjs">', '<script type="module" src="../js/family-bar.mjs">'], 'the simulated meter and the family bar only');
  assert.ok(readFileSync(join(site, 'index.html'), 'utf8').includes('<a href="designs/">Designs</a>'));
  assert.doesNotMatch(section, /<script|<button|\son\w+=/i);
});

// Round 1, R1-10: at 390 wide the comparison's visit cards scrolled sideways and the third was cut off.
test('the comparison cards wrap onto more rows rather than scroll or clip sideways', () => {
  const css = readFileSync(join(site, 'assets/visit.css'), 'utf8');
  const rule = selector => css.match(new RegExp('\\n' + selector.replace('.', '\\.') + '\\{([^}]*)\\}'))[1];
  assert.match(rule('.trajectory'), /display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,[\d.]+rem\),1fr\)\)/);
  assert.doesNotMatch(rule('.trajectory'), /overflow-x|nowrap/);
  assert.match(rule('.trajectory div'), /min-width:0/);
});

// Review note: the Design lab footer escaped the product name but wrote the disclaimer into its HTML as given.
test('the Design lab footer escapes every value it writes into its HTML, the disclaimer included', () => {
  const common = readFileSync(join(site, 'designs/lab/common.js'), 'utf8');
  const foot = common.match(/<div class="wrap labfoot"[^\n]*/)[0];
  assert.match(foot, /<p class="hint">\$\{esc\(disclaimer\)\}<\/p>/);
  assert.doesNotMatch(foot, /\$\{(?:disclaimer|product)\}/);
});

test('R3-05 and R3-06: the document pages wear the home page masthead and its one footer', () => {
  const read = p => readFileSync(join(site, p), 'utf8');
  const part = (s, re) => s.match(re)?.[0];
  // Relative links are written from each page's folder; aria-current marks the page itself. Neither changes the footer.
  const norm = s => s.replace(/ aria-current="page"/g, '').replace(/href="(?:\.\.\/|\.\/)/g, 'href="');
  const mast = /<header class="mast">[\s\S]*?<\/header>/, foot = /<footer class="site-foot">[\s\S]*?<\/footer>/;
  const home = read('index.html');
  const docs = { 'privacy/index.html': 'privacy', 'how-it-works/index.html': 'how-it-works', 'terms/index.html': 'terms', 'demo/index.html': 'demo', 'articles/index.html': 'articles' };
  for (const [p, name] of Object.entries(docs)) {
    const s = read(p);
    assert.equal(norm(part(s, mast)).replace(/data-page="[\w-]+"/, ''), norm(part(home, mast)).replace(/data-page="[\w-]+"/, ''), `${p}: masthead`);
    assert.match(part(s, mast), new RegExp(`<div id="hc-credit" data-page="${name}"></div>`), `${p}: credit chip`);
    assert.equal(norm(part(s, foot)), norm(part(home, foot)), `${p}: footer`);
    assert.equal(s.match(/<footer\b/g).length, 1, `${p}: one footer`);
    assert.match(part(s, foot), new RegExp(`<a href="\\.\\./${name}/" aria-current="page">`), `${p}: current page in the footer`);
    for (const css of ['visit', 'home', 'landing', 'doc', 'meter']) assert.ok(s.includes(`<link rel="stylesheet" href="../assets/${css}.css">`), `${p}: ${css}.css`);
    assert.doesNotMatch(s, /assets\/health\.css|<header class="top">/, `${p}: old style`);
    assert.match(s, /<body class="landing doc-page">\s*<a class="skip" href="#main">/, `${p}: body`);
    assert.equal(s.match(/<h1\b/g).length, 1, `${p}: one h1`);
    for (const tag of ['og:title', 'og:description', 'og:image', 'og:url']) assert.match(s, new RegExp(`<meta property="${tag}" content="[^"]+">`), `${p}: ${tag}`);
    for (const tag of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) assert.match(s, new RegExp(`<meta name="${tag}" content="[^"]+">`), `${p}: ${tag}`);
  }
  // A long page lists its sections, and every entry points at a heading on the page.
  for (const p of ['privacy/index.html', 'how-it-works/index.html', 'agent-access/index.html']) {
    const s = read(p);
    const toc = part(s, /<nav class="toc"[\s\S]*?<\/nav>/);
    const ids = [...toc.matchAll(/href="#([\w-]+)"/g)].map(m => m[1]);
    assert.ok(ids.length >= 5, p);
    for (const id of ids) assert.match(s, new RegExp(`<h2 id="${id}">`), `${p}: #${id}`);
  }
  assert.ok(read('privacy/index.html').includes('<a href="../privacy/" aria-current="page">Privacy</a></nav>'));
  const css = readFileSync(join(site, 'assets/doc.css'), 'utf8');
  assert.match(css, /\.prose \{[^}]*\}/);
  assert.match(css, /grid-template-columns:minmax\(12rem,15rem\) minmax\(0,43rem\)/); // a readable measure beside the list
});

test('R3-04: at narrow and zoomed widths the visit steps are one compact wrapping row and the banner one line', () => {
  const css = readFileSync(join(site, 'assets/visit.css'), 'utf8');
  const at = css.lastIndexOf('@media (max-width: 46rem) {');
  const block = css.slice(at, css.indexOf('\n}', at));
  assert.ok(at > css.indexOf('R3-04'), 'the R3-04 block comes last, so it wins over the earlier narrow rules');
  assert.match(block, /#steps \{ display: flex; flex-wrap: wrap; gap: \.3rem \}/);
  assert.match(block, /#steps button, \.nav-collapsed #steps button \{ flex: 1 1 auto;[^}]*min-height: 2\.75rem/); // still a 44 px target
  assert.match(block, /\.banner \{ flex-direction: row; flex-wrap: wrap/);
  assert.match(block, /aside \.eyebrow, \.nav-collapsed aside \.eyebrow \{ position: absolute; width: 1px; height: 1px;[^}]*clip-path: inset\(50%\)/);
  for (const p of [REHEARSAL, GOOGLE]) assert.match(readFileSync(join(site, p), 'utf8'), /<nav aria-label="Visit steps" id="steps"><\/nav>/, p);
});

test('R3-09: plain words on screen in place of jargon; question wording unchanged', () => {
  const read = p => readFileSync(join(site, p), 'utf8');
  const how = read('how-it-works/index.html');
  for (const jargon of ['G17', 'Stored cells', 'What the two pages share', 'allow the app’s Drive files']) assert.ok(!how.includes(jargon), jargon);
  assert.ok(!read('index.html').includes('stored cells'));
  assert.doesNotMatch(read('js/visit.mjs'), /'[^']*adaptive route[^']*'|'Inspect stored cells'/);
  assert.match(read('js/visit.mjs'), /show\(0, 'New check {2}\/ {2}short check-in', 'Check in'/);
  const adaptive = read('js/adaptive.mjs');
  assert.match(adaptive, /tag\('Example rules \(not reviewed\), version '\+g\.version\)/);
  assert.doesNotMatch(adaptive, /'Sample rules|adaptive check-in|v===undefined\?'Open'/);
  assert.match(read('js/inspector.mjs'), /\['Spreadsheet','Compare','As saved','Row details'\]/);
  // The questions themselves, and so what is written to Drive, are not touched.
  assert.ok(read('api/latest/data/questions.json').includes('"text": "How many units of alcohol do you drink in a usual week?"'));
});

test('R4-01: the "On this page" list folds: a native details element, closed in the HTML, opened beside the text', async () => {
  const read = p => readFileSync(join(site, p), 'utf8');
  for (const p of ['privacy/index.html', 'how-it-works/index.html', 'agent-access/index.html']) {
    const s = read(p);
    const toc = s.match(/<nav class="toc"[\s\S]*?<\/nav>/)[0];
    // Closed in the HTML, so a phone's first screen shows the text; the summary names the list and the nav.
    assert.match(toc, /^<nav class="toc" aria-labelledby="toc-title">\s*<details class="toc-fold">\s*<summary class="toc-title" id="toc-title">On this page<\/summary>\s*<ol>/, p);
    assert.doesNotMatch(toc, /<details[^>]*\bopen\b/, `${p}: closed in the HTML`);
    assert.ok(s.includes('<script type="module" src="../js/toc.mjs"></script>'), `${p}: toc.mjs`);
  }
  const css = read('assets/doc.css');
  assert.match(css, /\.toc summary \{[^}]*min-height:2\.75rem/, 'a 44 px target');
  assert.match(css, /\.toc summary:focus-visible \{ outline:/, 'a visible focus outline');
  const { foldToc, wide } = await import('../site/js/toc.mjs');
  assert.equal(wide, '(min-width: 60.0625rem)', 'opens exactly where doc.css puts the list beside the text (above 60rem)');
  const fold = { open: false }, doc = { querySelector: q => (q === '.toc details' ? fold : null) };
  let listener;
  const media = { matches: true, addEventListener: (_, f) => { listener = f; }, removeEventListener: () => { listener = null; } };
  const stop = foldToc(doc, media);
  assert.equal(fold.open, true, 'wide: open');
  media.matches = false; listener();
  assert.equal(fold.open, false, 'turned to narrow: closed');
  stop();
  assert.equal(listener, null);
  assert.doesNotThrow(() => foldToc({ querySelector: () => null }, media)(), 'a page without the list');
});

test('R4-03: the shared footer has Contact us, the same address the privacy and terms pages give', () => {
  const read = p => readFileSync(join(site, p), 'utf8');
  const given = new Set(['privacy/index.html', 'terms/index.html'].map(p => read(p).match(/<h2 id="contact">Contact<\/h2>\s*<p><a href="(mailto:[^"]+)">Contact us<\/a>/)[1]));
  assert.equal(given.size, 1, 'privacy and terms give one address');
  const [address] = given;
  for (const p of ['index.html', 'privacy/index.html', 'terms/index.html', 'how-it-works/index.html', 'demo/index.html', 'designs/index.html']) {
    const foot = read(p).match(/<footer class="site-foot">[\s\S]*?<\/footer>/)[0];
    assert.ok(foot.includes(`<li><a href="${address}">Contact us</a></li>`), p);
  }
});

test('R5-01: the visit pages print as a document: no step bar, session or buttons, the screen at full width', () => {
  const read = p => readFileSync(join(site, p), 'utf8');
  const css = read('assets/visit.css');
  const at = css.indexOf('@media print {');
  assert.ok(at > css.indexOf('R5-01'), 'the print block');
  const block = css.slice(at, css.indexOf('\n}', at));
  for (const hidden of ['body[data-mode] aside', 'body[data-mode] .mast nav', 'body[data-mode] > footer', 'body[data-mode] #screen button:not([aria-pressed])'])
    assert.ok(block.includes(hidden), hidden);
  assert.match(block, /body\[data-mode\] \.layout \{ display: block/);
  assert.match(block, /body\[data-mode\] \.metrics button\[aria-pressed=true\] \{ background: white; color: var\(--ink\)/, 'the selected tile stays readable without its fill');
  assert.doesNotMatch(block, /\.banner|\.footnote/, 'the rehearsal banner and the test notice still print');
  // Scoped to the two visit pages, which mark their mode on the body; the original check and the document pages are not.
  for (const p of ['visit/index.html', 'google/index.html']) assert.match(read(p), /<body data-mode="(rehearsal|google)">/, p);
  for (const p of ['check/index.html', 'privacy/index.html', 'index.html']) assert.doesNotMatch(read(p), /<body[^>]*data-mode/, p);
});

// Dinis, 14 Dec 2026: "Ask about customization link, yes. But that should be linked to a page also, not just email."
test('the home page asks about customisation through its own page, which carries the mail link and the source code', () => {
  const home = readFileSync(join(site, 'index.html'), 'utf8');
  const cta = home.slice(home.indexOf('<section class="cta"'), home.indexOf('</section>', home.indexOf('<section class="cta"')));
  assert.ok(cta.includes('<a class="ghost" href="customise/">Ask about customisation</a>'));
  assert.ok(cta.includes('<a class="ghost" href="https://github.com/SovereignWebsite/Site__Template__Health-Check">Get the source code</a>'));
  assert.doesNotMatch(cta, /mailto:/);
  const page = readFileSync(join(site, 'customise/index.html'), 'utf8');
  assert.ok(page.includes('<h1>Make this template your own</h1>'));
  assert.ok(page.includes('href="mailto:agent@riskmandate.ai?subject=Custom%20health%20check"'));
  assert.ok(page.includes('href="https://github.com/SovereignWebsite/Site__Template__Health-Check"'));
  for (const href of ['../api/', '../api/latest/data/questions.json', '../api/latest/data/body-map.json', '../designs/']) assert.ok(page.includes(`href="${href}"`), href);
});
