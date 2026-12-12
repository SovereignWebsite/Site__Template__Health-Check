// The check page: the mode switch, the questionnaire, saving to the store, the summary, the history and export.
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

async function main() {
  const questions = await loadQuestions();
  const box = $('questions');
  renderForm(box, questions);

  let store = null;
  let signedIn = false;
  let keyReady = false;
  let driveReady = false;

  const refreshHistory = async () => {
    if (!signedIn) { $('history-box').replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Sign in to see your history.' })); return; }
    renderHistory($('history-box'), questions, await store.listResponses());
  };

  // Switch between the demo twin and the person's own Google account. Each switch starts afresh: nothing held in
  // memory for one mode is carried to the other.
  const setMode = async (mode) => {
    if (store) await store.signOut();
    signedIn = false; keyReady = false; driveReady = false;
    $('results').hidden = true;
    store = createStore({ ...config, mode }, questions);
    $('mode').textContent = MODE_TEXT[store.mode];
    const google = store.mode === 'google';
    $('google-panel').hidden = !google;
    $('google-sign-in').hidden = false;
    $('google-sign-out').hidden = true;
    if (!google) {
      await store.signIn();
      signedIn = true;
      await refreshHistory();
      status('Demo mode. Ready.');
      return;
    }
    await refreshHistory();
    status('Google mode: please read the panel above, then sign in.');
    $('google-sign-in').disabled = true;
    googleStatus('Loading Google sign-in...');
    try {
      await loadGis();
      $('google-sign-in').disabled = false;
      googleStatus('Ready to sign in.');
    } catch (err) {
      googleStatus(`Google sign-in is not available: ${err.message}`);
    }
  };

  for (const r of document.querySelectorAll('input[name="mode"]')) {
    r.checked = r.value === (config.mode === 'google' ? 'google' : 'demo');
    r.addEventListener('change', () => { if (r.checked) setMode(r.value).catch((err) => status(`Could not switch: ${err.message}`)); });
  }

  $('google-sign-in').addEventListener('click', async () => {
    const b = $('google-sign-in');
    b.disabled = true;
    try {
      const me = await store.signIn();
      signedIn = true;
      googleStatus(`Signed in as ${me.email}. Drive access is asked for when you first save.`);
      b.hidden = true;
      $('google-sign-out').hidden = false;
      await refreshHistory();
    } catch (err) {
      googleStatus(`Not signed in: ${err.message}`);
    } finally { b.disabled = false; }
  });
  $('google-sign-out').addEventListener('click', () => setMode('google').then(() => googleStatus('Signed out. Your token was revoked and forgotten.')));

  const people = syntheticUsers(questions, 20, 2026);
  let next = 0;
  let filled = null; // the synthetic person whose answers are in the form, until someone edits it

  $('fill').addEventListener('click', () => {
    const { person, response } = people[next++ % people.length];
    fillForm(box, questions, response.answers);
    if (!$('passphrase').value) $('passphrase').value = person.passphrase;
    filled = person;
    status(`Filled with ${person.label}. Every answer is made up.`);
  });
  box.addEventListener('input', (e) => { if (e.isTrusted) filled = null; });
  box.addEventListener('change', (e) => { if (e.isTrusted) filled = null; });

  $('check').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!signedIn) { status('Please sign in with Google first (in the panel above), or choose demo mode.'); return; }
    const answers = collectAnswers(box, questions);
    const v = validateAnswers(questions, answers);
    showErrors(box, questions, v.errors);
    if (!v.ok) { status(`Please check ${v.errors.length} answer${v.errors.length === 1 ? '' : 's'}.`); return; }
    const pass = $('passphrase').value;
    if (!keyReady && [...pass].length < MIN_PASSPHRASE_LENGTH) {
      status(pass
        ? `Your passphrase is too short: please use at least ${MIN_PASSPHRASE_LENGTH} characters (a test one).`
        : `Please enter a passphrase for your key, at least ${MIN_PASSPHRASE_LENGTH} characters (a test one).`);
      $('passphrase').focus();
      return;
    }
    const save = $('save');
    save.disabled = true;
    try {
      // Drive access is asked for here, on Save, not at sign-in. It runs first, inside the click, so Google's
      // pop-up is allowed to open.
      if (!driveReady) { await store.grantDrive(); driveReady = true; }
      if (!keyReady) {
        status('Opening your key (this takes a moment)...');
        const stored = await store.loadKey();
        if (stored) store.useKey(await unwrapUserKey(stored, pass, store.keyOwner));
        else { const made = await createUserKey(pass, store.keyOwner); await store.saveKey(made.wrapped); store.useKey(made.key); }
        keyReady = true;
      }
      const resp = { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: filled ? filled.label : 'Test entry (typed by hand)', answers };
      await store.saveResponse(resp);
      renderSummary($('summary'), questions, resp);
      $('results').hidden = false;
      await refreshHistory();
      status('Saved. Your summary is below.');
      $('results-title').focus();
    } catch (err) {
      status(`Not saved: ${err.message}`);
    } finally {
      save.disabled = false;
    }
  });

  const exportAs = async (kind) => {
    const list = signedIn ? await store.listResponses() : [];
    if (!list.length) { status('Nothing to export yet: save a response first.'); return; }
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'json') download(document, `health-check-${stamp}.json`, toJSON(questions, list), 'application/json');
    else download(document, `health-check-${stamp}.csv`, toCSV(questions, list), 'text/csv');
    status(`Exported ${list.length} response${list.length === 1 ? '' : 's'} as ${kind.toUpperCase()}, made on this device.`);
  };
  $('export-json').addEventListener('click', () => exportAs('json'));
  $('export-csv').addEventListener('click', () => exportAs('csv'));

  await setMode(config.mode === 'google' ? 'google' : 'demo');
  $('save').disabled = false;
  $('fill').disabled = false;
  status('Ready.');
}

main().catch((err) => status(`Could not start: ${err.message}`));
