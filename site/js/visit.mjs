// The visit lives in one tab. Network operations always start from a button.
import { getConfig } from './api.mjs';
import { visitPages, examples } from './visit-pages.mjs';
import { visitTrends } from './visit-trends.mjs';
import { dashboard, samples, checkSummary } from './dashboard.mjs';
import { forgetDevice, rememberSignIn, signInRemembered } from './api.mjs';
// The rehearsal passes an in-memory Google service to the shared store.
import { sections, validateAnswers, rangeHint } from './api.mjs';
import { formatValue, download, toJSON, checkDate } from './api.mjs';
import { syntheticUsers } from './api.mjs';
import { loadDriveStore, DriveStoreError } from './api.mjs';
import { createRehearsal } from './api.mjs';
import { reportText, recipientEmail, byVisitDate } from './visit-model.mjs';
import { buildPayload, doctorLink, decodePayload, describePayload, fromHash, AREA_MAP, doctorUrl, KINDS } from './api.mjs';
import { driveClientId, liveOrigin, shareOn, visitLabel, SYNTHETIC_LABEL, liveStoreOptions, realData } from './visit-config.mjs';
import { renderInspector } from './inspector.mjs';
// Test data panel (sample profiles, past dates, series): see the block after sample() below.
import { PROFILES, profileAnswers, backdate, generateSeries } from './sample-profiles.mjs';
import { samplePanel } from './sample-panel.mjs';
import { mountLayout } from './visit-layout.mjs';
import { meDesk } from './me-desk.mjs';
import { mountBody } from './visit-body.mjs';
import { kindsFor } from './api.mjs';
// The Google tier, after every static import has run: visit-page.mjs imports this module only once G17 has passed its
// check (api.mjs never imports G17 statically).
const { createDriveStore } = await loadDriveStore();
const PRODUCT = getConfig().productName || 'Health check'; // config.productName: a site's own name in UI strings

// Digital Me is part of the health check (Dinis, 12 Dec 2026 ~23:41Z): offered in the rehearsal, where answers stay
// in this tab, on the live site as well as locally. Never in Google mode until sharing and export are designed (H11).
// Never accept an answer, visit or asset URL here.
function digitalMeEnabled(doc, live) {
  return !live && doc.body?.dataset.mode === 'rehearsal' && ['http:', 'https:'].includes(doc.location.protocol) &&
    new URLSearchParams(doc.location.search).get('digitalMe') !== '0';
}

const bodyHooks = new WeakMap();
export function mountVisit(doc, questions, live = false) {
  const screen = doc.getElementById('screen');
  const steps = doc.getElementById('steps');
  const session = doc.getElementById('session');
  const status = doc.getElementById('status');
  const groups = sections(questions);
  const digitalMe = digitalMeEnabled(doc, live);
  let closePortrait, adaptiveFactory, activeDraft;
  const sim = live ? null : createRehearsal();
  const clientId = driveClientId;
  const layout = doc.querySelector?.('.layout');
  mountLayout(doc);
  // Digital Me's body map beside the questions, in the rehearsal and in Google mode (visit-body.mjs). It draws only
  // answers already in this tab's memory and writes nothing.
  // When the person marks where it hurts, the quick check adds the questions about that area as its last section,
  // before Review (body-score.mjs adaptQuick has the rule); onAdapt redraws the screen they are on.
  // The desk reads only the current draft and checks that this tab has already opened.
  // The separate multi-view iframe remains rehearsal-only.
  const params = new URLSearchParams(doc.location.search);
  const useDesk = params.get('digitalMe') !== '0' && params.get('bodyFirst') !== '0';
  let deskSlot = null, initialArea, initialKind, historyReady = false;
  const previous = () => rows.at(-1)?.answers || {};
  const onQuestion = id => run(() => singleQuestion(id));
  const pages = visitPages(doc,live,tab => {
    if (!busy && (!live || owner)) run(() => {
      if (tab === -1 && rehearsal && adaptiveFactory && doc.location.hash) {
        activeDraft = null;
        return adaptiveStart(doc.location.hash);
      }
      return openPage(tab);
    });
  });
  const freshDesk = () => ({ area:'right_knee', kind:'pain', view:'Front', log:[], samples:!live && params.get('story') === 'sample' });
  let deskState = freshDesk();
  function previousRating(area,kind) {
    for (const row of rows.slice().reverse()) {
      const rating = savedPains[row.id]?.find(p => p.area === area && p.kind === kind);
      if (rating) return {level:rating.level,at:row.savedAt};
    }
  }
  const body = mountBody(doc, questions, { answers: () => answers, onAdapt: () => adapted(), onReady: mountDesk,
    previous, previousRating, unified: useDesk, onQuestion });
  let onQuick = null;
  let bodyView = null;
  let savedPains = {};
  let draftBegun = false;
  // The quick check (Dinis, 13 Dec 2026: "less questions but more effective (in terms of feedback loop)"): the 8
  // questions that between them reach every body area (body-score.mjs quickSet), the default for a new check once the
  // body map has loaded. All 18 stay one click away, and a save still takes all 18 (the Drive store's rule).
  let quick = false;
  const quickGroups = () => {
    const list = sections(body.quick || questions);
    if (body.quick && body.added.length) list.push({ name: 'Where it hurts', questions: body.added.map(e => e.q) });
    return list;
  };
  const quickCount = () => quickGroups().reduce((n, g) => n + g.questions.length, 0);
  function adapted() {
    if (body.pains.length) { current = null; selected.clear(); }
    if (busy || !quick || !onQuick) return;
    const list = quickGroups();
    if (onQuick === 'done') {
      // The quick check had ended; questions just added come next, before Review.
      const next = list.findIndex(g => g.questions.some(q => answers[q.id] === undefined));
      if (next >= 0 && list[next].name === 'Where it hurts') question(next);
    } else question(Math.min(index, list.length - 1));
  }
  // R10-06: once a question is on screen the check has started, so the map no longer asks the patient to start one.
  let asking = false;
  const idleText = () => asking ? 'Answer a question to see it change.' : 'Start a check and watch it change as you answer.';
  const drawBody = () => bodyView ? body.show(bodyView.answers, bodyView.text, false, savedPains[bodyView.id]) :
    body.show(answers, Object.keys(answers).length ? 'From your answers in this check, as you go.' : idleText(), true);
  // One set of listeners per screen element, even when End and clear mounts the visit again.
  if (!bodyHooks.has(screen)) {
    screen.addEventListener?.('input', () => bodyHooks.get(screen)());
    screen.addEventListener?.('change', () => bodyHooks.get(screen)());
    screen.addEventListener?.('click', () => queueMicrotask(() => bodyHooks.get(screen)()));
  }
  bodyHooks.set(screen, drawBody);
  const profileId = !live && examples.includes(params.get('example')) ? params.get('example') : '';
  const example = !!profileId;
  const sampleNames = { sam:'Sam', alex:'Alex', jo:'Jo', 1:'Example' };
  if (profileId === 'jo') deskState.area = initialArea = 'lower_back';
  const sampleLink = doc.querySelector?.('[data-example="' + (profileId === '1' ? 'alex' : profileId) + '"]');
  sampleLink?.setAttribute('aria-current','true');
  for (const link of doc.querySelectorAll?.('.mode-switch [aria-current], .samples [aria-current]') || []) {
    link.removeAttribute('href');
  }
  const rehearsal = digitalMe && !example;
  // The example runs on the rehearsal's simulated storage; its banner names it as the example the side panel names.
  const banner = example && doc.querySelector?.('.banner strong');
  if (banner) banner.textContent = sampleNames[profileId] + ' · Synthetic data';
  function meter(id, kind) {
    if (doc.dispatchEvent) doc.dispatchEvent(new CustomEvent('hc-view', { detail: { id, kind } }));
  }
  let busy = false, page = 0, index = 0, answers = {}, pending, current;
  let drive, owner, granted = false, exists = false, legacy = false;
  // olderRows: checks saved with a passphrase before it was removed, listed as locked (older format) and kept out of
  // everything else.
  let reportProblem = null, rows = [], olderRows = [], shares = [], selected = new Set(), recipient = sim?.recipient || '';
  // Only describe completed actions in this tab. Keep values, addresses and credentials out of the timeline.
  const events = [];
  function record(action) {
    events.push(new Date().toLocaleTimeString('en-GB') + ' · ' + action);
    if (events.length > 60) events.shift();
  }
  const h = (tag, attrs = {}, ...children) => {
    const el = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
      else if (value != null && value !== false) el.setAttribute(name, value === true ? '' : String(value));
    }
    el.append(...children.flat(Infinity).filter(v => v != null && v !== false));
    return el;
  };
  const box = (cls, ...items) => h('div', { class: cls }, items);
  const p = (text, cls) => h('p', { class: cls }, text);
  const title = text => h('h3', {}, text);
  const pre = text => h('pre', {}, text);
  const actions = (...items) => box('actions', items);
  const field = (label, input) => h('label', { class: 'field' }, label, input);
  const input = (type, props = {}) => h('input', { type, autocomplete: 'off', ...props });
  const tick = (control, label) => h('label', { class: 'tick' }, control, h('span', {}, label));
  const driveLink = link => h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Inspect report in Drive');
  function alertUser(text) {
    status.textContent = text;
    status.scrollIntoView?.({ block: 'nearest' });
  }
  // Keep one live region outside the inert form. Each change names an operation we are
  // actually waiting for. Never put account details, values or a guessed percentage here.
  let progress;
  function stage(label, hint) {
    progress = h('span', { class: 'visit-progress' }, h('strong', {}, label),
      hint && h('span', {}, hint));
    status.replaceChildren(progress);
  }
  async function run(fn) {
    if (busy) return;
    const initial = page;
    busy = true;
    screen.inert = steps.inert = session.inert = true;
    status.textContent = '';
    const wait = setTimeout(() => {
      if (!status.textContent) stage(live ? 'Waiting for a response…' : 'Preparing the example in this tab…');
    }, 300);
    try {
      await fn();
    } catch (error) {
      if (error instanceof DriveStoreError) {
        if (error.code === 'account_changed') {
          clearVisit();
          if (live) login(); else start();
        } else if (error.code === 'expired' || error.status === 401) {
          clearVisit();
          login();
        }
      }
      alertUser(error instanceof DriveStoreError ? error.message :
        'This step could not finish. Check your browser and connection before trying again.');
      // Google's window was blocked (Safari): a fresh tap on this button asks again, from the click itself.
      if (error instanceof DriveStoreError && error.code === 'popup_blocked' && error.retry) {
        status.append(' ', btn('Continue with Google', error.retry, 'primary google-login'));
      }
      if (live && error instanceof DriveStoreError && error.webViewLink) status.append(' ', driveLink(error.webViewLink));
    } finally {
      clearTimeout(wait);
      // A completion message or error may already have replaced this progress marker.
      if (progress && status.children[0] === progress) status.textContent = '';
      progress = null;
      screen.inert = steps.inert = session.inert = busy = false;
      // Move focus to a new screen the person asked for, never to the first screen at page load: on a phone that
      // scrolled the example about 550 px down, past the banner and the visit steps (round 1, R1-09).
      // A new screen starts at its heading (R6-01): the browser does not scroll a focused element that is partly in
      // view, so a check opened from the foot of History on a phone opened halfway down, its heading above the screen.
      if (page !== initial && initial) {
        screen.focus({ preventScroll: true });
        const top = screen.getBoundingClientRect?.().top;
        if (top < 0 || top > (doc.defaultView?.innerHeight ?? Infinity)) screen.scrollIntoView?.({ block: 'start' });
      }
    }
  }
  const btn = (label, fn, cls = 'primary') => h('button', {
    type: 'button', class: cls, onclick: () => run(fn), 'aria-label': cls === 'primary google-login' ? label : null,
  }, label);
  const alt = (label, fn) => btn(label, fn, 'secondary');
  const quiet = (label, fn) => btn(label, fn, 'quiet');
  function openPage(tab) {
    if (tab === 3 && !shareOn) return start();
    return ([start, review, history, sharing, inspect][tab] || start)();
  }
  function show(tab, kicker, heading, ...content) {
    pages.show(tab, ['Digital Me','Review','History','Sharing','My data'][tab]);
    // The inspector and the reader's copy need the entire page, with no live draft beside them.
    const paper = doc.querySelector?.('.paper');
    paper?.classList?.toggle?.('record-only', tab === 3 || tab === 4 || tab < 0);
    deskSlot = null;
    layout?.classList.remove('welcome');
    page++;
    const kind = tab === 0 && !kicker.startsWith('Section') ? 'page' : ['section','review','history','report','sheet'][tab] || 'page';
    const route = tab === 0 ? (kicker.startsWith('Section') ? 'q'+index : 'begin') :
      tab === 3 ? (kicker.includes('1 of') ? 'choose' : kicker.includes('2 of') ? 'preview' : 'access') :
      tab === 2 && heading === 'Your saved check' ? 'result' : kind;
    if (tab >= 0) meter((live ? 'g-' : example ? 'sample-' : 'r-') + route, example ? 'example' : kind);
    status.textContent = '';
    const home = useDesk && doc.querySelector?.('.paper') ? ['Digital Me', start] : ['Questionnaire', questionnaire];
    // Without sharing (config.sharing false) the Sharing tab is left out; tabs keep their index for aria-current.
    const nav = [home, ['Review', review], ['History', history],
      ['Sharing', sharing], ['My data', inspect]].map(([label, fn], i) => [label, fn, i]).filter(([label]) => shareOn || label !== 'Sharing');
    closePortrait?.();
    closePortrait = null;
    steps.replaceChildren(...nav.map(([label, fn, tabIndex], i) => h('button', {
      type: 'button', 'aria-current': tab === tabIndex ? 'step' : null, onclick: () => run(fn),
    }, h('span', { 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), label)));
    session.replaceChildren(p(live ? 'Signed in' : example ? 'Example visit' : 'Offline rehearsal'),
      ...(owner ? [profile(example && profileId !== '1' ? { ...owner, name: sampleNames[profileId] } : owner)] : []),
      quiet('End session', confirmEnd));
    onQuick = null;
    asking = tab === 0 && (kicker.startsWith('Section') || kicker.startsWith('New check  /  short'));
    screen.replaceChildren(...(heading ? [p(kicker, 'eyebrow'), h('h2', {}, heading)] : []), ...content.flat().filter(Boolean));
    bodyView = null;
    drawBody();
  }
  // A saved check draws only its own stored answers and symptom entries.
  function bodyFrom(item, text) {
    bodyView = { answers: item?.answers || {}, text, id: item?.id };
    drawBody();
  }
  // Who is signed in: name, photo and email from Google's userinfo answer at sign-in (the profile and email scopes),
  // held in page memory only and gone at End session or reload. The photo only on the live page, whose CSP allows
  // its one host (store.mjs keeps no other address); it is removed if it does not load.
  function profile(who) {
    const photo = live && who.picture ? h('img', { class: 'avatar', src: who.picture, alt: 'Your Google profile photo',
      width: 40, height: 40, referrerpolicy: 'no-referrer', onerror: e => e.target.remove() }) : null;
    const named = who.name && who.name !== who.email;
    // Never broken mid-word (Dinis, 13 Dec 2026): the name wraps at spaces only; the email may break only before
    // the @, and each part ends in an ellipsis when it cannot fit. The full value stays in the text and its title.
    const at = String(who.email).lastIndexOf('@');
    const parts = at > 0 ? [who.email.slice(0, at), who.email.slice(at)] : [who.email];
    return box('profile', photo, box('who',
      named && h('p', { class: 'name', title: who.name }, who.name),
      h('p', { class: 'email', title: who.email }, parts.map(part => h('span', {}, part)))));
  }
  function clearVisit() {
    body.reset();
    draftBegun = false;
    deskSlot = null;
    deskState = freshDesk();
    savedPains = {};
    historyReady = false;
    activeDraft = null;
    current = pending = owner = null;
    exists = granted = legacy = false;
    answers = {};
    index = 0;
    rows = olderRows = [];
    selected.clear();
    shares = [];
    events.length = 0;
    recipient = sim?.recipient || '';
    drive = null;
  }
  function confirmEnd() {
    show(-1, 'Session', 'End this visit?', p(live ?
      'This signs you out on this page. Files and shared reports stay in Drive. Anyone using this browser while it is signed in to your Google account could still open your checks, so sign out of Google too on a shared computer.' :
      'This clears the fictional history and reports in this tab.', 'lede'),
    actions(btn('End and clear', async () => {
      if (live) await forgetDevice();
      let failed = false;
      try { await drive?.signOut(); } catch { failed = true; }
      clearVisit();
      if (live) login();
      else if (example) doc.defaultView.location.replace('../visit/');
      else mountVisit(doc, questions, live);
      if (failed) alertUser('Signed out. Clear this site’s browser data to remove anything an earlier version stored.');
    }, 'danger'), alt('Back to visit', questionnaire)));
  }
  function journey(name, detail) {
    return h('li', {}, h('strong', {}, name), h('span', {}, detail));
  }
  function adaptiveStart(entry = '') {
    if (activeDraft?.answers !== answers) {
      const model = adaptiveFactory({doc, h, questions, answers, entry, previous: byVisitDate(rows).at(-1)?.answers,
        change: (q, v) => { answers[q.id] = v; pending = current = null; selected.clear(); },
        fixed: () => run(() => question(0)), sample: () => run(sample), tools: sampleTools() });
      activeDraft = { ...model, answers };
    } else activeDraft.refresh();
    show(0, 'New check  /  short check-in', 'Check in', activeDraft.root);
    closePortrait = activeDraft.dispose;
  }
  // The first screen is a dashboard (Dinis, 13 Dec 2026: "the post login home page should be kinda a dashboard and show
  // starts like the ones we have in the login page"). Its numbers come only from checks this tab has read: the history
  // from Drive once the person opens it (Drive is granted from that click, never at load), or the rehearsal's in-tab
  // checks. Until then it says how to see them and shows no numbers.
  const longDate = s => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  // Where it hurts is cleared after a verified save, not when a check starts, so a rating made on Digital Me before
  // the first question stays with that draft. Ratings left by a draft that was begun and never saved would otherwise
  // carry into the next check and be saved with it (review note, cl-1.google.dev, 13 Dec 2026): any new-check path
  // asks first. draftBegun is true from a check's first question until a verified save, End session or this choice.
  // The choice changes only this tab's memory; nothing is written to Drive.
  function freshStart(go) {
    if (!draftBegun || !body.pains.length) { draftBegun = false; return go(); }
    const areas = [...new Set(body.pains.map(p => body.map?.areas.find(a => a.id === p.area)?.label ?? p.area))];
    show(0, 'New check', 'Keep where it hurts from your last draft?',
      p('Your last draft was not saved. It rated ' + areas.join(', ') + '. Keep these ratings for the new check, or start with none.', 'lede'),
      actions(
        btn('Keep', () => { draftBegun = false; go(); status.textContent = 'Kept where it hurts from your last draft.'; }),
        alt('Start fresh', () => {
          body.reset();
          draftBegun = false;
          go();
          status.textContent = 'Started fresh: where it hurts is clear.';
        })));
  }
  function newCheck(entry = '') {
    if (typeof entry !== 'string') entry = '';
    return freshStart(() => beginCheck(entry));
  }
  function beginCheck(entry) {
    draftBegun = true;
    answers = {};
    pending = current = null;
    selected.clear();
    index = 0;
    // A requested rehearsal view wins even when the body map finished loading first.
    quick = !entry && !!body.quick;
    if (quick) return question(0);
    // In the rehearsal a new check starts with the short check-in; the full form is one click away.
    if (rehearsal && adaptiveFactory) return adaptiveStart(entry);
    question(0);
  }
  function overview() {
    if (rows.length) {
      const first = rows[0], last = rows.at(-1);
      return box('home-dash',
        dashboard(doc, h, rows, false, { deltas: true, title: 'Your results' }),
        h('section', { class: 'dash-side', 'aria-label': 'Your checks' },
          p('Last check', 'eyebrow'),
          h('p', { class: 'dash-date' }, longDate(last.savedAt)),
          h('dl', { class: 'dash-facts' },
            h('dt', {}, 'Checks'), h('dd', {}, String(rows.length)),
            h('dt', {}, 'First check'), h('dd', {}, longDate(first.savedAt)),
            h('dt', {}, 'Kept in'), h('dd', {}, live ? 'Your Google Drive' : 'This tab (simulated)')),
          box('dash-actions', btn('What we know about you', known), alt('Start a new check', newCheck), alt('Open history', history),
            shareOn && alt('Share latest check', () => { current = rows.at(-1); selected.clear(); selectReport(); }))));
    }
    const ghost = ['Sleep', 'Activity', 'Energy'].map(label => h('li', {}, label, h('span', {}, 'No data yet')));
    const locked = live && !granted;
    return box('home-dash empty',
      h('section', { class: 'dash-empty', 'aria-label': 'Your stats' },
        p('Your stats', 'eyebrow'),
        h('h3', {}, locked ? 'Open your history to see your stats' : 'No checks yet'),
        p(locked ? 'Sleep, activity and energy from your saved checks appear here, with a chart over time. They open with the Drive access you gave at sign-in.' :
          live ? 'Save your first check to start your stats.' :
            'Save a check, or add a series of sample checks under Test data, to see your stats here.'),
        h('ul', { class: 'dash-ghost', 'aria-hidden': 'true' }, ghost),
        actions(locked ? btn('Open history', history) : btn('Start a new check', newCheck),
          locked ? alt('Start a new check', newCheck) : null,
          locked && quiet('Inspect stored data', inspect))));
  }
  function trends() {
    if (!rows.length) return null;
    return visitTrends(doc,h,rows,savedPains,(area,kind) => run(() => {
      initialArea = area;
      initialKind = kind;
      start();
    }), { areas: body.map?.areas, questions });
  }
  function mountDesk() {
    if (!deskSlot || !body.map || !useDesk) return;
    const saved = rows.map(row => ({ at:row.savedAt, source:'Visit', pains:savedPains[row.id] || [] }));
    const load = live && !historyReady && alt('Load saved visits', () => connectDrive(async () => {
      await refresh();
      start();
    }));
    const resumeDraft = Object.keys(answers).length > 0 && !rows.some(row => row.id === pending?.id);
    deskSlot.replaceChildren(meDesk(doc,h,{ body, state:deskState, saved, live, load, questions, answers, previous, onQuestion, initialArea, initialKind,
      next:resumeDraft ? alt('Resume check', questionnaire) : alt('Start check', newCheck) }));
    initialArea = initialKind = undefined;
  }
  function start() {
    const slot = box('me-slot');
    show(0, live ? 'Signed in  /  Dashboard' : 'Dashboard', rows.length ? 'Your check-ups at a glance' : 'A check-up you can share',
      rows.length && box('last-check',
        box('last-when', p('Latest check · ' + checkDate(rows.at(-1).savedAt), 'eyebrow'),
          p(checkSummary(previous(),rows.at(-1).locked))),
        actions(btn('Update from last check', usePrevious), alt('Add a new reading', () => review()))),
      slot,
      !rows.length && p('18 questions in 5 sections about sleep, activity and how you feel.' + (live && realData ? '' : ' Use fictional details only.'), 'lede'),
      rehearsal && adaptiveFactory && box('ag-next',
        p('Digital Me · fictional rehearsal', 'eyebrow'),
        p('Compare three sample visits or see how answers change the next question.'),
        actions(btn('Explore Digital Me', () => newCheck('#changes')),
          alt('Graph studio', () => newCheck('#graph')),
          alt('Question map', () => newCheck('#overview')))),
      overview(),
      trends(),
      h('p',{class:'hint'}, h('a',{href:'../how-it-works/#map',target:'_blank',rel:'noopener noreferrer'},'How to read Digital Me ↗'),
        ' · ', h('a',{href:'../visit/#graph',target:'_blank',rel:'noopener noreferrer'},'Explore the fictional question graph ↗')),
      box('dash-tools', alt('Fill with sample answers', sample), sampleTools()),
      !rows.length && h('ol', { class: 'journey' },
        journey('Check in', 'Review your answers and save an encrypted copy.'),
        shareOn && journey('Share a report', 'Choose exactly what the test doctor can read.'),
        shareOn && journey('Check access', 'Review what the reader sees and remove access.')),
      live ? p('Only a confirmed save writes your answers to Drive.', 'note') :
        p('Everything happens in this tab.' + (shareOn ? ' You can inspect the test doctor’s view after sharing.' : ''), 'note'));
    deskSlot = slot;
    mountDesk();
  }
  function sample() {
    current = null;
    selected.clear();
    answers = syntheticUsers(questions, 1, 2026 + rows.length)[0].response.answers;
    pending = null;
    review();
  }
  // ---- Test data panel: sample profiles, past dates and series (logic in sample-profiles.mjs) ----
  // Past dates and series stay in the rehearsal; in Google mode a profile only fills the form and a save is dated now.
  function sampleTools() {
    return samplePanel({ h, button: btn, rehearsal: Boolean(sim), fill: fillProfile, series: sampleSeries });
  }
  function fillProfile(level, ago, unit) {
    current = null;
    selected.clear();
    answers = profileAnswers(questions, level);
    const savedAt = sim && ago ? backdate(new Date(), ago, unit) : null;
    pending = savedAt ? { id: crypto.randomUUID(), savedAt, label: live ? visitLabel : SYNTHETIC_LABEL, answers: { ...answers } } : null;
    review();
    status.textContent = PROFILES[level - 1].label + '. ' + (savedAt ? 'Saving dates this check ' +
      new Date(savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '.' : 'Saving dates this check now.');
  }
  function sampleSeries(options) {
    if (!sim) return;
    return connectDrive(async () => {
      const items = generateSeries(questions, { ...options, now: new Date().toISOString(), seed: 2026 + rows.length });
      lockRows();
      for (const item of items) await drive.save({ ...item, id: crypto.randomUUID() });
      exists = true;
      record('Added ' + items.length + ' fictional sample checks to the rehearsal history.');
      await history();
    });
  }
  // ---- End of test data panel ----
  // Once the answers in hand are saved, the first step is the dashboard again.
  function questionnaire() {
    const saved = pending && rows.some(row => row.id === pending.id);
    if (rehearsal && adaptiveFactory && activeDraft?.answers === answers && !saved) return adaptiveStart();
    if (Object.keys(answers).length && !saved) question(index);
    else start();
  }
  function usePrevious() {
    const last = rows.at(-1);
    if (!last) return review();
    // Reuse answers only on explicit request. Never copy a symptom to a new date.
    const draft = pending && rows.some(row => row.id === pending.id) ? {} : answers;
    answers = { ...last.answers, ...Object.fromEntries(Object.entries(draft).filter(([,v]) => v != null)) };
    draftBegun = true;
    current = pending = null;
    selected.clear();
    review();
    status.textContent = 'Using answers from ' + checkDate(last.savedAt) + ' for blank fields. Check them before saving. Earlier symptom ratings stay on their original dates.';
  }
  function singleQuestion(id) {
    const group = groups.findIndex(g => g.questions.some(q => q.id === id));
    if (group < 0) return;
    if (pending && rows.some(row => row.id === pending.id)) answers = {};
    current = pending = null;
    selected.clear();
    quick = false;
    draftBegun = true;
    question(group,id);
  }
  function question(i,only) {
    index = i;
    const list = quick && body.quick ? quickGroups() : groups;
    const group = list[i] || groups[0];
    const visible = only ? group.questions.filter(q => q.id === only) : group.questions;
    const last = rows.at(-1);
    const prior = q => last?.answers[q.id] == null ? null :
      p('Last saved · ' + formatValue(q,last.answers[q.id]) + ' · ' + checkDate(last.savedAt),'prior-answer');
    const change = (q, value) => {
      answers[q.id] = value;
      pending = null;
      current = null;
      selected.clear();
    };
    const control = q => {
      if (q.type === 'number') return h('label', { class: 'q' }, q.text,
        h('span', { class: 'hint' }, rangeHint(q)),
        input('number', { min: q.min, max: q.max, step: q.step, name: q.id, value: answers[q.id] ?? '',
          oninput: e => change(q, e.target.value === '' ? undefined : Number(e.target.value)) }));
      const choices = q.type === 'scale' ? Array.from({ length: q.max - q.min + 1 }, (_, n) => {
        const value = q.min + n;
        return { value, label: String(value) };
      }) : q.type === 'choice' ? q.options : [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];
      return h('fieldset', { class: 'q' }, h('legend', {}, q.text),
        q.labels && p('1 = ' + q.labels.min + ' · ' + q.max + ' = ' + q.labels.max, 'hint'),
        box('choices', choices.map(o => h('label', {}, input('radio', {
          name: q.id, value: o.value + '', checked: answers[q.id] === o.value, onchange: () => change(q, o.value),
        }), h('span', {}, o.label)))));
    };
    const asked = q => {
      const reason = list !== groups && body.reason(q.id);
      if (!reason) return null;
      const link = q.id === 'energy' ? 'This template links the area to daily energy without assuming a cause.' :
        'This template links the question to that area.';
      return p('Your rating for ' + reason + ' added this question. ' + link, 'note asked');
    };
    const count = quickCount();
    if (only) {
      const q = visible[0];
      return show(0, 'Section · ' + group.name, last?.answers[only] != null ? 'Update an answer' : 'Add an answer',
        prior(q), control(q), actions(btn('Review draft', () => {
          const issue = validateAnswers([q], { [only]:answers[only] }).errors[0];
          if (issue) return alertUser(issue.message);
          review();
        }), alt('Back to Digital Me', start)));
    }
    show(0, 'Section ' + (i + 1) + ' of ' + list.length + (list === groups ? '' : '  /  Quick check (' + count + ' questions)'), group.name,
      h('progress', { max: list.length, value: i + 1, 'aria-label': 'Questionnaire progress' }),
      body.quick && (list === groups ? quiet('Quick check (' + count + ' questions)', () => { quick = true; question(0); }) :
        quiet('All 18 questions', () => { quick = false; question(0); })),
      group.questions.flatMap(q => [asked(q), prior(q), control(q)]),
      actions(alt('Back', () => i ? question(i - 1) : start()), btn(i + 1 === list.length ? 'Review answers' : 'Continue', () => {
        const issue = validateAnswers(group.questions, answers).errors[0];
        if (issue) return alertUser(group.questions.find(q => q.id === issue.id).text + ' ' + issue.message);
        if (i + 1 === list.length && list !== groups) quickDone();
        else if (i + 1 === list.length) review();
        else question(i + 1);
      })),
      // R10-08: the short check-in is another way through the same check, not a way out of it. It sits below the
      // questions and their Continue, and says "Back to" only when the patient came from it.
      rehearsal && adaptiveFactory && quiet(activeDraft?.answers === answers ? 'Back to adaptive check-in' :
        'Try the adaptive check-in instead', adaptiveStart));
    if (list !== groups) onQuick = 'question';
  }
  // The end of the quick check: the body map beside it shows the result; saving takes the other questions too.
  function quickDone() {
    const left = questions.filter(q => answers[q.id] === undefined);
    if (!left.length) { quick = false; return review(); }
    const count = quickCount(), extra = body.added.length;
    show(0, 'Quick check  /  ' + count + ' of ' + count, 'Your quick check',
      p('You answered the 8 questions that between them reach every area of your body map' +
        (extra ? ', and ' + extra + ' about where it hurts' : '') + '. The map shows the result: an illustration, not a diagnosis.', 'lede'),
      p('To save this check, answer the other ' + left.length + ': a saved check keeps all 18 answers together.', 'note'),
      actions(btn('Answer the other ' + left.length, () => {
        quick = false;
        question(groups.findIndex(g => g.questions.some(q => answers[q.id] === undefined)));
      }), alt('Back', () => question(quickGroups().length - 1))));
    onQuick = 'done';
  }
  function details(item, editable) {
    return box('sections', groups.map((g, i) => box('section',
      box('row', title(g.name), editable && quiet('Edit ' + g.name, () => { quick = false; question(i); })),
      g.questions.map(q => box('answer', h('span', {}, q.text), h('strong', {}, formatValue(q, item.answers[q.id])))))));
  }
  function digitalAction(tab, source, back) {
    if (!digitalMe || !source.length) return null;
    async function pick() {
      const { reflection } = await import('./reflection.mjs');
      const { selection, project, portrait } = await import('./digital-me.mjs');
      const visits = source.map((row, i) => ({
        label: row.savedAt ? 'Check ' + (i + 1) + ' · ' + checkDate(row.savedAt) : 'Current answers',
        answers: row.answers,
      }));
      // Straight to the viewer with every visit and question; "Change selection" opens the picker as it stands.
      const view = rows => {
        const snapshot = project(questions, rows);
        const { view: frame, dispose } = portrait(doc, snapshot);
        show(tab, 'Local rehearsal', 'Digital Me',
          actions(alt('Change selection', () => { show(tab, 'Local rehearsal', 'Digital Me', panel); panel.edit(); }),
            quiet('Close Digital Me', back)), frame,
          p('The figure groups your selected answers by topic. It does not assess your health.', 'hint'),
          reflection(h, snapshot));
        closePortrait = dispose;
      };
      const panel = selection(doc, questions, visits, rows => run(() => view(rows)), () => run(back));
      view(panel.selections());
    }
    return alt('Digital Me', pick);
  }
  function draftRatings() {
    return body.pains.length > 0 && box('review-ratings', title('New body ratings'),
          body.pains.map(e => p((body.map?.areas.find(a=>a.id===e.area)?.label || e.area) + ' · ' +
            ({pain:'Pain',stiff:'Stiffness',weak:'Weakness'}[e.kind]) + ' · ' + e.level + '/10')));
  }
  function review() {
    const issue = validateAnswers(questions, answers).errors[0];
    if (issue) {
      const missing = new Set(validateAnswers(questions, answers).errors.map(e => e.id));
      const last = rows.at(-1);
      const answer = q => box('answer review-entry', h('div', {}, q.text,
        last?.answers[q.id] != null && p('Last saved · ' + formatValue(q, last.answers[q.id]), 'hint')),
        h('strong', {}, missing.has(q.id) ? (answers[q.id] == null ? 'Unanswered' : 'Check value') : formatValue(q,answers[q.id])),
        quiet(missing.has(q.id) ? 'Answer' : 'Edit', () => singleQuestion(q.id)));
      show(1, 'Draft · ' + (questions.length - missing.size) + ' of ' + questions.length, 'Review your check',
        p('You can review or change any answer now. All ' + questions.length + ' are needed to save a new check.', 'lede'),
        last && p('Previous answers are from ' + checkDate(last.savedAt) + '. Your new ratings stay separate.', 'note'),
        actions(last && btn('Update from last check', usePrevious),
          alt('Next unanswered question', () => singleQuestion(issue.id)), alt('Digital Me dashboard', start)),
        draftRatings(),
        title('Still to answer · ' + missing.size), questions.filter(q=>missing.has(q.id)).map(answer),
        missing.size < questions.length && title('Answered'), questions.filter(q=>!missing.has(q.id)).map(answer));
      return;
    }
    const saved = pending && rows.find(row => row.id === pending.id);
    if (saved) return savedCheck(saved);
    show(1, 'Completed  /  18 of 18', 'Review your check',
      draftRatings(),
      digitalAction(1, [{ answers }], review),
      p('Check each answer before saving. All 18 values will be encrypted in ' +
        (live ? 'your private Google spreadsheet.' : 'a simulated spreadsheet in this tab.') + ' Sharing comes later.', 'lede'),
      actions(btn('Save encrypted check', save), alt('Edit answers', () => { quick = false; question(0); })),
      details({ answers }, true), actions(btn('Save encrypted check', save)));
  }

  function onOrigin() {
    if (live && doc.location.origin !== liveOrigin) {
      alertUser('Google testing is available only at ' + liveOrigin + '. Use the rehearsal here.');
      return false;
    }
    return true;
  }
  // A refresh or a later visit in this browser (Dinis, 13 Dec 2026: "when I refresh the page/site it should remember
  // me"; then, after cl-1.google.dev's review found that browsers block a sign-in pop-up opened without a click:
  // "Both: button now, silent later"). While device.mjs holds the sign-in flag (a time only, removed at End session,
  // an account change or seven idle days), the entry offers one "Continue as before" button: the click signs in as
  // usual, and for one consented account Google's pop-up closes by itself. No token is asked for at page load; with
  // the flag only, resume() below first asks Google without a pop-up who is signed in.
  function login(blocked = false) {
    layout?.classList.add('welcome');
    steps.replaceChildren();
    session.replaceChildren();
    const returning = live && doc.location.origin === liveOrigin && signInRemembered();
    // The product tour lives on the home page. Only ask for the tap that opens
    // Google's window. After a blocked attempt, the one retry is in #status.
    screen.replaceChildren(box('account-entry',
      p('Personal health check', 'eyebrow'),
      h('h2', {}, 'Open Digital Me'),
      returning && p('You signed in on this browser before. Choose your Google account to continue.'),
      p('Google confirms who you are and asks for access to the files this site creates in Drive and its app data.' +
        (realData ? '' : ' Use fictional answers only.')),
      actions(!blocked && btn(returning ? 'Continue as before' : 'Sign in with Google', signIn, 'primary google-login'),
        h('a', { href: '../visit/?example=sam' }, 'Use sample data')),
      p((getConfig().staySignedIn === true ? 'This tab can stay signed in across reloads. ' : '') +
        'On a shared or public computer, end your session and sign out of Google when you finish: anyone using this browser while signed in to your Google account could open your answers.', 'fine'),
      h('a', { href: '../how-it-works/' }, 'How Google Drive stores your checks')));
  }
  // The silent part ("Both: button now, silent later"; G17 v0.6.0 identity). At page load, and only while the sign-in
  // flag is present (a first-time visitor's page asks Google for nothing), ask Google without a pop-up window who is
  // signed in. Google may show its own One Tap card or "Continue as" prompt on the page. On success the person is
  // shown signed in, with no Drive access: Drive still comes from a click, and its account must be the same person.
  // On a refusal or a timeout nothing changes: the Continue as before button stays.
  // Before it, a reload in the same tab (Dinis, 13 Dec 2026: sign in once; a refresh in the same tab must not need a
  // tap; config.staySignedIn, G17 v0.9.0 persist 'tab'): drive.resume() takes back the sign-in this tab kept, with no
  // pop-up and no click. It asks Google nothing when this tab kept nothing. On success the person is signed in as
  // after Sign in, with Drive (the token kept it), and their data opens at once; otherwise the steps below run as before.
  let resumed = false;
  const liveDrive = () => createDriveStore({ questions, clientId, ...liveStoreOptions, staySignedIn: true });
  function resume() {
    login();
    if (resumed || !live || doc.location.origin !== liveOrigin) return;
    resumed = true;
    return run(async () => {
      drive = liveDrive();
      stage('Checking for a session in this tab…');
      const back = await drive.resume();
      if (back) {
        owner = back;
        rememberSignIn();
        record('Signed in again from this tab, without a pop-up.');
        if (!drive.driveGranted) return start();
        return openAccount();
      }
      if (!signInRemembered()) { drive = null; return; }
      try {
        stage('Checking your Google account…', 'Choose an account if Google asks. If you skip the prompt, you can sign in here.');
        owner = await drive.autoSignIn();
      } catch {
        clearVisit();
        return;
      }
      rememberSignIn();
      record('Google confirmed who is signed in, without a pop-up. No Drive data requested.');
      start();
    });
  }
  // One consent (Dinis, 13 Dec 2026: "let's just ask what is needed once"): who you are and Drive access together, so
  // the first Drive action (Save, History or Advanced) opens no second pop-up. If Drive is unticked on Google's screen,
  // a clear message and Grant Drive access, the only case where a second consent appears.
  // Safari opens Google's window only from the tap itself: nothing is awaited between the click and drive.signIn(),
  // which asks for the token before its first await. GIS is loaded at page load (visit-page.mjs).
  async function signIn() {
    if (!onOrigin()) return;
    drive = liveDrive();
    stage('Waiting for Google…', 'Continue in the Google window or close it to cancel.');
    try {
      owner = await drive.signIn();
    } catch (error) {
      clearVisit();
      if (error?.code === 'drive_declined') driveDeclined(); else login(error?.code === 'popup_blocked');
      if (error?.code === 'popup_blocked') error.retry = signIn;
      throw error;
    }
    rememberSignIn();
    record('Google sign-in confirmed, with Drive access.');
    // One consent gave Drive too, so the person's data opens at once (Dinis, 13 Dec 2026: "after login ... I should see
    // my page. I should see my data"): no second tap, no Google window (the token is already held).
    return openAccount();
  }
  // A failed first read is not a failed login. Keep this account and retry only
  // the read. Expired and mismatched accounts still go through run() above.
  async function openAccount() {
    try {
      await connectDrive(refresh);
    } catch (error) {
      if (error?.code === 'popup_blocked') error.retry = openAccount;
      screen.replaceChildren(box('account-entry',
        p('Signed in', 'eyebrow'),
        h('h2', {}, 'Your checks could not open'),
        actions(error?.code !== 'popup_blocked' && btn('Retry opening checks', openAccount),
          alt('End session', confirmEnd))));
      throw error;
    }
    return openPage(pages.initial());
  }
  function driveDeclined() {
    layout?.classList.add('welcome');
    steps.replaceChildren();
    session.replaceChildren();
    screen.replaceChildren(box('account-entry',
      h('h2', {}, 'Drive access is needed'),
      p('You signed in without allowing Drive. Your checks are saved, encrypted, in a spreadsheet this site creates in your Drive, with its key in the app data folder. Allow both Drive permissions to continue.', 'lede'),
      actions(btn('Grant Drive access', signIn, 'primary google-login'), alt('Back', login))));
  }
  function sheetActions(snapshot) {
    if (!live || !snapshot.sheetId) return [];
    return [alt('Format Google Sheet', async () => {
      await drive.formatSheet();
      alertUser('Formatting applied. Your saved values are unchanged.');
    }), p('Formatting updates the header notes, colours, widths and alignment in Google Sheets.', 'hint')];
  }
  async function inspect() {
    if (!granted) return connectDrive(inspect);
    const snapshot = await drive.inspectStorage();
    record('Read the sheet reference and key file status. Found ' + snapshot.rows.length + ' saved checks. No changes made.');
    show(4, 'My data', 'How your data is stored',
      p(live ? 'Inspect your Google sheet and the fields this template can read. Viewing the table leaves your files unchanged.' :
        'Explore a simulated spreadsheet. Reloading clears your changes.', 'lede'),
      h('details', { class:'record-guide' }, h('summary', {}, 'How do the checks, ratings and reports fit together?'),
        p('A saved check is a row of answers. Body ratings are stored separately and linked by check ID. The map uses rules to illustrate answers, without diagnosing a condition.'),
        p('Google confirms your identity. With Drive permission, this template reads its own sheet and a key in app data. A report is a separate readable copy. Check which earlier answers and symptoms are included before sharing.'),
        h('a',{href:'../how-it-works/'},'How Google sign-in and storage work'), ' · ',
        h('a',{href:'../privacy/'},'Privacy and access')),
      actions(alt('Refresh stored data', inspect), btn('Open history', history),
        removeOlderButton()),
      renderInspector(doc, snapshot, { questions, responses: rows, live, events }),
      ...sheetActions(snapshot));
  }
  async function connectDrive(next) {
    if (granted) return next();
    if (sim) {
      drive = createDriveStore({ clientId: sim.driveClientId, env: sim.driveEnv, questions });
      owner = await drive.signIn();
      ({ exists } = await drive.grantDrive());
      granted = true;
      record('Started an in-memory rehearsal. No connection to Google.');
      return next();
    }
    if (!owner || !drive) return login();
    stage('Connecting to Google Drive…', drive.driveGranted ? 'Looking for your saved checks.' : 'Confirm access in the Google window if asked.');
    // From the click, with nothing awaited before it (Safari): grantDrive() asks for the token first when none is held.
    try {
      ({ exists, legacy } = await drive.grantDrive());
    } catch (error) {
      if (error?.code === 'popup_blocked') error.retry = () => connectDrive(next);
      throw error;
    }
    granted = true;
    record(exists ? 'Connected Drive. Found your saved checks.' : 'Connected Drive. No saved checks yet.');
    return next();
  }
  // Older accounts only: checks saved with a passphrase before it was removed, which nothing here can open (Dinis,
  // 13 Dec 2026: "Please remove those old checks with pass phrase"). Shown only while older rows or the wrapped key exist.
  function removeOlderButton() {
    return (legacy || olderRows.length > 0) && btn('Remove older checks', confirmRemoveOlder, 'danger');
  }
  async function confirmRemoveOlder() {
    await refresh(); // count from the sheet as it is now
    const n = olderRows.length;
    const confirm = input('checkbox');
    show(2, 'Older checks', 'Remove older checks?',
      p(owner?.email),
      p('Remove ' + n + ' older ' + (n === 1 ? 'check' : 'checks') + ' saved with a passphrase? They cannot be opened without it. ' +
        'This deletes those rows from your ' + PRODUCT + ' spreadsheet and the old passphrase key from your Drive app data. ' +
        'Your newer checks are not touched. This cannot be undone here. ' +
        'For a time, deleted rows can be restored from the spreadsheet\'s version history in Google Sheets (File, Version history), but they will stay locked: the old key is removed with them.', 'lede'),
      tick(confirm, 'I understand these older checks will be deleted for good.'),
      actions(btn('Remove older checks', async () => {
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        lockRows();
        const { removed, rows: after } = await drive.removeOlder();
        setRows(after);
        savedPains = rows.length && drive.pains ? await drive.pains() : {};
        historyReady = true;
        legacy = false;
        record('Removed ' + removed + ' older ' + (removed === 1 ? 'check' : 'checks') + ' and the old passphrase key, then read back the rest.');
        return displayHistory();
      }, 'danger'), alt('Cancel', history)));
  }
  // Delete whole checks the person chooses (Dinis, 13 Dec 2026), for example earlier test checks once real ones exist.
  // Their entries for where it hurts go with them; every other check is read back unchanged (drive.removeChecks).
  async function chooseDelete() {
    await refresh();
    const boxes = rows.slice().reverse().map(r => [r, input('checkbox', { 'aria-label': 'Delete the check of ' + checkDate(r.savedAt) })]);
    const confirm = input('checkbox');
    show(2, 'Delete checks', 'Which checks should go?',
      p('Tick the checks to delete. They are removed from your ' + PRODUCT + ' spreadsheet' + (live ? ' in Drive' : ' (simulated)') +
        ', with their entries for where it hurts. Your other checks are not touched.', 'lede'),
      boxes.map(([r, box]) => h('label', { class: 'tick row' }, box, when(r.savedAt, checkSummary(r.answers, r.locked)))),
      tick(confirm, 'I understand the ticked checks will be deleted. Google Sheets keeps a version history for a time (File, Version history).'),
      actions(btn('Delete ticked checks', async () => {
        const ids = boxes.filter(([, box]) => box.checked).map(([r]) => r.id);
        if (!ids.length) return alertUser('Tick at least one check to delete.');
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        lockRows();
        const { removed, rows: after } = await drive.removeChecks(ids);
        setRows(after);
        savedPains = rows.length && drive.pains ? await drive.pains() : {};
        historyReady = true;
        record('Deleted ' + removed + ' ' + (removed === 1 ? 'check' : 'checks') + ' and their entries for where it hurts, then read back the rest.');
        return displayHistory();
      }, 'danger'), alt('Cancel', history)));
  }
  // "What we know about you" (Dinis, 13 Dec 2026, plan item B4): after sign-in the person sees their data at once,
  // the latest value of every answer with its date and what it was before, and can change one value without answering
  // everything again. A change saves a new check that keeps every other latest value: the value holds until the person
  // changes it (the delta). Data points as their own store come later (plan item B3).
  async function known() {
    if (!granted) return connectDrive(known);
    if (!rows.length) await refresh();
    if (!rows.length) return start();
    const latest = rows.at(-1);
    const since = q => {
      const v = latest.answers[q.id];
      for (let i = rows.length - 2; i >= 0; i--) {
        const before = rows[i].answers[q.id];
        if (before !== v) return 'was ' + formatValue(q, before) + ' on ' + checkDate(rows[i].savedAt);
      }
      return rows.length > 1 ? 'the same in all ' + rows.length + ' checks' : 'from your one check';
    };
    show(1, live ? 'Signed in  /  Your data' : 'Your data', 'What we know about you',
      p('The latest value of each answer, from ' + rows.length + ' saved ' + (rows.length === 1 ? 'check' : 'checks') + ', the last on ' +
        longDate(latest.savedAt) + '. Change any one value: the others stay as they are.', 'lede'),
      actions(btn('Start a new check', newCheck), alt('Open history', history)),
      groups.map(g => h('section', { class: 'known', 'aria-label': g.name },
        title(g.name),
        h('dl', { class: 'known-list' }, g.questions.map(q => [
          h('dt', {}, q.text),
          h('dd', {}, h('div', {}, h('strong', {}, formatValue(q, latest.answers[q.id])), ' ', h('span', { class: 'hint' }, since(q))),
            changeButton(q))])))));
    bodyFrom(latest, 'From your latest values, ' + checkDate(latest.savedAt) + '.');
  }
  // Each Change names its answer for a screen reader's list of buttons; the visible word stays short.
  function changeButton(q) {
    const b = quiet('Change', () => changeOne(q));
    b.setAttribute('aria-label', 'Change: ' + q.text);
    return b;
  }
  function changeOne(q) {
    const latest = rows.at(-1);
    let value = latest.answers[q.id];
    const pick = v => { value = v; };
    const control = q.type === 'number'
      ? h('label', { class: 'q' }, q.text, h('span', { class: 'hint' }, rangeHint(q)),
        input('number', { min: q.min, max: q.max, step: q.step, name: q.id, value: value ?? '',
          oninput: e => pick(e.target.value === '' ? undefined : Number(e.target.value)) }))
      : h('fieldset', { class: 'q' }, h('legend', {}, q.text),
        q.labels && p(q.min + ' = ' + q.labels.min + ' · ' + q.max + ' = ' + q.labels.max, 'hint'),
        box('choices', (q.type === 'scale' ? Array.from({ length: q.max - q.min + 1 }, (_, n) => ({ value: q.min + n, label: String(q.min + n) }))
          : q.type === 'choice' ? q.options : [{ value: true, label: 'Yes' }, { value: false, label: 'No' }])
          .map(o => h('label', {}, input('radio', { name: q.id, value: o.value + '', checked: value === o.value, onchange: () => pick(o.value) }),
            h('span', {}, o.label)))));
    show(1, 'Your data  /  Change one value', q.section,
      p('Now: ' + formatValue(q, latest.answers[q.id]) + ', from ' + longDate(latest.savedAt) + '. Saving keeps every other value as it is.', 'lede'),
      control,
      actions(btn('Save this change', () => saveOne(q, value)), alt('Cancel', known)));
  }
  async function saveOne(q, value) {
    const latest = rows.at(-1);
    if (value === latest.answers[q.id]) return alertUser('That is the value already saved. Choose a different one, or Cancel.');
    const next = { ...latest.answers, [q.id]: value };
    const check = validateAnswers([q], { [q.id]: value });
    if (!check.ok) return alertUser('Please give a value ' + rangeHint(q) + '.');
    const item = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: live ? visitLabel : SYNTHETIC_LABEL, answers: next };
    lockRows();
    await drive.save(item);
    await refresh();
    const stored = rows.find(r => r.id === item.id);
    if (!stored || questions.some(x => stored.answers[x.id] !== next[x.id])) return alertUser('Could not verify the change. Open history before trying again.');
    record('Saved one change (' + q.id + ') as a new check that keeps your other latest values, and read it back.');
    status.textContent = 'Saved: ' + q.text + ' ' + formatValue(q, value) + '.';
    return known();
  }
  function lockRows() {
    historyReady = false;
    rows = olderRows = [];
    savedPains = {};
    current = null;
    selected.clear();
  }
  async function refresh() {
    lockRows();
    if (live) stage('Opening saved checks…', 'Reading and decrypting your answers in this tab.');
    setRows(await drive.history());
    record('Read ' + rows.length + ' saved checks for this account.' + (olderRows.length ? ' ' + olderRows.length + ' older checks are locked (older format).' : ''));
    if (live && rows.length && drive.pains) stage('Loading body map entries…', 'Matching past ratings to saved checks.');
    savedPains = rows.length && drive.pains ? await drive.pains() : {};
    historyReady = true;
  }
  function setRows(all) {
    rows = byVisitDate(all.filter(r => !r.older));
    olderRows = byVisitDate(all.filter(r => r.older));
  }
  // After a verified save: write the draft's entries for where it hurts to the pains spreadsheet (pain-store.mjs),
  // read them back, and keep them for the body map. None entered: nothing is written.
  async function savePainsFor(item) {
    if (!body.pains.length || !drive.savePains) return;
    const kinds = body.map ? Object.fromEntries(body.map.areas.map(a => [a.id, kindsFor(body.map, a.id)])) : null;
    const result = await drive.savePains({ checkId: item.id, savedAt: item.savedAt, pains: body.pains, areaIds: body.areaIds, kinds });
    savedPains = { ...savedPains, [item.id]: result.pains };
    if (result.created) record('Saved ' + result.created + ' encrypted entries for where it hurts, and read them back.');
  }
  async function save() {
    if (!granted) return connectDrive(save);
    pending ||= { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: live ? visitLabel : SYNTHETIC_LABEL, answers: { ...answers } };
    lockRows();
    const result = await drive.save(pending);
    record(result.created ? 'Appended one row with all 18 answers encrypted.' : 'Matched an existing check. No duplicate row added.');
    exists = true;
    await refresh();
    const stored = rows.find(r => r.id === pending.id);
    if (!stored || questions.some(q => stored.answers[q.id] !== pending.answers[q.id])) {
      return alertUser('Could not verify the saved check. Open history before trying again.');
    }
    record('Verified all 18 answers by reading back the saved row.');
    await savePainsFor(stored);
    // Replace the exact tab observation with its verified visit. An earlier equal score is a distinct entry.
    if (savedPains[stored.id]) deskState.log = deskState.log.filter(row => !body.pains.includes(row.pains[0]));
    body.reset();
    // A new rating after a verified save must open a new draft on Review.
    // Keep the verified row as the explicit report source until a new draft starts.
    draftBegun = quick = false;
    pending = activeDraft = null;
    answers = {};
    index = 0;
    savedCheck(stored);
  }
  function savedCheck(item) {
    current = item;
    selected.clear();
    show(2, 'Encrypted history', 'Your saved check',
      p('Read back all ' + questions.length + ' answers from ' + (live ? 'Drive.' : 'the simulated Drive.') + (shareOn ? ' Sharing a report leaves the source spreadsheet unchanged.' : ''), 'lede'),
      useDesk && body.map && alt('Open body timeline', start),
      digitalAction(2, [item], () => savedCheck(item)),
      p('Saved · ' + checkDate(item.savedAt)),
      actions(shareOn ? btn('Choose answers to share', selectReport) : btn('See how it is saved', inspect), shareOn && alt('See how it is saved', inspect), quiet('All checks', history)),
      details(item, false), p('A download contains readable answers. Keep the file private.', 'warning'),
      actions(alt('Download JSON', () => download(doc, 'test-check.json', toJSON(questions, [item]), 'application/json'))));
    bodyFrom(item, 'From this saved check, ' + checkDate(item.savedAt) + '.');
  }
  async function history() {
    if (!granted) return connectDrive(history);
    // A write invalidates the in-tab snapshot, including when the reply was lost.
    if (!historyReady) await refresh();
    if (rows.length || olderRows.length) exists = true;
    displayHistory();
  }
  // A History row: the date, then a one-line summary of sleep, activity and energy (R5-05).
  function when(savedAt, summary) {
    return h('div', { class: 'when' }, p(checkDate(savedAt)), p(summary, 'summary'));
  }
  function displayHistory() {
    show(2, 'Private history', 'Your checks',
      useDesk && body.map && alt('Open body timeline', start),
      digitalAction(2, rows, displayHistory),
      p(rows.length ? (shareOn ? 'Open a check to view it or share selected answers.' : 'Open a check to view it.') : olderRows.length ? 'No new checks saved yet.' : 'No checks saved yet.', 'lede'),
      rows.length > 0 && dashboard(doc,h,rows),
      trends(),
      actions(alt('Refresh history', async () => { await refresh(); displayHistory(); }), alt('View spreadsheet', inspect)),
      rows.slice().reverse().map((r, i) => box('row', when(r.savedAt, checkSummary(r.answers, r.locked)),
        alt('Open check ' + (rows.length - i), () => savedCheck(r)))),
      olderRows.slice().reverse().map(r => box('row', when(r.savedAt, 'Locked (older format)'))),
      actions(btn('New check', () => freshStart(() => { answers = {}; pending = current = null; selected.clear(); index = 0; start(); })),
        Object.keys(answers).length ? alt('Review current answers', review) : alt('Fill with sample answers', sample)),
      removeOlderButton() && actions(removeOlderButton()),
      rows.length > 0 && actions(alt('Delete checks', chooseDelete)));
    if (rows.length) bodyFrom(rows.at(-1), 'From your latest saved check, ' + checkDate(rows.at(-1).savedAt) + '.');
  }

  function sharing() {
    if (!shareOn) return displayHistory();
    if (shares.length) return manageShares();
    if (!current && granted && !historyReady) return refresh().then(selectReport);
    return selectReport();
  }
  function selectReport() {
    if (!current) {
      show(3, 'Reports', 'Choose a saved check',
        p(rows.length ? 'Choose a check to preview. Nothing is shared until you confirm access.' :
          'Save a check or open one from history to select answers for a separate report.'),
        rows.slice().reverse().map((r,i) => box('row', when(r.savedAt,checkSummary(r.answers,r.locked)),
          btn('Choose check ' + (rows.length-i), () => { current = r; selected.clear(); selectReport(); }))),
        actions(alt('Open history', history), alt('Review answers', review)));
      return;
    }
    const to = input('email', { value: recipient, readonly: !live, id: 'report-to', 'aria-describedby': 'report-problem',
      oninput: e => { recipient = e.target.value.trim(); problem.hidden = true; to.removeAttribute?.('aria-invalid'); } });
    // Why Preview report did nothing, beside the button that was pressed (R8-09): the address field is above 18
    // answers, out of sight on a phone, and the status line is at the top of the page.
    const problem = h('p', { id: 'report-problem', class: 'note report-problem', role: 'alert', hidden: true });
    reportProblem = (text, field) => {
      problem.textContent = text;
      problem.hidden = false;
      if (field) { to.setAttribute('aria-invalid', 'true'); to.focus?.(); }
    };
    show(3, 'Report  /  1 of 2', 'What can the reader see?',
      p('Choose which questions to share, in a separate readable file. The preview also includes earlier answers to those questions and any entries for where it hurts from this check, by default. Untick either option there to leave it out.', 'lede'),
      p('Saved · ' + checkDate(current.savedAt)),
      rows.length > 1 && quiet('Choose another check', () => { current = null; selected.clear(); selectReport(); }),
      field('Test doctor’s Google account email address', to),
      groups.map(g => box('section', title(g.name),
        g.questions.map(q => tick(input('checkbox', { name: q.id, checked: selected.has(q.id),
          onchange: e => e.target.checked ? selected.add(q.id) : selected.delete(q.id) }),
        q.text + '  ' + formatValue(q, current.answers[q.id]))))),
      problem,
      actions(btn('Preview report', preview), alt('Clear selection', () => { selected.clear(); selectReport(); })));
  }
  // The review screen. The two ticks (both on by default) rebuild the link and the text at once, so what is shown is
  // what is shared: the report, and in plain words what its encoded link carries (review M1, informed consent).
  // R9-01: a tick updates the report, its link and the words in place, so keyboard focus stays on the tick; each
  // change still clears the confirmation tick. R9-02: "Include where it hurts" is offered only when this check has
  // an entry for where it hurts (pains travel with the current check only), so the line then says "nothing about
  // where it hurts" without a tick that has nothing to include.
  function preview() {
    const include = { earlier: true, pains: true };
    let text, target, payload;
    const build = choice => {
      const data = buildPayload(questions, rows, current, selected, savedPains, choice);
      return [data, reportText(questions, current, selected, doctorLink(data))];
    };
    try {
      try { target = recipientEmail(recipient); } catch (err) {
        reportProblem?.(err.message === 'Enter one test email address.' ?
          'Enter the test doctor’s email address above, then press Preview report again.' : err.message, true);
        throw err;
      }
      [payload, text] = build(include);
    } catch (err) {
      if (!target) return alertUser(err.message);
      reportProblem?.(err.message);
      return alertUser(err.message);
    }
    const report = pre(text), words = p(describePayload(payload), 'note');
    const confirm = input('checkbox');
    const hasPains = (savedPains[current.id] ?? []).some(e => KINDS.includes(e?.kind));
    const option = (key, label) => tick(input('checkbox', { checked: true, onchange: e => {
      const choice = { ...include, [key]: e.target.checked };
      try { [payload, text] = build(choice); } catch (err) {
        e.target.checked = !e.target.checked;
        return alertUser(err.message);
      }
      Object.assign(include, choice);
      report.textContent = text;
      words.textContent = describePayload(payload);
      confirm.checked = false;
    } }), label);
    show(3, 'Report  /  2 of 2', 'Review the exact report',
      p('Reader · ' + target, 'note'), report, words,
      option('earlier', 'Include earlier checks'), hasPains && option('pains', 'Include where it hurts'),
      p('This creates a readable Drive file. The reader can copy it. No email will be sent.', 'warning'),
      tick(confirm, 'I control this test address and these answers are fictional.'),
      actions(btn('Grant read access', async () => {
        if (!confirm.checked) return alertUser('Confirm the test address and fictional answers first.');
        confirm.checked = false;
        const shared = await drive.shareSnapshot({ recipient: target, text });
        record('Created a separate readable report and granted one account access.');
        shares.unshift({ ...shared, text, recipient: target });
        selected.clear();
        manageShares();
      }), alt('Edit selection', selectReport)));
  }
  // The rehearsal's reader copy: what the report's link carries, decoded from the copy itself.
  function linkWords(copy) {
    const raw = fromHash(copy.slice(copy.indexOf('#d=')).split('\n')[0]);
    if (!raw) return null;
    try { return describePayload(decodePayload(raw, questions, AREA_MAP)); } catch { return null; }
  }
  function manageShares() {
    show(3, 'Reports  /  This session', 'Reader access',
      p('Removing access cannot recall copies. ' + (live ? 'After leaving this tab, manage access in Drive.' : 'You can inspect the simulated reader’s view below.'), 'lede'),
      shares.map((share, i) => box('panel', title('Report ' + (shares.length - i) + ' · ' + share.recipient),
        p(share.revoked ? 'Access removed' : 'Can read · separate report'),
        live ? driveLink(share.webViewLink) : pre(sim.readerCopy(share.fileId) ?? 'The reader can no longer open the report.'),
        !live && !share.revoked && sim.readerCopy(share.fileId)?.includes(doctorUrl()) && p(linkWords(sim.readerCopy(share.fileId)) ?? '', 'note'),
        // The rehearsal opens the doctor view on this site, with the same #d= payload as the report's link.
        !live && !share.revoked && share.text.includes(doctorUrl()) && actions(alt('Open the doctor view', () =>
          doc.defaultView.open(new URL('../doctor/' + share.text.slice(share.text.indexOf('#d=')).split('\n')[0], doc.location.href).href, '_blank', 'noopener'))),
        live && !share.revoked && field('Restricted link for this reader', input('text', { readonly: true, value: share.webViewLink })),
        !share.revoked && actions(live && btn('Copy report link', async () => {
          try {
            await doc.defaultView.navigator.clipboard.writeText(share.webViewLink);
            alertUser('Copied the restricted report link. Give it only to your test reader.');
          } catch { alertUser('Select and copy the restricted link shown under the reader’s address.'); }
          }),
          btn('Revoke access', async () => {
            await drive.revokeShare(share);
            record('Removed the reader’s access to a report.');
            share.revoked = true;
            manageShares();
          }, 'danger')))),
      actions(alt('New report', selectReport), alt('Open history', history)));
  }

  if (rehearsal) return import('./adaptive.mjs').then(({ adaptive }) => {
    adaptiveFactory = adaptive;
    const entry = doc.location.hash;
    if (['#graph', '#overview', '#changes', '#decisions', '#check-in'].includes(entry)) return newCheck(entry);
    return openPage(pages.initial());
  }).catch(() => {
    adaptiveFactory = null;
    start();
    status.textContent = 'The adaptive preview could not open. Use the full questionnaire below.';
  });
  if (live) {
    meter('g-welcome', 'page');
    return resume();
  }
  else if (example) {
    // Every fictional sample the homepage's Example results card draws, so the example opens with the same eight
    // checks the card shows, not the last three (round 1, R1-03).
    return run(() => connectDrive(async () => {
      for (const [i, point] of samples.entries()) {
        const { response } = syntheticUsers(questions,1,2026+i)[0];
        const id = crypto.randomUUID();
        const profile = profileId === 'jo' ? {sitting_hours:[8,7,9,6,7,5,7,6][i],sleep_hours:[7,6.5,7,8,7,7,7.5,7][i]} :
          profileId === 'sam' ? {exercise_days:[4,3,1,2,3,4,3,2][i],steps_estimate:[9000,6000,3000,4000,6500,8000,7000,5000][i]} : {};
        await drive.save({ ...response, id, savedAt: point.savedAt, answers: { ...response.answers, ...point.answers, ...profile } });
        // This branch runs only with the in-memory rehearsal. No sample is generated in Google mode.
        const levels = { sam:[2,4,6,5,3,0,2,3], jo:[6,5,4,4,5,3,2,1] }[profileId];
        if (levels) {
          const area = profileId === 'jo' ? 'lower_back' : 'right_knee';
          const pains = [{ area, kind:'pain', level:levels[i] }];
          if (profileId === 'sam') pains.push({ area:'left_knee', kind:'pain', level:[1,0,2,1,3,4,3,1][i] });
          await drive.savePains({checkId:id, savedAt:point.savedAt, areaIds:pains.map(p=>p.area), pains});
        }
      }
      exists = true;
      await refresh();
      const tab = pages.initial();
      return openPage(tab < 0 && (profileId === '1' || profileId === 'alex') ? 2 : tab);
    }));
  } else return openPage(pages.initial());
}
