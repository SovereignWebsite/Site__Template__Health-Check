// Check and visit use the same Drive sheet. Opening history never initialises a file.
import { config } from './config.js';
import { loadQuestions, renderForm, validateAnswers, collectAnswers, fillForm, showErrors } from './questionnaire.mjs';
import { createStore } from './store.mjs';
import { createUserKey, unwrapUserKey, MIN_PASSPHRASE_LENGTH } from './crypto.mjs';
import { syntheticUsers } from './synthetic.mjs';
import { renderSummary, renderHistory, toCSV, toJSON, download } from './results.mjs';
import { loadGis } from './gis.mjs';

const $ = (id) => document.getElementById(id);
const status = (text) => { $('status').textContent = text; };
const googleStatus = (text) => { $('google-status').textContent = text; };
const MODE_TEXT = {
  demo: 'Demo mode: nothing leaves this page. Your answers live in this page\'s memory, in a twin of a Google Sheet, and are gone when you close or reload it.',
  google: 'Google mode: your answers go to a spreadsheet in your own Google Drive, and your wrapped key to its hidden app data folder. Nothing is stored with us.',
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

  // Serialise all account changes and operations, including a pending consent prompt.
  const run = async fn => {
    if (busy) return;
    busy = true;
    $('mode-switch').disabled = true;
    $('check').inert = true;
    for (const id of ['google-sign-in', 'google-sign-out', 'export-json', 'export-csv']) $(id).disabled = true;
    try {
      await fn();
    } catch (err) {
      let message = 'Could not complete this step. Check your account and passphrase. Open history before retrying a save.';
      if (['sign_in_cancelled', 'scope_missing', 'scope_refused'].includes(err.code)) {
        message = 'Google consent was cancelled or incomplete. Your answers remain in this tab.';
      } else if (err.code === 'account_mismatch' || err.code === 'not_signed_in' || err.status === 401) {
        await setMode('google');
        message = 'Please sign in again and use the same account for both prompts.';
      } else if (['key_open_failed', 'passphrase_missing', 'passphrase_too_short'].includes(err.code)) {
        message = 'Could not unlock history. Check the original passphrase or recovery phrase.';
      }
      if (store?.mode === 'google') googleStatus(message);
      status(message);
    } finally {
      busy = false;
      $('check').inert = false;
      $('mode-switch').disabled = false;
      $('google-sign-in').disabled = !globalThis.google?.accounts?.oauth2;
      $('google-sign-out').disabled = false;
      $('open-history').disabled = !store?.user;
      $('export-json').disabled = $('export-csv').disabled = !store?.user || !store?.key;
      for (const r of modes) r.checked = r.value === store?.mode;
    }
  };

  const clearResults = () => {
    $('results').hidden = true;
    $('summary').replaceChildren();
    $('history-box').replaceChildren();
  };
  const setMode = async mode => {
    clearResults();
    passphrase.value = '';
    filled = null;
    next = 0;
    renderForm(box, questions);
    status('');
    googleStatus('');
    const previous = store;
    store = createStore({ ...config, mode }, questions);
    $('mode').textContent = MODE_TEXT[store.mode];
    const google = store.mode === 'google';
    $('google-panel').hidden = $('open-history').hidden = !google;
    $('google-sign-in').hidden = false;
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
    googleStatus(`Signed in as ${me.email}. Enter your passphrase to open history or save a new check.`);
    $('google-sign-in').hidden = true;
    $('google-sign-out').hidden = false;
  }));
  $('google-sign-out').addEventListener('click', () => run(() => setMode('google')));

  $('open-history').addEventListener('click', () => run(async () => {
    if (!store.user || store.mode !== 'google') return;
    clearResults();
    const pass = passphrase.value;
    passphrase.value = '';
    const rows = await openHistory(store, pass);
    googleStatus(`Signed in as ${store.user.email}.`);
    renderHistory($('history-box'), questions, rows);
    status(rows.length ? 'Opened history without saving.' : 'No saved checks yet. Nothing was written.');
    $('history-title').focus();
  }));

  $('fill').addEventListener('click', () => {
    if (busy) return;
    const { person, response } = people[next++ % people.length];
    fillForm(box, questions, response.answers);
    if (store.mode === 'demo' && !passphrase.value) passphrase.value = person.passphrase;
    filled = person;
    status(`Filled with ${person.label}. Every answer is made up.`);
  });
  box.addEventListener('input', (e) => { if (e.isTrusted) filled = null; });
  box.addEventListener('change', (e) => { if (e.isTrusted) filled = null; });

  $('check').addEventListener('submit', e => {
    e.preventDefault();
    if (busy) return;
    if (!store.user) { status('Please sign in with Google first or choose demo mode.'); return; }
    const answers = collectAnswers(box, questions);
    const v = validateAnswers(questions, answers);
    showErrors(box, questions, v.errors);
    if (!v.ok) { status(`Please check ${v.errors.length} answers.`); return; }
    const pass = passphrase.value;
    if (!store.key && [...pass].length < MIN_PASSPHRASE_LENGTH) {
      status(`Please enter your test passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
      passphrase.focus();
      return;
    }
    return run(async () => {
      // Save may initialise an empty sheet after an earlier read-only grant.
      await store.grantDrive();
      if (!store.key) {
        const stored = await store.loadKey();
        if (stored) store.useKey(await unwrapUserKey(stored, pass, store.keyOwner));
        else {
          const made = await createUserKey(pass, store.keyOwner);
          await store.saveKey(made.wrapped);
          store.useKey(made.key);
        }
      }
      if (store.mode === 'google') passphrase.value = '';
      const resp = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: filled ? filled.label : 'Test entry (typed by hand)', answers };
      await store.saveResponse(resp);
      renderSummary($('summary'), questions, resp);
      $('results').hidden = false;
      renderHistory($('history-box'), questions, await store.listResponses());
      status('Saved. Your summary is below.');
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
