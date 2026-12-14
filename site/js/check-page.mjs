// Check and visit use the same Drive sheet. Opening history never initialises a file.
import { config } from '../api/latest/config.js';
import { loadQuestions, renderForm, validateAnswers, collectAnswers, fillForm, showErrors } from '../api/latest/questionnaire.mjs';
import { createStore } from '../api/latest/store.mjs';
import { createUserKey, unwrapUserKey, MIN_PASSPHRASE_LENGTH } from '../api/latest/crypto.mjs';
import { syntheticUsers } from '../api/latest/synthetic.mjs';
import { renderSummary, renderHistory, toCSV, toJSON, download } from '../api/latest/results.mjs';
import { loadGis } from '../api/latest/gis.mjs';
import { renderInspector } from './inspector.mjs';

const $ = (id) => document.getElementById(id);
const status = (text) => { $('status').textContent = text; };
const googleStatus = (text) => { $('google-status').textContent = text; };
const MODE_TEXT = {
  demo: 'This page keeps a temporary sheet in memory. Reloading clears it.',
  google: 'Saving adds a row to your own Drive spreadsheet. Use test data only.',
};

export async function openHistory(store, pass) {
  store.useKey(null);
  await store.grantDrive({ create: false });
  const wrapped = await store.loadKey();
  if (!wrapped) {
    if ((await store.listResponses()).length) throw Error('Missing recovery key.');
    return [];
  }
  const key = await unwrapUserKey(wrapped, pass, store.keyOwner);
  store.useKey(key);
  try {
    return await store.listResponses();
  } catch (error) {
    store.useKey(null);
    throw error;
  }
}

export async function main() {
  const questions = await loadQuestions();
  const box = $('questions');
  const passphrase = $('passphrase');
  const modes = document.querySelectorAll('input[name="mode"]');
  const people = syntheticUsers(questions, 20, 2026);
  let store, filled, next = 0, busy = false;
  const panel = $('inspector-host');
  const advanced = $('advanced');
  const dataStatus = text => { $('data-status').textContent = text; };
  const clearInspector = () => {
    panel.replaceChildren();
    advanced.hidden = true;
    advanced.open = false;
    $('review-save').hidden = true;
    dataStatus('');
  };
  const inspect = async (events, responses = [], expand = true) => {
    const snapshot = await store.inspectStorage();
    panel.replaceChildren(renderInspector(document, snapshot, {
      questions, responses: store.key ? responses : [], live: store.mode === 'google', events,
    }));
    advanced.hidden = false;
    advanced.open = expand;
    $('review-save').hidden = false;
    return snapshot.rows.length;
  };
  const controls = () => {
    const signedIn = Boolean(store?.user);
    const live = store?.mode === 'google';
    $('mode-switch').disabled = busy;
    $('check').inert = busy;
    advanced.inert = busy;
    $('key-settings').disabled = busy || !signedIn;
    $('inspect').disabled = busy || !signedIn;
    $('google-sign-in').disabled = busy || !globalThis.google?.accounts?.oauth2;
    $('google-sign-out').disabled = busy;
    $('open-history').disabled = busy || !signedIn;
    $('export-json').disabled = $('export-csv').disabled = busy || !signedIn || !store?.key;
    $('google-info').hidden = live && signedIn;
    $('inspect').textContent = live ? 'Inspect Drive without saving' : 'Inspect demo storage';
    $('inspect-hint').textContent = live
      ? (signedIn ? 'See the sheet and app data files without a passphrase. Encrypted cells stay locked until you open history.' : 'Sign in to inspect your files or open a previous check.')
      : 'Inspect the demo sheet without saving or entering a passphrase.';
  };

  // Serialise all account changes and operations, including a pending consent prompt.
  const run = async (fn, fallback) => {
    if (busy) return;
    busy = true;
    controls();
    try {
      await fn();
    } catch (err) {
      let message = fallback || 'Could not complete this step. Check your account and passphrase. Open history before retrying a save.';
      if (err.code === 'popup_blocked') {
        // Safari: the token request runs in the click itself (store.signIn and grantDrive await nothing before it),
        // so a block here is rare; the same button is a fresh tap.
        message = 'Google\'s window was blocked. Tap the button again to open it. Your answers remain in this tab.';
      } else if (err.code === 'gis_missing') {
        message = 'Google sign-in did not load. Check the connection, then reload the page.';
      } else if (['sign_in_cancelled', 'sign_in_refused', 'scope_missing', 'scope_refused'].includes(err.code)) {
        message = 'Google consent was cancelled or incomplete. Your answers remain in this tab.';
      } else if (err.code === 'account_mismatch' || err.code === 'not_signed_in' || err.status === 401) {
        await setMode('google');
        message = 'Please sign in again and use the same account for both prompts.';
      } else if (['key_open_failed', 'passphrase_missing', 'passphrase_too_short'].includes(err.code)) {
        message = 'Could not unlock history. Check the original passphrase or recovery phrase.';
      }
      dataStatus(message);
      if (store?.mode === 'google') googleStatus(message);
      status(message);
    } finally {
      busy = false;
      controls();
      for (const r of modes) r.checked = r.value === store?.mode;
    }
  };

  const clearResults = () => {
    clearInspector();
    $('results').hidden = true;
    $('summary').replaceChildren();
    $('history-box').replaceChildren();
  };
  const setMode = async mode => {
    clearResults();
    passphrase.value = '';
    filled = null;
    next = 0;
    $('fill-status').textContent = '';
    renderForm(box, questions);
    status('');
    googleStatus('');
    const previous = store;
    store = createStore({ ...config, mode }, questions);
    $('mode').textContent = MODE_TEXT[store.mode];
    const google = store.mode === 'google';
    $('main').setAttribute('data-mode', store.mode);
    $('mode-label').textContent = google ? 'Google Drive' : 'Demo';
    $('google-panel').hidden = $('open-history').hidden = !google;
    $('google-sign-in').hidden = false;
    // The simulated credit meter is for demo mode only.
    const credit = document.getElementById('hc-credit');
    if (credit) credit.hidden = google;
    $('google-sign-out').hidden = true;
    if (previous) await previous.signOut();
    if (!google) {
      await store.signIn();
      renderHistory($('history-box'), questions, []);
      status('Demo mode. Ready.');
      return;
    }
    $('history-box').textContent = 'Sign in and open history to see saved checks.';
    googleStatus('Loading Google sign-in...');
    try {
      await loadGis();
      googleStatus('Ready to sign in.');
    } catch {
      googleStatus('Google sign-in is unavailable. Check your connection and try again.');
    }
  };

  for (const r of modes) {
    r.addEventListener('change', () => { if (r.checked) return run(() => setMode(r.value)); });
  }
  $('google-sign-in').addEventListener('click', () => run(async () => {
    if (store.mode !== 'google' || store.user) return;
    const me = await store.signIn();
    status('');
    googleStatus(`Signed in as ${me.email}. Inspect Drive or unlock your history below.`);
    $('google-sign-in').hidden = true;
    $('google-sign-out').hidden = false;
    $('data-title').focus?.();
  }));
  $('google-sign-out').addEventListener('click', () => run(() => setMode('google')));

  $('review-save').addEventListener('click', () => { advanced.open = true; });
  $('inspect').addEventListener('click', () => run(async () => {
    if (!store.user) return;
    clearResults();
    dataStatus('Reading stored data…');
    await store.grantDrive({ create: false });
    const rows = store.key ? await store.listResponses() : [];
    const count = await inspect(['Read the stored sheet and checked for a wrapped key. No files were changed.'], rows);
    if (store.key) renderHistory($('history-box'), questions, rows);
    else $('history-box').textContent = count ? 'Enter your phrase and open history to see saved checks.' : 'No saved checks yet.';
    if (store.mode === 'google') googleStatus(`Signed in as ${store.user.email}.`);
    dataStatus(count ? 'Storage inspected. Nothing was written.' : 'No saved checks yet. Nothing was written.');
    status('');
  }, 'Could not inspect storage. Check the connection and your Drive files. Nothing was written.'));

  $('open-history').addEventListener('click', () => run(async () => {
    if (!store.user || store.mode !== 'google') return;
    clearResults();
    const pass = passphrase.value;
    passphrase.value = '';
    dataStatus('Opening history…');
    const rows = await openHistory(store, pass);
    googleStatus(`Signed in as ${store.user.email}.`);
    renderHistory($('history-box'), questions, rows);
    const message = rows.length ? 'Opened history without saving. Inspect storage for a readable preview of each row.' : 'No saved checks yet. Nothing was written.';
    dataStatus(message);
    status(message);
    $('history-title').focus();
  }));

  $('fill').addEventListener('click', () => {
    if (busy) return;
    const { person, response } = people[next++ % people.length];
    fillForm(box, questions, response.answers);
    if (store.mode === 'demo' && !passphrase.value) passphrase.value = person.passphrase;
    filled = person;
    $('fill-status').textContent = `Filled with ${person.label}. Every answer is made up.`;
  });
  box.addEventListener('input', (e) => { if (e.isTrusted) filled = null; });
  box.addEventListener('change', (e) => { if (e.isTrusted) filled = null; });

  $('check').addEventListener('submit', e => {
    e.preventDefault();
    if (busy) return;
    if (!store.user) {
      status('Please sign in with Google first or choose demo mode.');
      $('google-sign-in').focus();
      return;
    }
    const answers = collectAnswers(box, questions);
    const v = validateAnswers(questions, answers);
    showErrors(box, questions, v.errors);
    if (!v.ok) { status(`Please check ${v.errors.length} answers.`); return; }
    const pass = passphrase.value;
    if (!store.key && [...pass].length < MIN_PASSPHRASE_LENGTH) {
      status(`Please enter your test passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
      dataStatus(`Enter a test passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters to save.`);
      passphrase.focus();
      return;
    }
    return run(async () => {
      // Save may initialise an empty sheet after an earlier read-only grant.
      clearResults();
      status('Saving your check…');
      const events = [];
      await store.grantDrive();
      if (!store.key) {
        const stored = await store.loadKey();
        if (stored) store.useKey(await unwrapUserKey(stored, pass, store.keyOwner));
        else {
          const made = await createUserKey(pass, store.keyOwner);
          await store.saveKey(made.wrapped);
          events.push('Saved the wrapped key in app data.');
          store.useKey(made.key);
        }
      }
      if (store.mode === 'google') passphrase.value = '';
      const resp = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: filled ? filled.label : 'Test entry (typed by hand)', answers };
      await store.saveResponse(resp);
      if (store.mode === 'google') googleStatus(`Signed in as ${store.user.email}.`);
      events.push('Added one row. Four answers are encrypted and 14 remain readable.');
      renderSummary($('summary'), questions, resp);
      $('results').hidden = false;
      try {
        const rows = await store.listResponses();
        renderHistory($('history-box'), questions, rows);
        await inspect(events, rows, false);
        status('Saved one row. Open the inspector to see what changed.');
        dataStatus('Saved one check. Expand the inspector to see the cells as saved.');
      } catch (err) {
        if (err.status === 401 || err.code === 'not_signed_in') {
          await setMode('google');
          googleStatus('Saved one row. Sign in again to inspect it.');
          return;
        }
        status('Saved one row. The storage view could not refresh. Inspect storage before trying another save.');
      }
      $('results-title').focus();
    });
  });

  const exportAs = async kind => {
    if (!store.user || !store.key) return status('Unlock your history first.');
    const list = await store.listResponses();
    if (!list.length || list.some(row => row.locked.length)) return status('No unlocked checks to export.');
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'json') download(document, `health-check-${stamp}.json`, toJSON(questions, list), 'application/json');
    else download(document, `health-check-${stamp}.csv`, toCSV(questions, list), 'text/csv');
    status(`Exported ${list.length} response${list.length === 1 ? '' : 's'} as ${kind.toUpperCase()} on this device.`);
  };
  for (const kind of ['json', 'csv']) {
    $('export-' + kind).addEventListener('click', () => run(() => exportAs(kind)));
  }

  await run(() => setMode(config.mode === 'google' ? 'google' : 'demo'));
  $('save').disabled = false;
  $('fill').disabled = false;
}

if (typeof document !== 'undefined') main().catch(() => status('The check could not load. Please refresh.'));
