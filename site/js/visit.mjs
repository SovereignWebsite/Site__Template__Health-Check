// The visit lives in one tab. Network operations always start from a button.
import { getConfig } from './api.mjs';
import { visitPages, examples } from './visit-pages.mjs';
import { visitTrends } from './visit-trends.mjs';
import { dashboard, samples, checkSummary } from './dashboard.mjs';
import { forgetDevice, rememberSignIn, signInRemembered, resumeWithin } from './api.mjs';
// The rehearsal passes an in-memory Google service to the shared store.
import { sections, validateAnswers, rangeHint, normaliseText, textCount, textMax } from './api.mjs';
import { formatValue, download, toJSON, checkDate } from './api.mjs';
import { syntheticUsers } from './api.mjs';
import { loadDriveStore, DriveStoreError } from './api.mjs';
import { createRehearsal } from './api.mjs';
import { reportText, recipientEmail, byVisitDate } from './visit-model.mjs';
import { fitPayload, doctorLink, decodePayload, describePayload, earlierChecks, fromHash, AREA_MAP, doctorUrl, KINDS, MAX_CHECKS, MAX_CHARS } from './api.mjs';
import { driveClientId, liveOrigin, shareOn, visitLabel, SYNTHETIC_LABEL, liveStoreOptions, realData } from './visit-config.mjs';
import { renderInspector } from './inspector.mjs';
import { clearTimeline } from './timeline-recorder.mjs';
// Test data panel (sample profiles, past dates, series): see the block after sample() below.
import { PROFILES, profileAnswers, backdate, generateSeries } from './sample-profiles.mjs';
import { samplePanel } from './sample-panel.mjs';
import { mountLayout } from './visit-layout.mjs';
import { meDesk } from './me-desk.mjs';
import { mountBody } from './visit-body.mjs';
import { kindsFor } from './api.mjs';
import { createEntryLog, memorySheet, latest, fromCheck, timeline, ENTRY_SHEET, ENTRY_QUESTIONS } from './api.mjs';
import { saveStatus, changeLog } from './entry-view.mjs';
import { importPanel, measureCharts, ImportRefused } from './import-view.mjs';
import { loadingCard } from './visit-loading.mjs';
import { createQuestionOverrides, memoryOverrides, overridesWords } from './api.mjs';
import { questionsPanel } from './question-editor.mjs';
import { memoryDeviceStore, showFingerprint } from './api.mjs';
// Agent access (agent-grants.mjs) is loaded only when it is on: config.agentAccess, or the rehearsal (agentsOn() below).
import { loadAgentGrants } from './api.mjs';
import { qrFigure, fullFingerprint, canScan, scanQr } from './agent-access.mjs';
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
// Each mounted visit's change log, by its document: the tests save what is queued before a test ends.
export const visitLogs = new WeakMap();
// Each mounted visit's own questions (B10, question-overrides.mjs), by its document, for the tests.
export const visitQuestions = new WeakMap();
// The change log each window saves when it closes (one set of listeners per window, even when the visit mounts again).
const unloadLogs = new WeakMap();
// The visit's moments for the timeline (B20, admin/timeline/): visit-page.mjs passes timeline-recorder.mjs's mark;
// absent (the tests, another page), nothing is recorded. Only these names, and as detail only a count or one of
// TIMELINE_PAGES: never an answer, a rating, an email or a name.
export const TIMELINE_PAGES = ['digital-me', 'review', 'history', 'sharing', 'my-data', 'other'];
export function mountVisit(doc, questions, live = false, { mark = () => {} } = {}) {
  const moment = (name, detail) => { try { mark(name, detail); } catch { /* the timeline never stops the visit */ } };
  const screen = doc.getElementById('screen');
  const steps = doc.getElementById('steps');
  const session = doc.getElementById('session');
  const status = doc.getElementById('status');
  // The person's own questions (plan item B10): the template's questions are the default; the person may hide, change
  // and add questions (question-overrides.mjs), kept in their Drive app data, or in this tab in the rehearsal. asked:
  // the questions to ask now, an array changed in place so the body map and the desk follow it; checks keep exactly the
  // template's questions (the answers sheet's columns), and answers to added questions are entries in the change log.
  const asked = [...questions], questionsAll = questions;
  let effective = { questions: asked, all: questions, history: questions, map: null };
  let groups = sections(asked);
  const digitalMe = digitalMeEnabled(doc, live);
  let closePortrait, adaptiveFactory, activeDraft;
  const sim = live ? null : createRehearsal();
  // The rehearsal's device key stays in this tab's memory (B2); the live visit's is kept in this browser (device-key.mjs).
  const simDeviceKeys = live ? null : memoryDeviceStore();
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
  const previous = () => latestAnswers();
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
  const freshDesk = () => ({ area:'right_knee', kind:'pain', view:'Front', samples:!live && params.get('story') === 'sample' });
  let deskState = freshDesk();
  // The latest rating of an area and symptom: from saved checks and every entry since (B14).
  function previousRating(area,kind) {
    const rating = folded().pains.find(p => p.area === area && p.kind === kind);
    if (rating) return { level: rating.level, at: rating.at };
  }
  const body = mountBody(doc, asked, { answers: () => answers, onAdapt: () => adapted(), onReady: mountDesk,
    previous, previousRating, unified: useDesk, onQuestion, onChange: painsChanged,
    onDated: useDesk ? () => choose(0, start, 'Digital Me') : null });
  // Every change saved as an entry (plan item B14, Dinis, 14 Dec 2026: "As soon as the user make a change, we should
  // save it ... a log of every single entry"). Each rating on Digital Me and each answer the person changes is recorded
  // at once, and saved after a short pause (one append for a burst of taps) as an encrypted row of the "entries"
  // spreadsheet in their Drive (entry-log.mjs). Until Drive is connected the entries wait in this tab's memory, never
  // in browser storage. The rehearsal and the examples keep them in a sheet in this tab's memory only.
  const entryLog = createEntryLog({ questions: () => effective.all, history: () => effective.history, map: () => body.map,
    label: live ? visitLabel : SYNTHETIC_LABEL });
  if (!live) entryLog.attach(memorySheet());
  const own = createQuestionOverrides({ questions, map: () => body.baseMap });
  if (!live) own.attach(memoryOverrides());
  visitQuestions.set(doc, own);
  function applyQuestions(next) {
    effective = next;
    asked.splice(0, asked.length, ...next.questions);
    groups = sections(asked);
    if (next.map) body.relink(next.map.questions);
    // Entries left out of the log because their question was not known yet are read again (review HC62-2).
    if (entriesLoaded) entryLog.reparse();
  }
  own.onChange(applyQuestions);
  let questionsFailed = false;
  let keysState = null, keysFailed = false;
  // Agent access (B6): the grants list as last read, and the example agents made in this tab (rehearsal only), by
  // fingerprint, with their private keys, so the page can show the example agent opening its grant.
  let grantsState = null, grantsFailed = false;
  const exampleAgents = new Map();
  visitLogs.set(doc, entryLog);
  // Closing the tab (review HC54-2): a change still waiting for the pause, or in an append in flight, would be lost. The
  // log is saved at once when the page is hidden or closed, and while anything is waiting the browser asks before leaving.
  const win = doc.defaultView;
  if (win?.addEventListener) {
    if (!unloadLogs.has(win)) {
      const flush = () => { const log = unloadLogs.get(win)?.log; if (log?.pending) log.flush().catch?.(() => {}); };
      win.addEventListener('pagehide', flush);
      doc.addEventListener?.('visibilitychange', () => { if (doc.visibilityState === 'hidden') flush(); });
      win.addEventListener('beforeunload', e => {
        // The rehearsal keeps nothing past the tab, as its banner says: no question there.
        const { log, live: google } = unloadLogs.get(win) || {};
        if (!google || !log || !(log.pending || log.flushing)) return;
        e.preventDefault();
        e.returnValue = '';
      });
    }
    unloadLogs.set(win, { log: entryLog, live });
  }
  // entriesLoaded: the log attached now has been read (load() resolved), so an import can leave out what is there.
  let entryOwner = null, entriesFailed = false, entriesLoaded = false;
  // The Drive sheet, through one gate: an append waits while a button's Google operation runs (the drive store does one
  // at a time), and run() waits for an append in flight.
  function attachEntries() {
    if (!live || !drive || !owner) return;
    if (entryOwner && entryOwner !== owner.sub) { entryLog.reset(); own.reset(); }
    entryOwner = owner.sub;
    if (!own.attached) {
      const write = async (doc, options) => {
        while (busy) await new Promise(resolve => setTimeout(resolve, 250));
        return drive.saveQuestionOverrides(doc, options);
      };
      // Each save reads the file again with its Drive version and merges (review HC62-1); a write is refused when the
      // file changed between that read and the write.
      own.attach({ read: () => drive.questionOverrides(), readVersioned: () => drive.questionOverrides({ withVersion: true }), write });
    }
    if (entryLog.attached) return;
    const sheet = drive.sheet(ENTRY_SHEET, ENTRY_QUESTIONS);
    const gate = fn => async (...args) => {
      while (busy) await new Promise(resolve => setTimeout(resolve, 250));
      return fn(...args);
    };
    // reopen and former: the log follows a spreadsheet set up again in another tab or on another device (review HC56-2).
    entriesLoaded = false;
    entryLog.attach({ list: () => sheet.list(), append: gate(items => sheet.append(items)),
      reopen: gate(() => sheet.reopen()), former: gate(() => sheet.former()) });
  }
  // The latest value of everything: saved checks, read as entries when the log has none for them, then every entry.
  // exclude: a check just saved, whose answers are being recorded now.
  function folded(exclude) {
    // A check the person deleted (My data or History) no longer counts: its entries stay in the log, which only ever
    // appends, but its values are not the latest any more. Only once the checks have been read.
    const logged = entryLog.list().filter(e => !(historyReady && e.source === 'check' && e.checkId && !rows.some(r => r.id === e.checkId)));
    const inLog = new Set(logged.filter(e => e.source === 'check').map(e => e.checkId));
    const derived = rows.filter(r => r.id !== exclude && !inLog.has(r.id)).flatMap(r => fromCheck(r, savedPains[r.id] || []));
    return latest([...derived, ...logged.filter(e => !(exclude && e.checkId === exclude))]);
  }
  // What the charts draw (Your results, Compare readings, Over time): the saved checks and every entry, one point per
  // change, a check and its own entries one point, and a value given in this tab's session and then saved in a check
  // one point, the check (entry-log.mjs timeline has the rule). The change log still lists every entry.
  const sessionStart = new Date().toISOString();
  const points = () => timeline(entryLog.list(), rows, { pains: savedPains, since: sessionStart });
  const latestAnswers = () => Object.fromEntries(Object.entries(folded().answers).map(([id, a]) => [id, a.value]));
  // "No entries yet" on the first page (T-18 point 3) is true only until the first entry: then it says so no more.
  let emptyWords = [];
  function remember(entry) {
    let made = null;
    try { made = entryLog.record(entry); } catch { return null; } // an entry the log refuses is not a change it keeps
    if (made && emptyWords.length) { for (const [el, text] of emptyWords) el.textContent = text; emptyWords = []; }
    return made;
  }
  // One answer the person changed (a value the question accepts, and not the value it already has).
  // confirm: the same value given again counts when the one held is old enough for Review to ask again (it is dated now).
  // Why a value is refused, in words: a range for a number, validateAnswers' own words for a text answer.
  const refusal = (q, v) => q.type === 'text' ? validateAnswers([q], { [q.id]: v }).errors[0]?.message ?? '' : 'Please give a value ' + rangeHint(q) + '.';
  // A text answer (v0.8) is tidied first (CRLF to LF, trimmed); emptying it clears the note (an entry with no value).
  function answerChanged(q, value, source = 'edit', confirm = false) {
    const text = q.type === 'text';
    if (text) value = typeof value === 'string' ? normaliseText(value) || null : value ?? null;
    if (value === undefined || (value === null && !text) || !validateAnswers([q], { [q.id]: value }).ok) return;
    const was = folded().answers[q.id], before = was?.value ?? null;
    if (before === value && !(confirm && !text && isStale(was.at))) return;
    remember({ kind: 'answer', target: q.id, value, previous: before, source });
  }
  // A rating on Digital Me: each area and symptom whose level changed, or that was cleared. The last one can be undone.
  let lastRating = null, undoing = false;
  function painsChanged(before, after) {
    if (undoing) return;
    const made = [];
    const key = p => p.area + '|' + p.kind;
    const was = new Map(before.map(p => [key(p), p.level])), now = new Map(after.map(p => [key(p), p.level]));
    const latestPains = new Map(folded().pains.map(p => [key(p), p.level]));
    const put = (k, level) => {
      const [area, kind] = k.split('|');
      const previous = latestPains.get(k) ?? null;
      if (level === null && previous === null) return;
      const e = remember({ kind: 'pain', target: area, symptom: kind, value: level, previous, source: 'digital-me' });
      if (e) made.push(e);
    };
    for (const [k, level] of now) if (was.get(k) !== level) put(k, level);
    for (const k of was.keys()) if (!now.has(k)) put(k, null);
    lastRating = made.length === 1 ? { entry: made[0], before: before.slice() } : null;
  }
  // Undo (Dinis, 14 Dec 2026: "I can't seem to undo it"): the draft goes back to how it was, and a new entry (source
  // undo) puts back the value before. Nothing is deleted from the log.
  const kindWord = { pain: 'pain', stiff: 'stiffness', weak: 'weakness' };
  const ratingUndo = {
    label: () => lastRating && (body.map?.areas.find(a => a.id === lastRating.entry.target)?.label ?? lastRating.entry.target) + ' ' +
      kindWord[lastRating.entry.symptom] + ' back to ' + (lastRating.entry.previous ?? 'no rating'),
    run() {
      const last = lastRating;
      if (!last) return;
      lastRating = null;
      undoing = true;
      try { body.setPains(last.before); } finally { undoing = false; }
      undoEntry(last.entry, false);
    },
  };
  // A new entry with the value before this one. For a rating, the draft drops it too (it is no longer what you said).
  function undoEntry(e, fromList = true) {
    const back = e.from !== undefined ? e.from : e.previous;
    remember({ kind: e.kind, target: e.target, symptom: e.symptom, value: back ?? null, previous: e.value ?? null, source: 'undo' });
    if (lastRating?.entry === e) lastRating = null;
    if (fromList && e.kind === 'pain') {
      undoing = true;
      try { body.setPains(body.pains.filter(p => !(p.area === e.target && p.kind === e.symptom && p.level === e.value))); } finally { undoing = false; }
    }
  }
  // A small live status beside the control: Saving…, Saved 12:04, or Not saved with Retry.
  const saving = () => saveStatus(doc, h, entryLog, { live, signedIn: () => Boolean(owner && granted) });
  let onQuick = null;
  let bodyView = null;
  let savedPains = {};
  let draftBegun = false;
  // The quick check (Dinis, 13 Dec 2026: "less questions but more effective (in terms of feedback loop)"): the 8
  // questions that between them reach every body area (body-score.mjs quickSet), the default for a new check once the
  // body map has loaded. All 18 stay one click away, and a save still takes all 18 (the Drive store's rule).
  let quick = false;
  const quickGroups = () => {
    const list = sections(body.quick || asked);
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
  const idleText = () => asking ? 'Answer a question to see it change.' : 'Add information and watch it change as you answer.';
  // Review draws where the person is now (Dinis, 14 Dec 2026: "my digital me should represent where I am now"): the
  // latest value of every answer and rating, with the draft over them. Tapping an area there shows its answers and rating.
  let latestView = false;
  const drawBody = () => bodyView ? body.show(bodyView.answers, bodyView.text, false, savedPains[bodyView.id]) :
    latestView ? body.show({ ...latestAnswers(), ...answers }, 'Where you are now: your latest answers and ratings.', true, undefined, folded().pains) :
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
  // The credit activity (meter.mjs): only the name of what was done, from its fixed list, never what it held.
  function activity(id) {
    if (doc.dispatchEvent) doc.dispatchEvent(new CustomEvent('hc-activity', { detail: { id } }));
  }
  let busy = false, page = 0, index = 0, answers = {}, pending, current;
  let drive, owner, granted = false, exists = false, legacy = false;
  // olderRows: checks saved with a passphrase before it was removed, listed as locked (older format) and kept out of
  // everything else.
  let reportProblem = null, rows = [], olderRows = [], shares = [], selected = new Set(), recipient = sim?.recipient || '';
  // What the doctor link carries besides the ticked answers: the history (earlier checks) and the ratings for where it
  // hurts. The history goes with Select all (Dinis, 14 Dec 2026: "select all should include the saved checks since it
  // is important for the doctor to have the history"), so it is off until Select all, or the person, ticks it (review
  // HC71-2: one ticked answer does not send the history). Back to the default whenever a check is chosen to share.
  const SHARE_DEFAULT = { earlier: false, pains: true };
  let include = { ...SHARE_DEFAULT };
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
  // at: the step of opening a person's data (OPEN_STEPS) this is. On the first screen after sign-in (the welcome
  // layout) it is the full loading card (visit-loading.mjs); elsewhere one line, with its step.
  const OPEN_STEPS = ['Connecting to Google Drive', 'Opening saved checks', 'Loading body map entries', 'Loading your change log'];
  function stage(label, hint, at) {
    const step = Number.isInteger(at);
    const line = () => h('span', { class: 'visit-progress' }, h('strong', {}, (step ? 'Step ' + (at + 1) + ' of ' + OPEN_STEPS.length + ' · ' : '') + label),
      hint && h('span', {}, hint));
    // A page chosen while its data opens (B19, frame() below) shows the card on that page, under its heading; the
    // live region keeps the one line.
    if (step && opening) opening.replaceChildren(loadingCard(doc, { steps: OPEN_STEPS, at, label, hint }));
    progress = step && !opening && layout?.classList.contains('welcome') ? loadingCard(doc, { steps: OPEN_STEPS, at, label, hint }) : line();
    status.replaceChildren(progress);
  }
  let waitingForSave = false;
  async function run(fn) {
    if (busy || waitingForSave) return;
    // An entry being saved finishes first: the drive store does one Google operation at a time.
    if (entryLog.flushing) {
      waitingForSave = true;
      try { await entryLog.settle(); } finally { waitingForSave = false; }
    }
    const initial = page;
    busy = true;
    // The visit steps stay usable (B19): a page chosen while this runs becomes the current page at once (choose()).
    screen.inert = session.inert = true;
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
      screen.inert = session.inert = busy = false;
      // A page chosen and still only framed (its step failed, or was cancelled) says so, with a way to try again.
      if (opening && (screen.contains ? screen.contains(opening) : screen.children?.includes?.(opening))) {
        const { tab, fn } = framed;
        opening.replaceChildren(p(PAGE_NAMES[tab] + ' could not open just now.'), actions(btn('Try again', fn)));
        opening = null;
      }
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
    // A page chosen while this step ran, and not the one it ended on, opens now.
    const next = queued;
    queued = null;
    if (next && next.tab !== shownTab) await run(next.fn);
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
  // The visit steps (the side nav). A click makes that page the current one at once, its step highlighted and its heading
  // shown, before any Google window or loading (B19, Dinis, 14 Dec 2026: "I clicked on history, but now I'm still on
  // review"); the loading shows on that page, and it fills in when the data is there. Chosen while another step runs,
  // the page is framed the same way and opens as soon as that step ends.
  const PAGE_NAMES = ['Digital Me','Review','History','Sharing','My data'];
  let shownTab = null, queued = null, opening = null, framed = null;
  function navItems() {
    const home = useDesk && doc.querySelector?.('.paper') ? ['Digital Me', start] : ['Questionnaire', questionnaire];
    // Without sharing (config.sharing false) the Sharing tab is left out; tabs keep their index for aria-current.
    return [home, ['Review', review], ['History', history],
      ['Sharing', sharing], ['My data', inspect]].map(([label, fn], i) => [label, fn, i]).filter(([label]) => shareOn || label !== 'Sharing');
  }
  function drawSteps(tab) {
    steps.replaceChildren(...navItems().map(([label, fn, tabIndex], i) => h('button', {
      type: 'button', 'aria-current': tab === tabIndex ? 'step' : null, onclick: () => choose(tabIndex, fn, label),
    }, h('span', { 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), label)));
  }
  function frame(tab, label = PAGE_NAMES[tab]) {
    pages.show(tab, PAGE_NAMES[tab]);
    layout?.classList.remove('welcome');
    drawSteps(tab);
    shownTab = tab;
    opening = h('div', { class: 'page-opening' }, p('Opening ' + label + '…', 'lede'));
    framed = { tab, fn: navItems().find(([, , i]) => i === tab)?.[1] || (() => openPage(tab)) };
    screen.replaceChildren(p(live ? 'Signed in' : example ? 'Example visit' : 'Rehearsal', 'eyebrow'), h('h2', {}, label), opening);
  }
  function choose(tab, fn, label) {
    if (busy || waitingForSave) {
      queued = { tab, fn };
      frame(tab, label);
      return;
    }
    if (tab !== shownTab) frame(tab, label);
    return run(fn);
  }
  function show(tab, kicker, heading, ...content) {
    pages.show(tab, PAGE_NAMES[tab]);
    moment('page drawn', TIMELINE_PAGES[tab] ?? 'other');
    opening = null;
    shownTab = tab;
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
    closePortrait?.();
    closePortrait = null;
    drawSteps(tab);
    session.replaceChildren(p(live ? 'Signed in' : example ? 'Example visit' : 'Offline rehearsal'),
      ...(owner ? [profile(example && profileId !== '1' ? { ...owner, name: sampleNames[profileId] } : owner)] : []),
      quiet('End session', confirmEnd));
    onQuick = null;
    asking = tab === 0 && (kicker.startsWith('Section') || kicker.startsWith('New check  /  short'));
    screen.replaceChildren(...(heading ? [p(kicker, 'eyebrow'), h('h2', {}, heading)] : []), ...content.flat().filter(Boolean));
    bodyView = null;
    latestView = false;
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
    keysState = null;
    keysFailed = false;
    storedView = null;
    keysRead = false;
    grantsState = null;
    grantsFailed = false;
    exampleAgents.clear();
    selected.clear();
    shares = [];
    events.length = 0;
    recipient = sim?.recipient || '';
    drive = null;
    // Entries not yet saved stay in this tab's memory until Drive is connected again for the same account.
    entryLog.detach();
    if (live) own.detach();
    lastRating = null;
  }
  function confirmEnd() {
    show(-1, 'Session', 'End this visit?', p(live ?
      'This signs you out on this page. Files and shared reports stay in Drive. Anyone using this browser while it is signed in to your Google account could still open your checks, so sign out of Google too on a shared computer.' :
      'This clears the fictional history and reports in this tab.', 'lede'),
    actions(btn('End and clear', async () => {
      entryLog.reset();
      own.reset();
      entryOwner = null;
      if (live) await forgetDevice();
      let failed = false;
      try { await drive?.signOut(); } catch { failed = true; }
      clearVisit();
      // Review HC88-1: End session also clears the visit timeline kept in this browser (health.timeline.v1) and what
      // this page recorded so far. The off switch (health.timeline.off) stays: it is a preference, not data.
      clearTimeline();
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
  // An empty account (T-18 point 3): no saved check and no entry, once what is saved has been read (the rehearsal and
  // the examples hold everything in this tab). The first page then says "No entries yet" with one Add information.
  const emptyAccount = () => !rows.length && !entryLog.list().length && (!live || historyReady);
  const noted = (el, later) => { if (later) emptyWords.push([el, later]); return el; };
  function overview() {
    if (rows.length) {
      const first = rows[0], last = rows.at(-1);
      return box('home-dash',
        dashboard(doc, h, points(), false, { deltas: true, title: 'Your results' }),
        h('section', { class: 'dash-side', 'aria-label': 'Your checks' },
          p('Last check', 'eyebrow'),
          h('p', { class: 'dash-date' }, longDate(last.savedAt)),
          h('dl', { class: 'dash-facts' },
            h('dt', {}, 'Checks'), h('dd', {}, String(rows.length)),
            h('dt', {}, 'First check'), h('dd', {}, longDate(first.savedAt)),
            h('dt', {}, 'Kept in'), h('dd', {}, live ? 'Your Google Drive' : 'This tab (simulated)')),
          box('dash-actions', btn('What we know about you', known), alt('Add information', newCheck), alt('Open history', history),
            shareOn && alt('Share latest check', () => { current = rows.at(-1); selected.clear(); include = { ...SHARE_DEFAULT }; selectReport(); }))));
    }
    const ghost = ['Sleep', 'Activity', 'Energy'].map(label => h('li', {}, label, h('span', {}, 'No data yet')));
    const locked = live && !granted;
    const empty = !locked && emptyAccount();
    return box('home-dash empty',
      h('section', { class: 'dash-empty', 'aria-label': 'Your stats' },
        p('Your stats', 'eyebrow'),
        noted(h('h3', {}, locked ? 'Open your history to see your stats' : empty ? 'No entries yet' : 'No checks yet'), empty && 'No checks yet'),
        p(locked ? 'Sleep, activity and energy from your saved checks appear here, with a chart over time. They open with the Drive access you gave at sign-in.' :
          live ? 'Save your first check to start your stats.' :
            'Save a check, or add a series of sample checks under Test data, to see your stats here.'),
        h('ul', { class: 'dash-ghost', 'aria-hidden': 'true' }, ghost),
        actions(locked ? btn('Open history', history) : btn('Add information', newCheck),
          locked ? alt('Add information', newCheck) : null,
          locked && quiet('Inspect stored data', inspect))));
  }
  function trends() {
    const all = points();
    if (!all.length) return null;
    return visitTrends(doc,h,all,savedPains,(area,kind) => run(() => {
      initialArea = area;
      initialKind = kind;
      start();
    }), { areas: body.map?.areas, questions: [...questions, ...effective.all.filter(q => q.added)] });
  }
  // Imported measurements (B7): a chart per measure, one point per observed day, from the timeline.
  const measures = () => measureCharts(doc, h, points());
  // Import measurements in My data (B7): the file is read in this tab; the values go into the change log.
  const SAMPLE_CSV = new URL('../data/sample-measurements.csv', import.meta.url).href;
  function importer() {
    return importPanel(doc, h, {
      log: entryLog, live, signedIn: () => Boolean(owner && granted),
      // The change log attached and read first, so values already there are not imported twice. Until it has been read,
      // nothing is imported (review HC61-3): the import panel shows the reason and a Retry, which calls this again.
      prepare: async () => {
        if (!live) return;
        if (!historyReady) await refresh();
        else { attachEntries(); if (!entriesLoaded) await loadEntries(); }
        if (!entryLog.attached) throw new ImportRefused('Google Drive is not connected, so your change log cannot be read. Sign in, then use Retry.');
        if (!entriesLoaded) throw new ImportRefused('Your change log could not be read, so values already in it could not be left out and might be imported twice. Nothing has been imported. Use Retry to read it again.');
      },
      sample: { url: SAMPLE_CSV, text: async () => (await fetch(SAMPLE_CSV)).text() },
      onImported: made => {
        record('Imported ' + made.length + ' measurements from a file read in this tab.');
        activity('import-run');
      },
    });
  }
  function mountDesk() {
    if (!deskSlot || !body.map || !useDesk) return;
    const saved = points().filter(p => p.kind === 'check').map(p => ({ at:p.at, source:'Visit', pains:p.pains }));
    const load = live && !historyReady && alt('Load saved visits', () => connectDrive(async () => {
      await refresh();
      start();
    }));
    const resumeDraft = Object.keys(answers).length > 0 && !rows.some(row => row.id === pending?.id);
    // Saved entries for where it hurts, read on every paint, from the timeline: a check's own entries, and a rating
    // tapped in this session and then saved in the check, are drawn once, as the check (Visit).
    const entries = () => points().filter(p => p.kind === 'entry' && p.pains.some(r => r.level !== null))
      .map(p => ({ at: p.at, source: 'Entry', pains: p.pains }));
    deskSlot.replaceChildren(meDesk(doc,h,{ body, state:deskState, saved, live, load, questions: asked, answers, previous, onQuestion, initialArea, initialKind,
      entries, latest: () => folded().pains, saving: saving(), undo: ratingUndo,
      // On an empty account the one Add information is beside "No entries yet" (overview), not here as well.
      next:resumeDraft ? alt('Continue adding information', questionnaire) : !emptyAccount() && alt('Add information', newCheck) }));
    initialArea = initialKind = undefined;
  }
  // Your history on Digital Me (B16, Dinis, 14 Dec 2026: "open your history ... You should see the history here"):
  // the last few checks, newest first, each with its date, its sleep, activity and energy, and its ratings for where it
  // hurts. Only what this tab has already read: nothing is read from Drive to draw it.
  const RECENT = 3;
  const SYMPTOM = { pain: 'pain', stiff: 'stiffness', weak: 'weakness' };
  function recentHistory() {
    const area = id => body.map?.areas?.find(a => a.id === id)?.label ?? String(id).replace(/_/g, ' ');
    const ratings = r => (savedPains[r.id] || []).filter(e => e && e.level != null && SYMPTOM[e.kind])
      .map(e => area(e.area) + ' ' + SYMPTOM[e.kind] + ' ' + e.level + '/10');
    const recent = rows.slice(-RECENT).reverse();
    const all = h('button', { type: 'button', class: 'secondary', onclick: () => choose(2, history, 'History') },
      rows.length ? 'See all your history' : 'Open History');
    return h('section', { class: 'recent-history', 'aria-labelledby': 'recent-history' },
      h('h3', { id: 'recent-history' }, 'Your history'),
      recent.length ? h('ol', { class: 'recent-checks' }, recent.map(r => h('li', {},
        h('strong', {}, checkDate(r.savedAt)), ' ',
        h('span', {}, checkSummary(r.answers, r.locked)),
        ratings(r).length > 0 && h('span', { class: 'recent-ratings' }, ratings(r).join(' · '))))) :
        noted(p(live && !historyReady ? 'Your saved checks show here once History has read them from your Drive.' :
          emptyAccount() ? 'No entries yet.' : 'No checks saved yet.', 'hint'), emptyAccount() && 'No checks saved yet.'),
      rows.length > RECENT && p('Showing the last ' + RECENT + ' of ' + rows.length + ' checks.', 'hint'),
      !emptyAccount() && actions(all));
  }
  function start() {
    emptyWords = [];
    const slot = box('me-slot');
    show(0, live ? 'Signed in  /  Dashboard' : 'Dashboard', rows.length ? 'Your check-ups at a glance' : 'A check-up you can share',
      rows.length && box('last-check',
        box('last-when', p('Latest check · ' + checkDate(rows.at(-1).savedAt), 'eyebrow'),
          p(checkSummary(previous(),rows.at(-1).locked))),
        actions(btn('Update from last check', usePrevious), alt('Add a new reading', () => review()))),
      slot,
      recentHistory(),
      !rows.length && p('18 questions in 5 sections about sleep, activity and how you feel.' + (live && realData ? '' : ' Use fictional details only.'), 'lede'),
      rehearsal && adaptiveFactory && box('ag-next',
        p('Digital Me · fictional rehearsal', 'eyebrow'),
        p('Compare three sample visits or see how answers change the next question.'),
        actions(btn('Explore Digital Me', () => newCheck('#changes')),
          alt('Graph studio', () => newCheck('#graph')),
          alt('Question map', () => newCheck('#overview')))),
      overview(),
      trends(),
      measures(),
      h('p',{class:'hint'}, h('a',{href:'../how-it-works/#map',target:'_blank',rel:'noopener noreferrer'},'How to read Digital Me ↗'),
        ' · ', h('a',{href:'../visit/#graph',target:'_blank',rel:'noopener noreferrer'},'Explore the fictional question graph ↗')),
      box('dash-tools', alt('Fill with sample answers', sample), sampleTools()),
      !rows.length && h('ol', { class: 'journey' },
        journey('Check in', 'Review your answers and save an encrypted copy.'),
        shareOn && journey('Share a report', 'Choose exactly what the test doctor can read.'),
        shareOn && journey('Check access', 'Review what the reader sees and remove access.')),
      live ? p('Each answer and rating you change is saved at once as an encrypted entry in a spreadsheet in your Drive. A full check saves all 18 answers together.', 'note') :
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
    // The latest value of each answer, from saved checks and every change since (B14), not only the last check.
    const known = folded().answers;
    if (!Object.keys(known).length) return review();
    // Reuse answers only on explicit request. Never copy a symptom to a new date.
    const draft = pending && rows.some(row => row.id === pending.id) ? {} : answers;
    answers = { ...latestAnswers(), ...Object.fromEntries(Object.entries(draft).filter(([,v]) => v != null)) };
    draftBegun = true;
    current = pending = null;
    selected.clear();
    review();
    const newest = Object.values(known).map(a => a.at).sort().at(-1);
    status.textContent = 'Using your latest values, up to ' + checkDate(newest) + ', for blank fields. Check them before saving. Earlier symptom ratings stay on their original dates.';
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
    const known = folded().answers;
    const prior = q => known[q.id] == null ? null :
      p('Last saved · ' + formatValue(q,known[q.id].value) + ' · ' + checkDate(known[q.id].at),'prior-answer');
    // Each answer is saved as an entry as soon as it is chosen (a number when it is complete: on change, not each key).
    const change = (q, value, done = true) => {
      answers[q.id] = value;
      pending = null;
      current = null;
      selected.clear();
      if (done) answerChanged(q, value);
    };
    const control = q => answerControl(q, answers[q.id], v => change(q, v), v => change(q, v, false));
    const whyAsked = q => {
      const reason = list !== groups && body.reason(q.id);
      if (!reason) return null;
      const link = q.id === 'energy' ? 'This template links the area to daily energy without assuming a cause.' :
        'This template links the question to that area.';
      return p('Your rating for ' + reason + ' added this question. ' + link, 'note asked');
    };
    const count = quickCount();
    if (only) {
      const q = visible[0];
      return show(0, 'Section · ' + group.name, known[only] != null ? 'Update an answer' : 'Add an answer',
        prior(q), control(q), saving(), actions(btn('Review draft', () => {
          const issue = validateAnswers([q], { [only]:answers[only] }).errors[0];
          if (issue) return alertUser(issue.message);
          review();
        }), alt('Back to Digital Me', start)));
    }
    show(0, 'Section ' + (i + 1) + ' of ' + list.length + (list === groups ? '' : '  /  Quick check (' + count + ' questions)'), group.name,
      h('progress', { max: list.length, value: i + 1, 'aria-label': 'Questionnaire progress' }),
      body.quick && (list === groups ? quiet('Quick check (' + count + ' questions)', () => { quick = true; question(0); }) :
        quiet('All ' + asked.length + ' questions', () => { quick = false; question(0); })),
      group.questions.flatMap(q => [whyAsked(q), prior(q), control(q)]),
      saving(),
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
    const left = asked.filter(q => answers[q.id] === undefined);
    if (!left.length) { quick = false; return review(); }
    const count = quickCount(), extra = body.added.length;
    show(0, 'Quick check  /  ' + count + ' of ' + count, 'Your quick check',
      p('You answered the 8 questions that between them reach every area of your body map' +
        (extra ? ', and ' + extra + ' about where it hurts' : '') + '. The map shows the result: an illustration, not a diagnosis.', 'lede'),
      p('To keep them all, answer the other ' + left.length + '. Each answer is kept as soon as you give it.', 'note'),
      actions(btn('Answer the other ' + left.length, () => {
        quick = false;
        question(groups.findIndex(g => g.questions.some(q => answers[q.id] === undefined)));
      }), alt('Back', () => question(quickGroups().length - 1))));
    onQuick = 'done';
  }
  function details(item, editable) {
    // A check holds the template's questions; each is named as the person words it now (B10).
    return box('sections', sections(effective.all.filter(q => !q.added)).map((g, i) => box('section',
      box('row', title(g.name), editable && quiet('Edit ' + g.name, () => { quick = false; question(i); })),
      g.questions.map(q => box('answer', h('span', {}, q.text), h('strong', {}, formatValue(q, item.answers[q.id])))))));
  }
  function digitalAction(tab, source, back) {
    if (!digitalMe || !source.length) return null;
    const shownQuestions = questionsAll;
    // A note (text, v0.8) is words, not a point on the figure: Digital Me leaves text questions out.
    const questions = shownQuestions.filter(q => q.type !== 'text');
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
  // The control for one answer, the same in the questionnaire, Review and Change one value: a number field, or a row of
  // choices. pick(value) when an answer is complete (a choice, or a number on change); typing(value) as a number is typed.
  // value: the answer to show as chosen (undefined: none).
  // A text question (v0.8): a labelled text area with a live count ("120 of 500", in characters as the person sees
  // them), its note shown and saved as text only; pick(tidied text, or null when emptied) when the field is left.
  function answerControl(q, value, pick, typing) {
    if (q.type === 'text') {
      const id = 'q-' + q.id, max = textMax(q);
      const count = h('p', { class: 'hint text-count', id: id + '-count', 'aria-live': 'polite' }, textCount(q, value ?? ''));
      const tidy = raw => normaliseText(raw) || null;
      const area = h('textarea', { id, name: q.id, rows: 4, placeholder: q.placeholder, 'aria-describedby': id + '-hint ' + id + '-count',
        oninput: e => { count.textContent = textCount(q, e.target.value); typing?.(tidy(e.target.value)); },
        onchange: e => pick(tidy(e.target.value)) }, value ?? '');
      return h('div', { class: 'q q-text' }, h('label', { for: id }, q.text),
        h('p', { class: 'hint', id: id + '-hint' }, q.hint || 'Optional, up to ' + max + ' characters. Kept encrypted; shared only if you tick it.'), area, count);
    }
    const num = e => e.target.value === '' ? undefined : Number(e.target.value);
    if (q.type === 'number') {
      const field = { min: q.min, max: q.max, step: q.step, name: q.id, value: value ?? '', onchange: e => pick(num(e)) };
      if (typing) field.oninput = e => typing(num(e));
      return h('label', { class: 'q' }, q.text, h('span', { class: 'hint' }, rangeHint(q)), input('number', field));
    }
    const choices = q.type === 'scale' ? Array.from({ length: q.max - q.min + 1 }, (_, n) => ({ value: q.min + n, label: String(q.min + n) }))
      : q.type === 'choice' ? q.options : [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];
    return h('fieldset', { class: 'q' }, h('legend', {}, q.text),
      q.labels && p(q.min + ' = ' + q.labels.min + ' · ' + q.max + ' = ' + q.labels.max, 'hint'),
      box('choices', choices.map(o => h('label', {}, input('radio', {
        name: q.id, value: o.value + '', checked: value === o.value, onchange: () => pick(o.value),
      }), h('span', {}, o.label)))));
  }
  // Review (Dinis, 14 Dec 2026: "here I should have questions that I have not answered ... not answering the whole lot
  // in one go ... when I click answer, I should show here"). It asks only what is missing: each question with no latest
  // value (saved checks and every entry since, B14), or whose latest value is more than STALE_DAYS old, answered in its
  // own row and saved at once as an entry. The others fold into "Your answers", with the latest value, its date and an
  // inline Change. Saving all 18 as a check stays on offer and is no longer needed to keep an answer.
  // STALE_DAYS is this template's own choice, for asking again; it is not a clinical interval.
  const STALE_DAYS = 28;
  // A date that cannot be read, or one in the future (a clock set wrong), is asked again too: it cannot show the
  // answer is recent.
  const isStale = at => !Number.isFinite(Date.parse(at)) || Date.parse(at) > Date.now() || Date.now() - Date.parse(at) > STALE_DAYS * 864e5;
  // Each question with what is known now: the draft's answer when it is not yet an entry (sample answers, a profile),
  // otherwise the latest value and when it was given.
  function reviewItems() {
    const known = folded().answers;
    return asked.map(q => {
      const k = known[q.id], d = answers[q.id];
      const inDraft = d !== undefined && d !== null && validateAnswers([q], { [q.id]: d }).ok;
      const draftOnly = inDraft && (!k || k.value !== d);
      const value = inDraft ? d : k?.value;
      const has = value !== undefined && value !== null;
      // A note (text, v0.8) is optional and never asked again for its age.
      return { q, value, at: draftOnly ? null : k?.at ?? null, draftOnly, has, stale: has && !draftOnly && q.type !== 'text' && isStale(k.at) };
    });
  }
  // A check of every latest value: only when each question has one and they differ from the last check (or there are
  // new ratings), so the same values are not saved twice.
  // A full check from Review (B10): the template's questions only, the answers sheet's columns. A question the person
  // asks is taken from Review (answered and not old); one they hid is carried from its latest value, when it has one
  // that fits the template's question. missing: asked questions with no answer, old: asked ones to confirm, hidden:
  // hidden questions with no value to carry.
  function checkDraft(items = reviewItems()) {
    const byId = new Map(items.map(i => [i.q.id, i])), known = folded().answers;
    const out = { answers: {}, missing: 0, old: 0, hidden: 0 };
    for (const q of questions) {
      const i = byId.get(q.id);
      if (i) {
        if (!i.has) { if (q.type !== 'text') out.missing++; } // a note is optional
        else if (i.stale) out.old++;
        else out.answers[q.id] = i.value;
        continue;
      }
      const v = answers[q.id] ?? known[q.id]?.value;
      if (v !== undefined && v !== null && validateAnswers([q], { [q.id]: v }).ok) out.answers[q.id] = v;
      else if (q.type !== 'text') out.hidden++;
    }
    return out;
  }
  function saveLatest() {
    const draft = checkDraft();
    if (draft.missing || draft.old || draft.hidden) return review();
    answers = { ...draft.answers };
    // A back-dated profile (Test data) keeps its date while its answers are the ones being saved.
    if (pending && (rows.some(r => r.id === pending.id) || questions.some(q => pending.answers[q.id] !== answers[q.id]))) pending = null;
    return save();
  }
  function review() {
    const open = new Set();
    let answersOpen = null;
    const slot = box('review-body');
    const keep = live ? 'saved as an encrypted entry in your Drive' : 'kept as an entry in this tab';
    function answerHere(q, v) {
      if (v === undefined || (v === null && q.type !== 'text')) return;
      if (!validateAnswers([q], { [q.id]: v }).ok) return alertUser(q.text + ' ' + refusal(q, v));
      answers[q.id] = v;
      pending = current = null;
      selected.clear();
      draftBegun = true;
      answerChanged(q, v, 'edit', true);
      open.delete(q.id);
      paint(q.id);
      status.textContent = 'Recorded · ' + q.text + ' ' + formatValue(q, v) + '.';
    }
    function paint(after) {
      const items = reviewItems();
      const ask = items.filter(i => !i.has || i.stale), done = items.filter(i => i.has && !i.stale);
      // Only the questions that need an answer are counted: a note (text) is asked, but optional.
      const needed = ask.filter(i => i.q.type !== 'text').length;
      const draft = checkDraft(items);
      const missing = draft.missing, stale = draft.old, hiddenGap = draft.hidden;
      const last = rows.at(-1);
      const changed = body.pains.length > 0 || !last || questions.some(q => (last.answers?.[q.id] ?? null) !== (draft.answers[q.id] ?? null));
      if (answersOpen === null) answersOpen = ask.length === 0;
      const askRows = ask.map(({ q, value, at, stale }) => h('div', { class: 'review-ask', tabindex: '-1', 'data-question': q.id },
        stale && p('Last given · ' + formatValue(q, value) + ' · ' + (Number.isFinite(Date.parse(at)) ? checkDate(at) : 'no readable date') +
          (Number.isFinite(Date.parse(at)) && Date.parse(at) <= Date.now() ? '. That was more than four weeks ago' : '. Its date is not one this device can confirm') +
          ': choose an answer to confirm or change it.', 'hint'),
        answerControl(q, undefined, v => answerHere(q, v))));
      const doneRow = ({ q, value, at, draftOnly }) => {
        const change = h('button', { type: 'button', class: 'quiet', 'aria-expanded': String(open.has(q.id)), 'aria-label': (open.has(q.id) ? 'Close: ' : 'Change: ') + q.text,
          onclick: () => { open.has(q.id) ? open.delete(q.id) : open.add(q.id); paint(); } }, open.has(q.id) ? 'Close' : 'Change');
        return [box('answer review-done', h('div', {}, q.text,
          p(draftOnly ? 'In this draft · kept when you save the check' : 'Latest · ' + checkDate(at), 'hint')),
          h('div', { class: 'review-value' }, h('strong', {}, formatValue(q, value)), change)),
          open.has(q.id) && box('review-change', answerControl(q, value, v => answerHere(q, v)))];
      };
      const answersBox = done.length > 0 && h('details', { class: 'review-answers', open: answersOpen,
        ontoggle: e => { answersOpen = e.target.open; } },
        h('summary', {}, 'Your answers · ' + done.length), done.map(doneRow));
      // A check is dated now, so it is offered only when nothing is missing and nothing is old (review HC56-V1).
      const saveBox = missing ? p('A full check keeps all ' + questions.length + ' of the template\'s answers together, so it needs the ' + missing +
          ' still unanswered. You do not need one to keep an answer: each is ' + keep + ' as soon as you choose it.', 'note') :
        hiddenGap ? p('A full check keeps all ' + questions.length + ' of the template\'s answers together, and ' + (hiddenGap === 1 ? 'a question you hid has' : hiddenGap + ' questions you hid have') +
          ' no answer to carry into it. Show ' + (hiddenGap === 1 ? 'it' : 'them') + ' again in My data, Your questions, to answer, or keep to entries: each answer is ' + keep + ' as soon as you choose it.', 'note') :
        stale ? p('A full check is dated today, so first confirm or change the ' + (stale === 1 ? 'answer' : stale + ' answers') +
          ' asked again above (more than four weeks old, or with a date this device cannot confirm). You do not need a check to keep an answer: each is ' + keep + ' as soon as you choose it.', 'note') :
        changed ? box('review-save',
          p('Every question has an answer. Save them together as one encrypted check' + (body.pains.length ? ', with your new body ratings,' : '') +
            ' to compare them side by side in History. You do not need to: each answer is already ' + keep + '.', 'note'),
          actions(btn('Save encrypted check', saveLatest), digitalAction(1, [{ answers: draft.answers }], review))) :
        p('Your latest check, ' + checkDate(last.savedAt) + ', already holds these answers: nothing new to save as a check.', 'note');
      slot.replaceChildren(...[
        draftRatings(),
        // T-18 point 5: nothing to answer, but entries not yet in a saved check (a check can be saved now): say so.
        h('h3', { id: 'review-ask' }, needed ? 'To answer · ' + needed : !missing && !stale && !hiddenGap && changed ?
          'All answers current. Save a check to ' + (shareOn ? 'share' : 'keep') + ' these updates.' : 'Nothing to answer'),
        ask.length ? askRows : p('Every question has an answer from the last ' + STALE_DAYS + ' days. Change any of them below.', 'hint'),
        effective.all.some(q => q.hidden || q.added || q.changed) && p('Your own questions are asked here too, and questions you hid are not. Change them in My data, Your questions.', 'hint'),
        answersBox, saveBox].flat().filter(Boolean));
      if (after) {
        const next = askRows.find(r => asked.findIndex(q => q.id === r.getAttribute?.('data-question')) > asked.findIndex(q => q.id === after)) || askRows[0];
        next?.focus?.({ preventScroll: true });
        next?.scrollIntoView?.({ block: 'nearest' });
      }
      drawBody();
    }
    show(1, 'Review', 'Review your answers',
      p('Only questions with no answer yet, or an answer more than four weeks old, are asked here. Answer in the row: it is ' +
        keep + ' at once. Your other answers are folded below; change any of them the same way.', 'lede'),
      saving(), actions(alt('Digital Me dashboard', start)), slot);
    latestView = true;
    paint();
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
    shownTab = opening = null;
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
      // T-18 point 2: the shared-computer advice sits next to the action; the full explanation stays below it.
      p('Shared computer? Use sample data, or end your session and sign out of Google when you finish.', 'shared-note'),
      p((getConfig().staySignedIn === true ? 'Your sign-in is kept in this browser, sealed, for up to an hour, even if you close the browser: anyone using this browser profile in that hour is signed in as you. ' : '') +
        'On a shared or public computer, use End session and sign out of Google when you finish: anyone using this browser while signed in to your Google account could open your answers.', 'fine'),
      h('a', { href: '../how-it-works/' }, 'How Google Drive stores your checks')));
  }
  // The silent part ("Both: button now, silent later"; G17 v0.6.0 identity). At page load, and only while the sign-in
  // flag is present (a first-time visitor's page asks Google for nothing), ask Google without a pop-up window who is
  // signed in. Google may show its own One Tap card or "Continue as" prompt on the page. On success the person is
  // shown signed in, with no Drive access: Drive still comes from a click, and its account must be the same person.
  // On a refusal or a timeout nothing changes: the Continue as before button stays.
  // Before it, a reload, a new tab or a browser restart within the token's hour (Dinis, 13 Dec 2026: sign in once; a
  // refresh must not need a tap; 14 Dec 2026: "Keep it in local storage, I think"; config.staySignedIn, G17 v0.10.0
  // persist 'device'): drive.resume() takes back the sign-in this browser kept, with no pop-up and no click. It asks
  // Google nothing when this browser kept nothing. On success the person is signed in as after Sign in, with Drive (the
  // token kept it), and their data opens at once; otherwise the steps below run as before.
  // While that runs, a person whose browser holds the sign-in flag sees "Checking your sign-in" (checking()), not the
  // sign-in card: drawn first, the card looked signed out until Google answered (found live on a family site). The
  // card is drawn only once nothing was found: no kept sign-in within RESUME_SECONDS (resumeWithin, v0.6) and no flag,
  // or the silent sign-in refused; or if anything throws on the way. With no flag the card is drawn at once, as before.
  // A kept sign-in that answers after the time is ignored (see resume-within.mjs). Since API v0.7 the time-out aborts
  // the drive store's resume() (G17 v0.11.0 resume({ signal })): it resolves null at once, takes nothing back and
  // removes nothing, and the store is free again. So the same store is reused for the silent sign-in, once that
  // aborted resume() has settled: it holds no token (G17 never takes one back after the abort) and its next step,
  // autoSignIn(), starts by ending whatever it held, as a new store's would. Only if it has not settled within
  // REUSE_WAIT_MS (a resume() that did not honour the abort, still busy with one Google operation) is it dropped and a
  // new store made, as in v0.6: reusing a busy store would refuse the next step ('busy'), and a late success in it would
  // hold a token the page never shows.
  let resumed = false;
  const RESUME_SECONDS = 8;
  const REUSE_WAIT_MS = 1000;
  // Whether an aborted resume() settles soon: true once it has, false after REUSE_WAIT_MS.
  const settlesSoon = asking => new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), REUSE_WAIT_MS);
    Promise.resolve(asking).then(() => true, () => true).then(done => { clearTimeout(timer); resolve(done); });
  });
  const liveDrive = () => createDriveStore({ questions, clientId, ...liveStoreOptions, staySignedIn: true });
  function checking() {
    layout?.classList.add('welcome');
    steps.replaceChildren();
    session.replaceChildren();
    shownTab = opening = null;
    const card = box('account-entry',
      p('Personal health check', 'eyebrow'),
      h('h2', {}, 'Open Digital Me'),
      p('Checking your sign-in in this browser. This takes a few seconds.'),
      actions(h('a', { href: '../visit/?example=sam' }, 'Use sample data')));
    screen.replaceChildren(card);
    return card;
  }
  function resume() {
    const here = live && doc.location.origin === liveOrigin;
    if (resumed || !here) return login();
    resumed = true;
    const card = signInRemembered() ? checking() : (login(), null);
    // Not signed in and still showing "Checking": the sign-in card, whatever ended the check.
    const settle = () => { if (card && screen.children[0] === card && !owner) login(); };
    return run(async () => {
      try {
        const kept = drive = liveDrive();
        stage('Checking for a session in this browser…');
        let asking = null;
        const back = await resumeWithin(opts => (asking = kept.resume(opts)), { seconds: RESUME_SECONDS });
        if (back && drive === kept) {
          owner = back;
          moment('sign-in resumed');
          rememberSignIn();
          record('Signed in again from this browser, without a pop-up.');
          if (!drive.driveGranted) return start();
          return openAccount();
        }
        // Nothing kept, or no answer in time (resume() aborted): reuse the store once its resume() has settled; a store
        // still busy with it is never used again.
        if (!signInRemembered()) { drive = null; return; }
        const reuse = drive === kept && await settlesSoon(asking);
        try {
          drive = reuse ? kept : liveDrive();
          stage('Checking your Google account…', 'Choose an account if Google asks. If you skip the prompt, you can sign in here.');
          owner = await drive.autoSignIn();
          moment('silent sign-in done');
        } catch {
          clearVisit();
          return;
        }
        rememberSignIn();
        record('Google confirmed who is signed in, without a pop-up. No Drive data requested.');
        start();
      } finally {
        settle();
      }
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
      moment('sign-in done');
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
    // The page this address names (Digital Me from the sign-in page), framed while the data opens, so the visit steps
    // can be used at once (B19).
    if (!queued) frame(Math.max(0, pages.initial()));
    try {
      await connectDrive(refresh);
    } catch (error) {
      if (error?.code === 'popup_blocked') error.retry = openAccount;
      screen.replaceChildren(box('account-entry',
        p('Signed in', 'eyebrow'),
        h('h2', {}, 'Your checks could not open'),
        actions(error?.code !== 'popup_blocked' && btn('Retry opening checks', openAccount),
          alt('End session', confirmEnd))));
      opening = null;
      throw error;
    }
    const chosen = queued;
    queued = null;
    return chosen ? chosen.fn() : openPage(pages.initial());
  }
  function driveDeclined() {
    layout?.classList.add('welcome');
    steps.replaceChildren();
    session.replaceChildren();
    shownTab = opening = null;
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
  // My data reads the sheet as stored once, and again only after a save or a delete (setRows clears it), or when the
  // person asks (Refresh stored data, or after changing a key or grant): B19, "we should be loading these once".
  let storedView = null, keysRead = false;
  async function inspect(fresh = false) {
    if (!granted) return connectDrive(() => inspect(fresh));
    fresh = fresh === true;
    if (fresh || !storedView) {
      storedView = await drive.inspectStorage();
      record('Read the sheet reference and key file status. Found ' + storedView.rows.length + ' saved checks. No changes made.');
    }
    const snapshot = storedView;
    if (fresh || !keysRead) { await loadKeys(true); keysRead = true; }
    show(4, 'My data', 'How your data is stored',
      p(live ? 'Inspect your Google sheet and the fields this template can read. Viewing the table leaves your files unchanged.' :
        'Explore a simulated spreadsheet. Reloading clears your changes.', 'lede'),
      h('details', { class:'record-guide' }, h('summary', {}, 'How do the checks, ratings and reports fit together?'),
        p('A saved check is a row of answers. Body ratings are stored separately and linked by check ID. The map uses rules to illustrate answers, without diagnosing a condition.'),
        p('Google confirms your identity. With Drive permission, this template reads its own sheet and a key in app data. A report is a separate readable copy. Check which earlier answers and symptoms are included before sharing.'),
        h('a',{href:'../how-it-works/'},'How Google sign-in and storage work'), ' · ',
        h('a',{href:'../privacy/'},'Privacy and access')),
      actions(alt('Refresh stored data', () => inspect(true)), btn('Open history', history),
        removeOlderButton()),
      renderInspector(doc, snapshot, { questions, responses: rows, live, events }),
      h('section', { class: 'data-questions', 'aria-labelledby': 'data-questions' },
        h('h3', { id: 'data-questions' }, 'Your questions'),
        p(overridesWords(own.document) + ' Hide, change or add questions: ' + (live ? 'kept in your Google Drive\'s app data for this site.' : 'kept in this tab only in the rehearsal.')),
        questionsFailed && p('Your saved questions could not be read just now, so the template\'s questions are in use. Refresh stored data to try again.', 'warning'),
        actions(alt('Change your questions', yourQuestions))),
      keysSection(),
      agentsSection(),
      ...sheetActions(snapshot),
      importer(),
      // Delete one check, or several (Dinis, 14 Dec 2026), never everything at once; and why the change log has no delete.
      h('section', { class: 'data-delete', 'aria-labelledby': 'data-delete' },
        h('h3', { id: 'data-delete' }, 'Delete a check'),
        p(rows.length ? 'Choose one or more saved checks to delete, for example test checks. You confirm each by its date first; the others stay as they are.' :
          'No saved checks to delete.'),
        rows.length > 0 && actions(alt('Choose checks to delete', () => chooseDelete(inspect))),
        p('Your change log (every answer and rating you changed) has no delete: it only ever adds entries, so you can always see what changed and when. To correct a value, change it, or use Undo in History: the correction is a new entry.', 'hint')));
  }
  // Your keys (B2): the person's two key fingerprints, this device's, the device list and Forget this device.
  function keysSection() {
    const k = keysState;
    const fp = f => h('code', { class: 'fingerprint' }, showFingerprint(f));
    const devices = k?.devices || [];
    return h('section', { class: 'data-keys', 'aria-labelledby': 'data-keys' },
      h('h3', { id: 'data-keys' }, 'Your keys'),
      p('Two key pairs are yours and one belongs to this browser. They let you hand your data to an agent you choose (below), and later will prove which device wrote what. Nothing is shared unless you give an agent access.'),
      p(live ? 'Your own keys are kept in your Google Drive\'s app data for this site, their secret halves encrypted with your data key. This device\'s key is kept in this browser, and its secret half can never be read out, not even by this site. Compare the short codes below to tell keys apart.' :
        'In the rehearsal these keys stay in this tab\'s memory and are gone when you reload.', 'hint'),
      keysFailed && p('Your keys could not be read just now. Refresh stored data to try again.', 'warning'),
      !keysFailed && !k?.person && p(k?.waiting ? 'Your keys are made after your first save.' : 'No keys yet. Refresh stored data to look again.'),
      k?.person && h('dl', { class: 'key-list' },
        h('dt', {}, 'Your key for encryption'), h('dd', {}, fp(k.person.ecdh.fingerprint)),
        h('dt', {}, 'Your key for signing'), h('dd', {}, fp(k.person.ecdsa.fingerprint)),
        h('dt', {}, 'This device'), h('dd', {}, k.device ? fp(k.device.fingerprint) :
          'No key in this browser: it was forgotten. A new one is made the next time you sign in here.')),
      devices.length > 0 && h('h4', {}, 'Your devices'),
      devices.length > 0 && k?.devicesStale === true && k?.devicesUnknown !== true && p('This device list is signed with your key but is older than one this browser has already seen, so someone may have put an old copy back. It is shown only for you to look at; it is not used for anything. Refresh stored data to make a new signed list.', 'warning'),
      devices.length > 0 && k?.devicesStale === true && k?.devicesUnknown === true && p('This device list is signed with your key but is older than one this browser has already seen, and this browser kept no copy of that newer list (it was seen before this site kept one), so nothing is changed in it. Open this site on a device that has the newer list; once this browser reads it, all is as before.', 'warning'),
      devices.length > 0 && k?.devicesUnknown === true && k?.devicesStale !== true && p('This browser could not read what it has seen of your device list before, so it cannot tell whether this list is current. It is shown only for you to look at; nothing is changed in it. Reload the page to try again.', 'warning'),
      devices.length > 0 && k?.devicesTrusted === false && k?.devicesStale !== true && k?.devicesUnknown !== true && p('This device list is not signed with your key, so it may have been changed by someone else. It is shown only for you to look at; it is not used for anything. Refresh stored data to make a new signed list.', 'warning'),
      devices.length > 0 && h('ul', { class: 'device-list' }, devices.map(d => h('li', {},
        h('strong', {}, d.label + (d.current ? ' (this device)' : '')), ' ', fp(d.fingerprint), ' ',
        h('span', {}, d.removed ? 'forgotten ' + checkDate(d.removed) : 'added ' + checkDate(d.added))))),
      k?.device && actions(k?.devicesTrusted === true && devices.some(d => d.current && !d.removed) && alt('Rename this device', renameDevice),
        alt('Forget this device', confirmForgetDevice)),
      p('Each device is named by its browser and system, and the phone\'s model where the browser tells it, never the browser\'s version number (the system\'s name can include its version, such as Windows 11). Rename this device to call it what you like. End session keeps this device\'s key: it names the device, it is not a sign-in. Forget this device deletes it from this browser and marks it forgotten in your list.', 'hint'));
  }
  // Rename this device (Dinis Cruz, 14 Dec 2026: a label for the device): the new name goes into the signed device list.
  async function renameDevice() {
    const now = keysState?.devices?.find(d => d.current);
    if (!now) return inspect();
    const name = input('text', { id: 'device-label', maxlength: 40, spellcheck: 'false', 'aria-describedby': 'device-label-rule' });
    name.value = now.label;
    show(4, 'My data  /  Your keys', 'Rename this device',
      p('The name shows in your device list, signed with your key, so you can tell your devices apart. It stays in your Google Drive\'s app data for this site.', 'lede'),
      h('label', { class: 'field', for: 'device-label' }, 'This device\'s name'),
      name,
      h('p', { class: 'hint', id: 'device-label-rule' }, 'Letters, digits and spaces, up to 40 characters, such as Kitchen tablet.'),
      actions(btn('Save the name', async () => {
        const done = await drive.renameThisDevice(name.value);
        try { keysState = await drive.keys(); keysFailed = false; } catch { keysFailed = true; }
        record('Renamed this device in your device list: ' + done.label + '.');
        await inspect(true);
        alertUser('This device is now called ' + done.label + '.');
      }), alt('Cancel', inspect)));
  }
  async function confirmForgetDevice() {
    const confirm = input('checkbox');
    show(4, 'My data  /  Your keys', 'Forget this device?',
      p('This deletes this device\'s key from this browser and marks it forgotten in your device list. Your checks, your own keys and your other devices are not touched. A new device key is made the next time you sign in here.', 'lede'),
      keysState?.device && p(h('span', {}, 'This device: '), h('code', { class: 'fingerprint' }, showFingerprint(keysState.device.fingerprint))),
      tick(confirm, 'I understand this browser\'s device key will be deleted.'),
      actions(btn('Forget this device', async () => {
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        await drive.forgetThisDevice();
        record('Forgot this device: its key was deleted from this browser and marked forgotten in your device list.');
        await inspect(true);
        alertUser('This device was forgotten. Its key is deleted from this browser.');
      }, 'danger'), alt('Cancel', inspect)));
  }
  // Give an agent access (B6, decided by the owner on 13 Dec 2026): the person pastes or scans the agent's key, checks
  // its fingerprint against what the agent shows, reads what it means, ticks to confirm, and gets the grant as text and
  // a QR code for the agent. One key for all data for now. Marking a grant revoked does not take back the key.
// Review HC74-8: what the data key in a grant opens, in one sentence, here and on /agent-access/.
const AGENT_KEY_COVERS = 'A grant gives the agent your data key, which opens every answer you have saved here, your notes and typed results included.';
const AGENT_WARNING = 'This gives that agent the key to all your health data in this site. Anything it decrypts is sent to that agent\'s provider (for example Anthropic or OpenAI). You cannot take a key back once given; marking it revoked stops this site listing it, and only a key rotation (coming later) shuts it out.';
  // The live Google visit follows the site's configuration, config.agentAccess (v0.5; off by default: cl-1.health.conductor,
  // 14 Dec 09:19Z, the cell's phase-one rule: health data stays in the person's browser and Drive; handing the data key
  // to an AI provider waits for Dinis's decision after a security review). Dinis Cruz decided on 14 Dec 2026: "yes agent
  // access should go live and we need to document it and yes keep that wording": on for this template's own site
  // (site/js/site-settings.mjs), documented at /agent-access/; the shared default stays off. The rehearsal keeps the whole flow, with a
  // fictional agent: its drive store is given agentAccess true in this tab's memory and talks only to the rehearsal's
  // in-memory Google (connectDrive), never to Drive. agent-grants.mjs and qr.mjs load only when agentsOn().
  // Rehearsal and examples follow the site too (cl-1.health.conductor, 14 Dec): shown only with agentAccess, or with
  // agentAccessDemo (this template's own site), and then with a fictional agent in memory only.
  const agentsOn = () => getConfig().agentAccess === true || (!live && getConfig().agentAccessDemo === true);
  // Off: one line and no way to give access. A grant given while access was on (review HC68-1) is still listed, with
  // Mark revoked: the drive store reads an existing grants file only, and loads agent-grants.mjs only when there is one.
  function grantItems(g, list) {
    return h('ul', { class: 'device-list grant-list' }, list.map(x => h('li', {},
      h('strong', {}, x.name), ' ', h('code', { class: 'fingerprint' }, showFingerprint(x.fingerprint)), ' ',
      h('span', {}, 'given ' + checkDate(x.granted) + (x.revoked ? '; marked revoked ' + checkDate(x.revoked) : '')),
      !x.revoked && g.trusted && ' ', !x.revoked && g.trusted && quiet('Mark revoked', () => confirmRevoke(x)))));
  }
  function agentsSection() {
    const g = grantsState;
    const list = g?.grants || [];
    if (!agentsOn()) {
      if (list.length === 0 && !grantsFailed) return p('Agent access is off on this site.', 'note data-agents');
      return h('section', { class: 'data-agents', 'aria-labelledby': 'data-agents' },
        h('h3', { id: 'data-agents' }, 'Agents you gave access'),
        p('Agent access is off on this site.', 'note'),
        grantsFailed && p('Your grants list could not be read just now. Refresh stored data to try again.', 'warning'),
        list.length > 0 && p('These agents were given your data key while agent access was on. No new access can be given here.'),
        list.length > 0 && !g.trusted && p('This grants list is not trusted (not signed with your key, older than one this browser has seen, or this browser could not tell). It is shown only for you to look at.', 'warning'),
        list.length > 0 && grantItems(g, list),
        list.length > 0 && p('Marking a grant revoked stops this site listing it as current. It does not take back a key already given: only rotating your data key does, and that comes later.', 'hint'));
    }
    return h('section', { class: 'data-agents', 'aria-labelledby': 'data-agents' },
      h('h3', { id: 'data-agents' }, 'Give an agent access'),
      p('An AI agent you use (such as Claude or ChatGPT, with access to your Google Drive) can read your encrypted data only if you give it your data key. It is off until you do. The agent shows you its key; you check it here and hand it a grant that only that agent can open.'),
      p(AGENT_KEY_COVERS),
      p(h('a', { href: '../agent-access/' }, 'How agent access works, step by step'), 'hint'),
      !live && p('In the rehearsal everything stays in this tab: use Example agent to try it with a fictional agent.', 'hint'),
      grantsFailed && p('Your grants list could not be read just now. Refresh stored data to try again.', 'warning'),
      g?.waiting && p('Agent access is possible after your first save, once your data key exists.'),
      g?.unknown && !g.stale && list.length > 0 && p('This browser could not read what it has seen of your grants list before, so it cannot tell whether this list is current. It is shown only for you to look at.', 'warning'),
      g?.stale && g.unknown && p('This grants list is signed with your key but is older than one this browser has already seen, and this browser kept no copy of that newer list, so nothing is changed in it. Open this site on a device that has the newer list.', 'warning'),
      g?.stale && !g.unknown && p('This grants list is signed with your key but is older than one this browser has already seen, so someone may have put an old copy back. It is shown only for you to look at; it is not used for anything.', 'warning'),
      g && !g.trusted && !g.stale && !g.unknown && list.length > 0 && p('This grants list is not signed with your key, so it may have been changed by someone else. It is shown only for you to look at.', 'warning'),
      list.length > 0 && grantItems(g, list),
      g && !g.waiting && list.length === 0 && p('No agent has been given access.'),
      actions(g && !g.waiting && alt('Give an agent access', () => agentStart())),
      p('Marking a grant revoked stops this site listing it as current. It does not take back a key already given: only rotating your data key does, and that comes later.', 'hint'));
  }
  async function agentStart(text = '') {
    if (!agentsOn()) return;
    const { createAgentKey } = await loadAgentGrants();
    const area = h('textarea', { id: 'agent-key', rows: 4, spellcheck: 'false', autocomplete: 'off', class: 'agent-key-text' });
    area.value = text;
    const video = h('video', { class: 'agent-scan', muted: true, playsinline: true, hidden: true, 'aria-label': 'Camera view for scanning the agent\'s QR code' });
    let scanning = null;
    const stopScan = () => { scanning?.stop(); scanning = null; video.hidden = true; };
    const scanButton = canScan(doc.defaultView) && h('button', { type: 'button', class: 'secondary', onclick: async () => {
      if (scanning) return stopScan();
      video.hidden = false;
      scanning = scanQr(doc.defaultView, video);
      const found = await scanning.done;
      video.hidden = true;
      scanning = null;
      if (found) { area.value = found; alertUser('Read the agent\'s key from its QR code. Check it below.'); }
      else alertUser('No QR code was read. Paste the key text instead.');
    } }, 'Scan the agent\'s QR code');
    show(4, 'My data  /  Give an agent access', 'Paste the agent\'s key',
      p('Ask the agent to make a key for this session and show it as text or a QR code (docs/agent-access.md in this site\'s source tells an agent how). Paste the whole text here' + (scanButton ? ', or scan its QR code.' : '.'), 'lede'),
      h('label', { class: 'field', for: 'agent-key' }, 'The agent\'s key'),
      area,
      scanButton || p('This browser cannot scan a QR code here, so paste the key text.', 'hint'),
      video,
      !live && actions(alt('Example agent', async () => {
        const made = await createAgentKey('Example agent');
        exampleAgents.set(made.fingerprint, made);
        area.value = made.text;
        record('Made a fictional example agent key in this tab.');
        alertUser('A fictional example agent key was made in this tab. It is not a real agent.');
      })),
      actions(btn('Check this key', () => { stopScan(); return agentCheck(area.value); }), alt('Cancel', () => { stopScan(); return inspect(); })));
  }
  async function agentCheck(text) {
    if (!agentsOn()) return;
    const { parseAgentKey } = await loadAgentGrants();
    let agent;
    try { agent = await parseAgentKey(text); }
    catch { return alertUser('This is not an agent key this site can read. Copy the whole key text the agent shows, or scan its QR code again.'); }
    const confirm = input('checkbox');
    const example = exampleAgents.has(agent.fingerprint);
    show(4, 'My data  /  Give an agent access', 'Check the agent',
      example && p('Example agent: a fictional key made in this tab, for the rehearsal only.', 'note'),
      h('dl', { class: 'key-list' },
        h('dt', {}, 'Name the agent gave'), h('dd', {}, agent.name),
        h('dt', {}, 'Its key\'s fingerprint'), h('dd', {}, h('code', { class: 'fingerprint agent-fingerprint' }, fullFingerprint(agent.fingerprint)))),
      p('Compare these groups with the fingerprint the agent shows. If any group differs, stop: this is not that agent\'s key.', 'lede'),
      h('div', { class: 'agent-warning', role: 'note' }, h('strong', {}, 'Before you continue'), p(AGENT_WARNING)),
      p('Google\'s rules for this site\'s access to your Drive still apply to this site; once the agent holds your key, what it does with your data is between you and that agent\'s provider.', 'hint'),
      tick(confirm, 'I have checked the fingerprint and I want to give this agent the key to all my health data here.'),
      actions(btn('Give access', async () => {
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        if (!agentsOn()) return alertUser('Agent access is off on this site.');
        const made = await drive.grantAgent(text);
        record('Gave an agent access: the data key wrapped to its key, signed with your key, and listed.');
        try { grantsState = await drive.grants(); grantsFailed = false; } catch { grantsFailed = true; }
        return agentGranted(made);
      }, 'danger'), alt('Cancel', inspect)));
  }
  async function agentGranted({ text, agent }) {
    const area = h('textarea', { id: 'agent-grant', rows: 6, readonly: true, spellcheck: 'false', class: 'agent-key-text' });
    area.value = text;
    let figure = null;
    try { figure = await qrFigure(doc, text, 'QR code of the grant for ' + agent.name); } catch { figure = null; }
    const example = exampleAgents.get(agent.fingerprint);
    let opened = null;
    if (example) {
      const { openGrant } = await loadAgentGrants();
      try { opened = (await openGrant(text, example.privateJwk)).length; } catch { opened = 0; }
    }
    show(4, 'My data  /  Give an agent access', 'Hand this grant to ' + agent.name,
      p('Give the agent this text, or let it scan the QR code. Only the agent with fingerprint ' + showFingerprint(agent.fingerprint) + ' can open it. It is listed in your grants.', 'lede'),
      h('label', { class: 'field', for: 'agent-grant' }, 'The grant'),
      area,
      actions(h('button', { type: 'button', class: 'secondary', onclick: async () => {
        try { await doc.defaultView.navigator.clipboard.writeText(text); alertUser('Copied the grant.'); }
        catch { area.select(); alertUser('Select the text and copy it.'); }
      } }, 'Copy the grant')),
      figure ? h('figure', { class: 'agent-qr-box' }, figure.svg, h('figcaption', {}, 'The same grant as a QR code (version ' + figure.version + ').')) :
        p('This grant is too long for a QR code: use the text.', 'hint'),
      example && p(opened === 32 ? 'In this tab, the example agent opened the grant with its own private key: it now holds this rehearsal\'s 32-byte data key and could read every encrypted cell.' :
        'The example agent could not open the grant.', 'note'),
      p(AGENT_KEY_COVERS, 'hint'),
      p(AGENT_WARNING, 'hint'),
      actions(btn('Back to My data', inspect)));
  }
  async function confirmRevoke(grant) {
    const confirm = input('checkbox');
    show(4, 'My data  /  Give an agent access', 'Mark ' + grant.name + ' revoked?',
      p('This marks the grant revoked in your signed grants list, for good: this site will never give that agent key access again. It does NOT take back the key the agent already has. Anything it saved or can still read stays open to it until your data key is rotated, which comes later.', 'lede'),
      p(h('span', {}, 'Agent key: '), h('code', { class: 'fingerprint' }, showFingerprint(grant.fingerprint))),
      tick(confirm, 'I understand the agent keeps the key it was given.'),
      actions(btn('Mark revoked', async () => {
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        grantsState = await drive.revokeGrant(grant.fingerprint);
        grantsFailed = false;
        record('Marked a grant revoked in your grants list. The agent keeps the key it was given.');
        await inspect(true);
        alertUser('Marked revoked. The agent still holds the key it was given.');
      }, 'danger'), alt('Cancel', inspect)));
  }
  // Your questions (B10): hide, change or add questions. Each change applies at once and is saved after a short pause.
  async function yourQuestions() {
    if (!granted) return connectDrive(yourQuestions);
    if (live && !historyReady) await refresh();
    show(4, 'My data  /  Your questions', 'Your questions',
      actions(alt('Back to My data', inspect), alt('Review your answers', review)),
      questionsPanel(doc, h, { own, template: questions, areas: body.map?.areas || [], heading: false,
        links: id => (effective.map ?? body.map)?.questions?.[id] ?? [],
        saving: saveStatus(doc, h, own, { live, signedIn: () => Boolean(owner && granted) }),
        alert: text => { status.textContent = text; }, live }));
  }
  async function connectDrive(next) {
    if (granted) return next();
    if (sim) {
      // Agent access in the rehearsal follows agentsOn() (agentAccess, or agentAccessDemo), in this tab's memory: this
      // store talks to the rehearsal's in-memory Google (sim.driveEnv), never to Drive, and the site's own configuration
      // is not changed. Off on a site without either, so agent-grants.mjs is never loaded there (family profile test).
      drive = createDriveStore({ clientId: sim.driveClientId, env: sim.driveEnv, questions, deviceKeys: simDeviceKeys, deviceName: 'Rehearsal browser',
        config: { ...getConfig(), agentAccess: agentsOn() } });
      owner = await drive.signIn();
      ({ exists } = await drive.grantDrive());
      moment('drive connected');
      granted = true;
      record('Started an in-memory rehearsal. No connection to Google.');
      return next();
    }
    if (!owner || !drive) return login();
    stage('Connecting to Google Drive…', drive.driveGranted ? 'Looking for your saved checks.' : 'Confirm access in the Google window if asked.', 0);
    // From the click, with nothing awaited before it (Safari): grantDrive() asks for the token first when none is held.
    try {
      ({ exists, legacy } = await drive.grantDrive());
    } catch (error) {
      if (error?.code === 'popup_blocked') error.retry = () => connectDrive(next);
      throw error;
    }
    moment('drive connected');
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
  // Delete whole checks the person chooses (Dinis, 13 Dec 2026), for example earlier test checks once real ones exist;
  // from History or My data (Dinis, 14 Dec 2026: "I want to delete a specific one ... where is that thing to delete?").
  // Only the ticked checks go, with their entries for where it hurts; every other check is read back unchanged
  // (drive.removeChecks). The change log is not touched: it only ever appends. back: the page to return to.
  async function chooseDelete(back = displayHistory) {
    await refresh();
    const confirm = input('checkbox');
    const named = h('p', { class: 'note', 'aria-live': 'polite' }, 'No check ticked yet.');
    const confirmText = h('span', {}, 'I understand the ticked checks will be deleted.');
    const ticked = () => boxes.filter(([, b]) => b.checked).map(([r]) => r);
    // The confirmation names each ticked check by its date; changing the ticks asks for it again.
    const name = () => {
      const list = ticked().map(r => checkDate(r.savedAt));
      confirm.checked = false;
      named.textContent = list.length ? 'Ticked: ' + list.join('; ') + '.' : 'No check ticked yet.';
      confirmText.textContent = list.length ? 'I understand ' + (list.length === 1 ? 'the check of ' + list[0] + ' will be deleted.' :
        'these ' + list.length + ' checks will be deleted: ' + list.join('; ') + '.') : 'I understand the ticked checks will be deleted.';
    };
    const boxes = rows.slice().reverse().map(r => [r, input('checkbox', { 'aria-label': 'Delete the check of ' + checkDate(r.savedAt), onchange: name })]);
    show(back === inspect ? 4 : 2, 'Delete checks', 'Which checks should go?',
      p('Tick only the checks to delete, for example test checks. They are removed from your ' + PRODUCT + ' spreadsheet' + (live ? ' in Drive' : ' (simulated)') +
        ', with their entries for where it hurts. Your other checks are not touched.', 'lede'),
      p('Your change log is kept: it only ever adds entries, and nothing here deletes one. A deleted check\'s answers stop counting as your latest values. To correct a value, change it: the correction is a new entry.', 'note'),
      boxes.map(([r, box]) => h('label', { class: 'tick row' }, box, when(r.savedAt, checkSummary(r.answers, r.locked)))),
      named,
      tick(confirm, confirmText),
      p('Google Sheets keeps a version history for a time (File, Version history).', 'hint'),
      actions(btn('Delete ticked checks', async () => {
        const chosen = ticked(), ids = chosen.map(r => r.id);
        if (!ids.length) return alertUser('Tick at least one check to delete.');
        if (!confirm.checked) return alertUser('Tick the box to confirm first.');
        confirm.checked = false;
        lockRows();
        const { removed, rows: after } = await drive.removeChecks(ids);
        setRows(after);
        savedPains = rows.length && drive.pains ? await drive.pains() : {};
        historyReady = true;
        record('Deleted ' + removed + ' ' + (removed === 1 ? 'check' : 'checks') + ' and their entries for where it hurts, then read back the rest.');
        await back();
        alertUser('Deleted ' + (chosen.length === 1 ? 'the check of ' + checkDate(chosen[0].savedAt) : chosen.length + ' checks') + '. ' +
          rows.length + ' ' + (rows.length === 1 ? 'check is' : 'checks are') + ' kept.');
      }, 'danger'), alt('Cancel', back)));
  }
  // "What we know about you" (Dinis, 13 Dec 2026, plan item B4): after sign-in the person sees their data at once,
  // the latest value of every answer with its date and what it was before, and can change one value without answering
  // everything again. Since B14 (Dinis, 14 Dec 2026: "move into a delta more than a new date") a change is one entry in
  // the log, saved at once, not a new check: the value holds until the person changes it.
  async function known() {
    if (!granted) return connectDrive(known);
    if (!historyReady) await refresh(); // read once; an account with no checks is not read again on each visit (B19)
    const now = folded().answers;
    if (!Object.keys(now).length) return start();
    // Every value each answer has had, oldest first, from checks and entries.
    const logged = entryLog.list();
    const inLog = new Set(logged.filter(e => e.source === 'check').map(e => e.checkId));
    const trail = [...rows.filter(r => !inLog.has(r.id)).flatMap(r => fromCheck(r)), ...logged]
      .filter(e => e.kind === 'answer' && e.value !== null).sort((a, b) => Date.parse(a.savedAt) - Date.parse(b.savedAt));
    const since = q => {
      const mine = trail.filter(e => e.target === q.id);
      const v = now[q.id]?.value;
      for (let i = mine.length - 2; i >= 0; i--) {
        if (mine[i].value !== v) return 'was ' + formatValue(q, mine[i].value) + ' on ' + checkDate(mine[i].savedAt);
      }
      return mine.length > 1 ? 'the same each time you gave it' : 'given once';
    };
    const newest = Object.values(now).map(a => a.at).sort().at(-1);
    show(1, live ? 'Signed in  /  Your data' : 'Your data', 'What we know about you',
      p('The latest value of each answer, from ' + rows.length + ' saved ' + (rows.length === 1 ? 'check' : 'checks') +
        ' and every change since, the last on ' + longDate(newest) + '. Change any one value: it is saved at once, and the others stay as they are.', 'lede'),
      actions(btn('Add information', newCheck), alt('Open history', history)),
      groups.map(g => h('section', { class: 'known', 'aria-label': g.name },
        title(g.name),
        h('dl', { class: 'known-list' }, g.questions.map(q => [
          h('dt', {}, q.text),
          h('dd', {}, h('div', {}, h('strong', {}, now[q.id] ? formatValue(q, now[q.id].value) : 'Not answered yet'), ' ',
            now[q.id] && h('span', { class: 'hint' }, since(q) + ' · ' + checkDate(now[q.id].at))),
            changeButton(q))])))));
    bodyFrom({ answers: latestAnswers() }, 'From your latest values, ' + checkDate(newest) + '.');
  }
  // Each Change names its answer for a screen reader's list of buttons; the visible word stays short.
  function changeButton(q) {
    const b = quiet('Change', () => changeOne(q));
    b.setAttribute('aria-label', 'Change: ' + q.text);
    return b;
  }
  // One value, saved as an entry as soon as it is chosen (a number when it is complete), with a live status beside it.
  function changeOne(q) {
    const was = folded().answers[q.id];
    let value = was?.value;
    const pick = v => {
      if (v === undefined || (v === null && q.type !== 'text')) return;
      if (!validateAnswers([q], { [q.id]: v }).ok) return alertUser(refusal(q, v));
      value = v;
      status.textContent = '';
      answerChanged(q, v);
    };
    const control = answerControl(q, value, pick);
    show(1, 'Your data  /  Change one value', q.section,
      p((was ? 'Now: ' + formatValue(q, was.value) + ', from ' + longDate(was.at) + '. ' : '') +
        'Your change is saved as soon as you choose it, as an entry in your change log. Every other value stays as it is.', 'lede'),
      control,
      saving(),
      actions(btn('Done', known), alt('Every change', () => everyChange({ target: 'answer:' + q.id }))));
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
    if (live) stage('Opening saved checks…', 'Reading and decrypting your answers in this tab.', 1);
    setRows(await drive.history());
    moment('history read', rows.length + olderRows.length);
    record('Read ' + rows.length + ' saved checks for this account.' + (olderRows.length ? ' ' + olderRows.length + ' older checks are locked (older format).' : ''));
    if (live && rows.length && drive.pains) stage('Loading body map entries…', 'Matching past ratings to saved checks.', 2);
    savedPains = rows.length && drive.pains ? await drive.pains() : {};
    if (rows.length && drive.pains) moment('ratings read');
    historyReady = true;
    await loadQuestions();
    await loadEntries();
    await loadKeys();
  }
  // Your keys (B2): made at the first Drive connection once the account has a data key (after its first save), then
  // only read. A failure does not stop the checks from opening: My data says so. force: read again (My data).
  async function loadKeys(force = false) {
    if (!drive?.keys || (!force && keysState?.person && keysState.device)) return;
    try { keysState = await drive.keys(); keysFailed = false; moment('keys read'); }
    catch { keysFailed = true; }
    // With agent access off too (review HC68-1): the drive store then only looks for an existing grants file.
    if (!force || !drive.grants) return;
    try { grantsState = await drive.grants(); grantsFailed = false; }
    catch { grantsFailed = true; }
  }
  // The person's own questions (B10), read before the change log so the entries that answer them are read as valid.
  // A file that cannot be read does not stop the checks from opening: the template's questions are used, and My data
  // says so. Nothing is written over it.
  async function loadQuestions() {
    attachEntries();
    if (!own.attached) return;
    await body.ready;
    try { await own.load(); questionsFailed = false; }
    catch { questionsFailed = true; }
  }
  // The change log (B14): from Drive once it is connected; entries made before then are saved now. A log that cannot
  // be read does not stop the checks from opening: History says so.
  async function loadEntries() {
    attachEntries();
    if (!entryLog.attached) return;
    if (live) stage('Loading your change log…', 'Reading and decrypting every saved change in this tab.', 3);
    try {
      await entryLog.load();
      moment('entries read', entryLog.list().length);
      entriesFailed = false;
      entriesLoaded = true;
    } catch {
      entriesFailed = true;
      entriesLoaded = false;
    }
  }
  function setRows(all) {
    storedView = null; // My data reads the sheet again: the checks were read again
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
    // A check holds the template's questions only (B10: answers to the person's own questions are entries).
    pending ||= { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: live ? visitLabel : SYNTHETIC_LABEL,
      answers: Object.fromEntries(questions.map(q => [q.id, answers[q.id]])) };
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
    activity('check-saved');
    await savePainsFor(stored);
    checkEntries(stored, savedPains[stored.id] || []);
    body.reset();
    lastRating = null;
    // A new rating after a verified save must open a new draft on Review.
    // Keep the verified row as the explicit report source until a new draft starts.
    draftBegun = quick = false;
    pending = activeDraft = null;
    answers = {};
    index = 0;
    savedCheck(stored);
  }
  // A saved check is in the change log too: one entry per answer and per rating, with the check's id, so the log
  // holds every value the person gave and when (B14). Saved after the usual pause, like any other entry.
  function checkEntries(check, pains) {
    const before = folded(check.id);
    for (const q of questions) {
      remember({ kind: 'answer', target: q.id, value: check.answers[q.id], previous: before.answers[q.id]?.value ?? null, source: 'check', checkId: check.id });
    }
    for (const e of pains) {
      const previous = before.pains.find(x => x.area === e.area && x.kind === e.kind)?.level ?? null;
      remember({ kind: 'pain', target: e.area, symptom: e.kind, value: e.level, previous, source: 'check', checkId: check.id });
    }
    record('Recorded the check\'s answers in the change log.');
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
      rows.length > 0 && dashboard(doc,h,points()),
      trends(),
      measures(),
      actions(alt('Refresh history', async () => { await refresh(); displayHistory(); }), alt('View spreadsheet', inspect)),
      rows.slice().reverse().map((r, i) => box('row', when(r.savedAt, checkSummary(r.answers, r.locked)),
        alt('Open check ' + (rows.length - i), () => savedCheck(r)))),
      olderRows.slice().reverse().map(r => box('row', when(r.savedAt, 'Locked (older format)'))),
      changes({ limit: 10 }),
      actions(btn('New check', () => freshStart(() => { answers = {}; pending = current = null; selected.clear(); index = 0; start(); })),
        Object.keys(answers).length ? alt('Review current answers', review) : alt('Fill with sample answers', sample)),
      removeOlderButton() && actions(removeOlderButton()),
      rows.length > 0 && actions(alt('Delete checks', () => chooseDelete(displayHistory))));
    if (rows.length) bodyFrom(rows.at(-1), 'From your latest saved check, ' + checkDate(rows.at(-1).savedAt) + '.');
  }

  // The questions the change log names: the person's, and each of their own known only from before (kept, review HC62-2).
  const named = () => [...effective.all, ...effective.history.filter(q => q.recorded && !effective.all.some(x => x.id === q.id))];
  // Every change (B14, Dinis, 14 Dec 2026: "visualize that, like a change control ... I can see every single entry that
  // I added"): the audit trail of every answer and rating, newest first, with what it was before and where it came from.
  function changes(options = {}) {
    return changeLog(doc, h, {
      entries: entryLog.list(), checks: rows, pains: savedPains, questions: named(), areas: body.map?.areas || [],
      live, failed: entriesFailed, memory: !live, skipped: entryLog.skipped.length, ...options,
      undo: e => run(async () => {
        undoEntry(e);
        await (options.limit ? displayHistory() : everyChange(options));
        status.textContent = 'Undone: a new entry puts back the value before.';
      }),
      all: options.limit ? () => run(() => everyChange()) : null,
    });
  }
  async function everyChange(options = {}) {
    if (!granted && live) return connectDrive(() => everyChange(options));
    if (live && !historyReady) await refresh();
    show(2, 'Private history', 'Change log',
      actions(alt('Back to your checks', displayHistory), live && alt('Refresh', async () => { await refresh(); return everyChange(options); })),
      changes({ ...options, limit: 0 }));
  }

  function sharing() {
    if (!shareOn) return displayHistory();
    if (shares.length) return manageShares();
    if (!current && granted && !historyReady) return refresh().then(selectReport);
    return selectReport();
  }
  // What sharing does, in plain words, before anything is chosen (Dinis, 14 Dec 2026: "it looks like you're actually
  // going to share with another Gmail account. So we need to explain better what we actually are sharing"). Only what
  // the code does: report-file.mjs shareSnapshot creates one text file in the person's Drive and gives the typed
  // address a reader permission on it, with no notification email; revokeShare removes that permission only.
  function shareExplained() {
    return h('details', { class: 'record-guide share-explained', open: true },
      h('summary', {}, 'What happens when you share'),
      h('ul', {},
        h('li', {}, 'A new, readable text file is created in ' + (live ? 'your own Google Drive (My Drive), named like “Synthetic Health Check ' + new Date().toISOString().slice(0, 10) + '.txt” (the date in UTC, as the file name uses).' :
          'the simulated Drive in this tab. In the Google visit it is a file in your own Drive.')),
        h('li', {}, 'It lists only the answers you tick from this check. Its last line is a link to this site’s doctor view, and the link itself carries those answers.'),
        h('li', {}, 'Select all also sends your history: the same questions from your earlier saved checks, and your ratings for where it hurts from each check. It goes with the link because the doctor needs the trend over time, not one day. You can untick your history, or any answer, before you share, and the next screen shows exactly what the link carries: each answer and rating from this check, and each earlier check with its date, its answers and its ratings.'),
        h('li', {}, 'One link holds at most ' + MAX_CHECKS + ' checks and ' + MAX_CHARS.toLocaleString('en-GB') + ' characters. With a longer history, the most recent earlier checks that fit go with it, and this screen says how many.'),
        h('li', {}, 'The Google account you type gets read access to that one file, as a Drive reader. It does not get your private spreadsheet, your key, your other answers or your Google account.'),
        h('li', {}, 'The link is not encrypted: anyone who gets it, or finds it where it was kept (a forwarded email, a chat, browser history), can read everything it carries, your history included. Give it only to the person you mean it for.'),
        h('li', {}, 'No email is sent. You copy the link and give it to the reader yourself.'),
        h('li', {}, 'The reader can download or copy the file. Revoking access later stops them opening it, but cannot recall a copy they already made. The file stays in your Drive until you delete it there.')),
      h('a', { href: '../privacy/' }, 'Privacy and access'));
  }
  // Entries newer than the newest saved check (T-18 point 6): a report carries checks only, so say that a new check
  // is needed to include them, with a way to Review. Imported measurements are not part of a check and are left out.
  const shortDay = s => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short',
    ...(new Date(s).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  function laterEntries(check, words = 'This check') {
    const newest = rows.at(-1);
    if (!newest || !check) return null;
    const since = Date.parse(newest.savedAt);
    if (!points().some(pt => pt.kind === 'entry' && !pt.measures?.length && Date.parse(pt.savedAt) > since)) return null;
    return h('p', { class: 'note share-later' }, words + ' is from ' + shortDay(check.savedAt) + '. Save a new check to include later entries. ',
      quiet('Go to Review', review));
  }
  // What goes with the answers ticked now (T-18 point 6), counted from the payload fitPayload makes for this choice,
  // as the preview's describePayload words it: "1 answer · 2 ratings · 0 earlier checks".
  function selectionWords() {
    if (!selected.size) return 'No answer ticked yet.';
    const data = fitPayload(questions, rows, current, selected, savedPains, include).data;
    const now = data.c.at(-1), n = Object.keys(now.a).length, r = now.p?.length ?? 0, e = data.c.length - 1;
    return 'Goes with this selection: ' + n + (n === 1 ? ' answer' : ' answers') + ' · ' + r + (r === 1 ? ' rating' : ' ratings') +
      ' · ' + e + (e === 1 ? ' earlier check' : ' earlier checks') + '.';
  }
  function selectReport() {
    if (!current) {
      show(3, 'Reports', 'Choose a saved check',
        p(rows.length ? 'Choose a check to preview. Nothing is shared until you confirm access.' :
          'Save a check or open one from history to select answers for a separate report.'),
        laterEntries(rows.at(-1), 'Your newest check'),
        rows.length > 0 && shareExplained(),
        rows.slice().reverse().map((r,i) => box('row', when(r.savedAt,checkSummary(r.answers,r.locked)),
          btn('Choose check ' + (rows.length-i), () => { current = r; selected.clear(); include = { ...SHARE_DEFAULT }; selectReport(); }))),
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
    // Every answer in one tick (Dinis, 14 Dec 2026: "I should be able to click on all of them to share all of it, a
    // checkbox"), and with them the history (Dinis, 14 Dec 2026: "yes select all should include the saved checks since
    // it is important for the doctor to have the history"). It follows the ticks below: ticked when every answer and
    // the history are, part-ticked when some are.
    const before = Math.max(0, rows.findIndex(r => r === current || (r.id && r.id === current.id)));
    // A text answer (v0.8) is shared only when the person ticks it: Select all, and the counts made for it, leave notes out.
    const shareable = questions.filter(q => q.type !== 'text'), every = () => new Set(shareable.map(q => q.id));
    const ticks = [];
    const pastTick = before > 0 && input('checkbox', { name: 'share-history', checked: include.earlier === true,
      onchange: e => { include = { ...include, earlier: e.target.checked }; sync(); } });
    const whole = () => shareable.every(q => selected.has(q.id)) && (!pastTick || include.earlier);
    const all = input('checkbox', { name: 'all-answers', checked: whole(),
      onchange: e => {
        for (const [q, box] of ticks) {
          if (q.type === 'text') continue; // a note stays as the person ticked it
          box.checked = e.target.checked; e.target.checked ? selected.add(q.id) : selected.delete(q.id);
        }
        if (pastTick) { pastTick.checked = e.target.checked; include = { earlier: e.target.checked, pains: e.target.checked || include.pains }; }
        sync();
      } });
    // How much of the history one link holds, for the answers ticked now (every answer while none is ticked). The two
    // labels count the earlier checks that go, after fitPayload's limits, not every earlier check (review HC71-2).
    const fits = h('p', { class: 'note share-fit', 'aria-live': 'polite' });
    const goes = h('p', { class: 'note share-goes', 'aria-live': 'polite' });
    const allWords = h('span', {}), pastWords = h('span', {});
    const checksWords = n => n === 1 ? '1 earlier check' : n + ' earlier checks';
    // Under each note's tick (review HC74-4): with the history included, ticking the note also sends the note of each
    // earlier check the link carries, so those are listed in full with their dates (oldest first), as text nodes, as the
    // review screen lists every earlier check (HC71-1). Counted after fitPayload's limits, with this note ticked.
    const earlierNotes = [];
    const fillNotes = () => {
      for (const [q, slot] of earlierNotes) {
        if (!pastTick || !include.earlier) { slot.replaceChildren(); continue; }
        const made = fitPayload(questions, rows, current, new Set([...selected, q.id]), savedPains, include);
        const notes = earlierChecks(made.data).flatMap(c => c.answers.filter(([id, v]) => id === q.id && typeof v === 'string').map(([, v]) => [c.date, v]));
        slot.replaceChildren(...(notes.length ? [
          p('Ticked, this also sends your ' + (notes.length === 1 ? 'note from 1 earlier check' : 'notes from ' + notes.length + ' earlier checks') + ', oldest first:', 'hint'),
          h('ul', { class: 'share-earlier-notes' }, notes.map(([date, v]) => h('li', {}, h('strong', {}, date), ' ', h('span', { class: 'share-note' }, formatValue(q, v)))))] :
          [p('Your earlier checks in the link have no note for this question.', 'hint')]));
      }
    };
    const sync = () => {
      all.checked = whole();
      all.indeterminate = !all.checked && selected.size > 0;
      goes.textContent = selectionWords();
      fillNotes();
      if (!pastTick) return;
      const fit = fitPayload(questions, rows, current, selected.size ? selected : every(), savedPains, { ...include, earlier: true });
      const allFit = fitPayload(questions, rows, current, every(), savedPains, { ...include, earlier: true });
      allWords.textContent = 'Select all: the ' + shareable.length + ' answers from this check and your history (' + checksWords(allFit.included) +
        ', with your ratings for where it hurts)';
      pastWords.textContent = 'Include your history: the same questions from your ' + checksWords(fit.included) + ', so the doctor sees the trend';
      fits.textContent = !include.earlier ? 'Your history is not included: the link carries this check only.' :
        fit.limited ? 'One link holds at most ' + MAX_CHECKS + ' checks and ' + MAX_CHARS.toLocaleString('en-GB') + ' characters, so the ' +
          fit.included + ' most recent of your ' + fit.available + ' earlier checks go with it. The older ones stay in your history.' :
        'All ' + (fit.available === 1 ? '1 earlier check goes' : fit.available + ' earlier checks go') + ' with it.';
    };
    const answerTick = q => {
      const box = input('checkbox', { name: q.id, checked: selected.has(q.id),
        onchange: e => { e.target.checked ? selected.add(q.id) : selected.delete(q.id); sync(); } });
      ticks.push([q, box]);
      if (q.type === 'text') {
        const slot = h('div', { class: 'share-earlier-note', 'aria-live': 'polite' });
        earlierNotes.push([q, slot]);
        return tick(box, h('span', {}, q.text + '  ', h('span', { class: 'share-note' }, formatValue(q, current.answers[q.id])),
          p('Your own words, in full: not part of Select all. Tick it to share it.', 'hint'), slot));
      }
      return tick(box, q.text + '  ' + formatValue(q, current.answers[q.id]));
    };
    sync();
    show(3, 'Report  /  1 of 2', 'What can the reader see?',
      p('Choose which answers to share. Nothing is shared until you review the exact report on the next screen and confirm.', 'lede'),
      shareExplained(),
      p('Saved · ' + checkDate(current.savedAt)),
      laterEntries(current),
      rows.length > 1 && quiet('Choose another check', () => { current = null; selected.clear(); include = { ...SHARE_DEFAULT }; selectReport(); }),
      field('Test doctor’s Google account email address', to),
      box('select-all', tick(all, pastTick ? allWords : 'Select all ' + shareable.length + ' answers from this check'),
        goes,
        pastTick && tick(pastTick, pastWords),
        pastTick && fits),
      groups.map(g => box('section', title(g.name), g.questions.map(answerTick))),
      problem,
      actions(btn('Preview report', preview), alt('Clear selection', () => { selected.clear(); selectReport(); })));
  }
  // The review screen. The two ticks (as chosen on the first screen, both on by default) rebuild the link and the text
  // at once, so what is shown is what is shared: the report, and in plain words what its encoded link carries (review
  // M1, informed consent), with how many earlier checks fit when the history is longer than one link holds.
  // R9-01: a tick updates the report, its link and the words in place, so keyboard focus stays on the tick; each
  // change still clears the confirmation tick. R9-02: the history tick is offered only when there are earlier checks,
  // and the ratings tick only when a check the link can carry has an entry for where it hurts, so the line then says
  // "nothing about where it hurts" without a tick that has nothing to include.
  function preview() {
    let text, target, payload, fit;
    const build = choice => {
      const made = fitPayload(questions, rows, current, selected, savedPains, choice);
      return [made.data, reportText(questions, current, selected, doctorLink(made.data)), made];
    };
    const fitWords = made => made.limited ? 'One link holds at most ' + MAX_CHECKS + ' checks and ' + MAX_CHARS.toLocaleString('en-GB') +
      ' characters: it carries the ' + made.included + ' most recent of your ' + made.available + ' earlier checks.' : '';
    try {
      try { target = recipientEmail(recipient); } catch (err) {
        reportProblem?.(err.message === 'Enter one test email address.' ?
          'Enter the test doctor’s email address above, then press Preview report again.' : err.message, true);
        throw err;
      }
      [payload, text, fit] = build(include);
    } catch (err) {
      if (!target) return alertUser(err.message);
      reportProblem?.(err.message);
      return alertUser(err.message);
    }
    const report = pre(text), words = p(describePayload(payload), 'note'), limit = p(fitWords(fit), 'note share-fit');
    // Each earlier check the link carries, in full (review HC71-1): its date, every answer with the question's words and
    // its readable value, and each rating for where it hurts, with the same words as this check's. Built as text nodes.
    const past = h('div', { class: 'share-earlier' });
    const byId = new Map(questions.map(q => [q.id, q]));
    const fillPast = data => {
      const checks = earlierChecks(data);
      past.replaceChildren(...(checks.length ? [
        p('What each earlier check in the link carries (' + (checks.length === 1 ? '1 check' : checks.length + ' checks') + ', oldest first):', 'note'),
        h('ul', {}, checks.map(c => h('li', {}, h('strong', {}, c.date),
          h('ul', {},
            c.answers.map(([id, v]) => h('li', {}, (byId.get(id)?.text ?? id) + ': ' + (byId.has(id) ? formatValue(byId.get(id), v) : String(v)))),
            c.answers.length ? null : h('li', {}, 'No answers'),
            h('li', {}, c.pains.length ? 'Where it hurts: ' + c.pains.join(', ') : 'Nothing about where it hurts')))))] : []));
    };
    fillPast(payload);
    const confirm = input('checkbox');
    // The ratings tick is offered when this check, or an earlier one the link can carry, has a rating for where it hurts.
    const at = rows.findIndex(r => r === current || (r.id && r.id === current.id));
    const rated = r => (savedPains[r.id] ?? []).some(e => KINDS.includes(e?.kind));
    const hasPains = rated(current) || (include.earlier && at > 0 && rows.slice(0, at).some(rated));
    const option = (key, label) => tick(input('checkbox', { checked: include[key], onchange: e => {
      const choice = { ...include, [key]: e.target.checked };
      try { [payload, text, fit] = build(choice); } catch (err) {
        e.target.checked = !e.target.checked;
        return alertUser(err.message);
      }
      include = choice;
      report.textContent = text;
      words.textContent = describePayload(payload);
      fillPast(payload);
      limit.textContent = fitWords(fit);
      confirm.checked = false;
    } }), label);
    show(3, 'Report  /  2 of 2', 'Review the exact report',
      p('Reader · ' + target, 'note'), report, words, past, limit,
      at > 0 && option('earlier', 'Include your history (earlier checks)'), hasPains && option('pains', 'Include your ratings for where it hurts'),
      box('warning share-steps', p('When you grant read access:'), h('ul', {},
        h('li', {}, 'A new readable text file with exactly the report above is created in ' + (live ? 'your own Google Drive.' : 'the simulated Drive in this tab.')),
        h('li', {}, 'The Google account ' + target + ' can read that one file. It gets nothing else: not your spreadsheet, your other answers or your key.'),
        h('li', {}, 'No email is sent. Copy the link and give it to the reader yourself.'),
        h('li', {}, 'The reader can download or copy it. Revoking access later stops them opening the file, but cannot recall a copy they already made.'))),
      tick(confirm, 'I control this test address and these answers are fictional.'),
      actions(btn('Grant read access', async () => {
        if (!confirm.checked) return alertUser('Confirm the test address and fictional answers first.');
        confirm.checked = false;
        const shared = await drive.shareSnapshot({ recipient: target, text });
        record('Created a separate readable report and granted one account access.');
        activity('report-shared');
        shares.unshift({ ...shared, text, recipient: target });
        selected.clear();
        include = { ...SHARE_DEFAULT };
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
