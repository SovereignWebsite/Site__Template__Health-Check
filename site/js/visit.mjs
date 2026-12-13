import { dashboard, samples } from './dashboard.mjs';
import { returning, fingerprint, forgetDevice } from './device.mjs';
// The rehearsal passes an in-memory Google service to the shared store.
import { sections, validateAnswers } from './questionnaire.mjs';
import { formatValue, download, toJSON } from './results.mjs';
import { syntheticUsers } from './synthetic.mjs';
import { createDriveStore, DriveStoreError } from './drive-store.mjs';
import { createRehearsal } from './rehearsal.mjs';
import { reportText, recipientEmail } from './visit-model.mjs';
import { driveClientId, liveOrigin } from './visit-config.mjs';
import { renderInspector } from './inspector.mjs';

// Digital Me is part of the health check (Dinis, 12 Dec 2026 ~23:41Z): offered in the rehearsal, where answers stay
// in this tab, on the live site as well as locally. Never in Google mode until sharing and export are designed (H11).
// Never accept an answer, visit or asset URL here.
function digitalMeEnabled(doc, live) {
  return !live && doc.body?.dataset.mode === 'rehearsal' && ['http:', 'https:'].includes(doc.location.protocol) &&
    new URLSearchParams(doc.location.search).get('digitalMe') !== '0';
}

export function mountVisit(doc, questions, live = false) {
  const screen = doc.getElementById('screen');
  const steps = doc.getElementById('steps');
  const session = doc.getElementById('session');
  const status = doc.getElementById('status');
  const groups = sections(questions);
  const digitalMe = digitalMeEnabled(doc, live);
  let closePortrait;
  const sim = live ? null : createRehearsal();
  const clientId = driveClientId;
  const layout = doc.querySelector?.('.layout');
  const example = !live && new URLSearchParams(doc.location.search).get('example') === '1';
  let trusted = false;
  function meter(id, kind) {
    if (doc.dispatchEvent) doc.dispatchEvent(new CustomEvent('hc-view', { detail: { id, kind } }));
  }
  let busy = false, page = 0, index = 0, answers = {}, pending, current;
  let drive, owner, granted = false, phrase, generated, exists = false;
  let rows = [], shares = [], selected = new Set(), recipient = sim?.recipient || '';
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
  async function run(fn) {
    if (busy) return;
    const initial = page;
    busy = true;
    screen.inert = steps.inert = session.inert = true;
    status.textContent = '';
    const wait = setTimeout(() => { status.textContent = 'Working…'; }, 300);
    try {
      await fn();
    } catch (error) {
      if (error instanceof DriveStoreError) {
        if (error.code === 'account_changed') {
          clearVisit();
          start();
        } else if (error.code === 'expired' || error.status === 401) {
          clearVisit();
          login();
        }
      }
      alertUser(error instanceof DriveStoreError ? error.message :
        'This step could not finish. Check your browser and connection before trying again.');
      if (live && error instanceof DriveStoreError && error.webViewLink) status.append(' ', driveLink(error.webViewLink));
    } finally {
      clearTimeout(wait);
      if (status.textContent === 'Working…') status.textContent = '';
      screen.inert = steps.inert = session.inert = busy = false;
      if (page !== initial) screen.focus();
    }
  }
  const btn = (label, fn, cls = 'primary') => h('button', {
    type: 'button', class: cls, onclick: () => run(fn), 'aria-label': cls === 'primary google-login' ? label : null,
  }, label);
  const alt = (label, fn) => btn(label, fn, 'secondary');
  const quiet = (label, fn) => btn(label, fn, 'quiet');
  function show(tab, kicker, heading, ...content) {
    layout?.classList.remove('welcome');
    page++;
    const kind = tab === 0 && !kicker.startsWith('Section') ? 'page' : ['section','review','history','report','sheet'][tab] || 'page';
    const route = tab === 0 ? (kicker.startsWith('Section') ? 'q'+index : 'begin') :
      tab === 3 ? (kicker.includes('1 of') ? 'choose' : kicker.includes('2 of') ? 'preview' : 'access') :
      tab === 2 && heading === 'Your saved check' ? 'result' : kind;
    if (tab >= 0) meter((live ? 'g-' : example ? 'sample-' : 'r-') + route, example ? 'example' : kind);
    status.textContent = '';
    const nav = [['Questionnaire', questionnaire], ['Review', review], ['History', history],
      ['Sharing', sharing], ['Advanced', inspect]];
    closePortrait?.();
    closePortrait = null;
    steps.replaceChildren(...nav.map(([label, fn], i) => h('button', {
      type: 'button', 'aria-current': tab === i ? 'step' : null, onclick: () => run(fn),
    }, h('span', { 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), label)));
    session.replaceChildren(p(live ? 'Signed in' : example ? 'Example visit' : 'Offline rehearsal'),
      ...(owner ? [p(owner.email)] : []),
      quiet('End session', confirmEnd));
    screen.replaceChildren(...(heading ? [p(kicker, 'eyebrow'), h('h2', {}, heading)] : []), ...content.flat().filter(Boolean));
  }
  function clearVisit() {
    current = pending = phrase = generated = owner = null;
    exists = granted = false;
    answers = {};
    index = 0;
    rows = [];
    selected.clear();
    shares = [];
    events.length = 0;
    recipient = sim?.recipient || '';
    drive = null;
    trusted = false;
  }
  function confirmEnd() {
    show(-1, 'Session', 'End this visit?', p(live ?
      'This forgets automatic sign-in and your saved key on this device. Keep your recovery phrase first. Files and shared reports stay in Drive.' :
      'This clears the fictional history and reports in this tab.', 'lede'),
    actions(btn('End and clear', async () => {
      if (live) await forgetDevice();
      let failed = false;
      try { await drive?.signOut(); } catch { failed = true; }
      clearVisit();
      if (live) login();
      else if (example) doc.defaultView.location.replace('./');
      else mountVisit(doc, questions, live);
      if (failed) alertUser('Signed out. Clear site data to remove the saved key on this browser.');
    }, 'danger'), alt('Back to visit', questionnaire)),
      live && generated && h('details', {}, h('summary', {}, 'Show recovery phrase before signing out'), pre(generated)));
  }
  function journey(name, detail) {
    return h('li', {}, h('strong', {}, name), h('span', {}, detail));
  }
  function start() {
    show(0, '18 questions  /  5 sections', 'A check-up you can share',
      p('Use sample answers or fill in a check with fictional details.', 'lede'),
      actions(btn('Fill with sample answers', sample), alt('Start questionnaire', () => question(0))),
      h('ol', { class: 'journey' },
        journey('Check in', 'Review your answers and save an encrypted copy.'),
        journey('Share a report', 'Choose exactly what the test doctor can read.'),
        journey('Check access', 'Review what the reader sees and remove access.')),
      live ? p('Only a confirmed save writes your answers to Drive.', 'note') :
        p('Everything happens in this tab. You can inspect the test doctor’s view after sharing.', 'note'));
  }
  function sample() {
    current = null;
    selected.clear();
    answers = syntheticUsers(questions, 1, 2026 + rows.length)[0].response.answers;
    pending = null;
    review();
  }
  function questionnaire() {
    if (Object.keys(answers).length) question(index);
    else start();
  }
  function question(i) {
    index = i;
    const group = groups[i];
    const change = (q, value) => {
      answers[q.id] = value;
      pending = null;
      current = null;
      selected.clear();
    };
    const control = q => {
      if (q.type === 'number') return h('label', { class: 'q' }, q.text,
        h('span', { class: 'hint' }, q.min + ' to ' + q.max + ' ' + q.unit + ' · steps of ' + q.step),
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
    show(0, 'Section ' + (i + 1) + ' of ' + groups.length, group.name,
      h('progress', { max: groups.length, value: i + 1, 'aria-label': 'Questionnaire progress' }),
      group.questions.map(control),
      actions(alt('Back', () => i ? question(i - 1) : start()), btn(i + 1 === groups.length ? 'Review answers' : 'Continue', () => {
        const issue = validateAnswers(group.questions, answers).errors[0];
        if (issue) return alertUser(group.questions.find(q => q.id === issue.id).text + ' ' + issue.message);
        if (i + 1 === groups.length) review();
        else question(i + 1);
      })));
  }
  function details(item, editable) {
    return groups.map((g, i) => box('section',
      box('row', title(g.name), editable && quiet('Edit ' + g.name, () => question(i))),
      g.questions.map(q => box('answer', h('span', {}, q.text), h('strong', {}, formatValue(q, item.answers[q.id]))))));
  }
  function digitalAction(tab, source, back) {
    if (!digitalMe || !source.length) return null;
    async function pick() {
      const { selection, project, portrait } = await import('./digital-me.mjs');
      const visits = source.map((row, i) => ({
        label: row.savedAt ? 'Check ' + (i + 1) + ' · ' + new Date(row.savedAt).toLocaleString('en-GB') : 'Current answers',
        answers: row.answers,
      }));
      const cancel = () => run(back);
      const panel = selection(doc, questions, visits, rows => run(() => {
        const snapshot = project(questions, rows);
        const { frame, dispose } = portrait(doc, snapshot);
        show(tab, 'Local rehearsal', 'Digital Me',
          actions(alt('Change selection', () => { showPicker(); panel.edit(); }), quiet('Close Digital Me', back)), frame,
          p('The figure groups your selected answers by topic. It does not assess your health.', 'hint'));
        closePortrait = dispose;
      }), cancel);
      function showPicker() { show(tab, 'Local rehearsal', 'Digital Me', panel); }
      showPicker();
    }
    return alt('Digital Me', pick);
  }
  function review() {
    const issue = validateAnswers(questions, answers).errors[0];
    if (issue) {
      question(groups.findIndex(g => g.questions.some(q => q.id === issue.id)));
      return alertUser('Finish this section before reviewing your visit.');
    }
    const saved = pending && rows.find(row => row.id === pending.id);
    if (saved) return savedCheck(saved);
    show(1, 'Completed  /  18 of 18', 'Review your check',
      digitalAction(1, [{ answers }], review),
      p('Check each answer before saving. All 18 values will be encrypted in ' +
        (live ? 'your private Google spreadsheet.' : 'a simulated spreadsheet in this tab.') + ' Sharing comes later.', 'lede'),
      live && !exists && trusted && p('Keep your recovery phrase privately before saving. This browser will try to remember your key.', 'note'),
      actions(btn('Save encrypted check', save), alt('Edit answers', () => question(0))),
      details({ answers }, true), actions(btn('Save encrypted check', save)));
  }

  function onOrigin() {
    if (live && doc.location.origin !== liveOrigin) {
      alertUser('Google testing is available only at ' + liveOrigin + '. Use the rehearsal here.');
      return false;
    }
    return true;
  }
  function login() {
    layout?.classList.add('welcome');
    steps.replaceChildren();
    session.replaceChildren();
    const remember = input('checkbox');
    const entry = box('intro',
      p('Personal health check', 'eyebrow'),
      h('h2', {}, 'See how your habits change over time.'),
      p('Track sleep, activity and how you feel. Compare check-ups side by side and choose what to share at your next appointment.', 'lede'),
      actions(btn('Sign in with Google', () => signIn(null, remember.checked), 'primary google-login'),
        h('a', { href: doc.location.pathname?.includes('/google/') ? '../visit/?example=1' : 'visit/?example=1' }, 'Explore a sample')),
      tick(remember, 'Remember me and my key on this private device'),
      p('Use your Gmail or Google account. Allow access to this app’s files in Drive to see your checks. Use fictional answers only.', 'fine'));
    screen.replaceChildren(box('hero', entry, dashboard(doc,h,samples,true)),
      box('benefits', ...[
        ['01', 'Check in', 'Answer 18 questions across five areas of daily life.'],
        ['02', 'Compare visits', 'Look back at your results in a chart, a table or a single check.'],
        ['03', 'Choose what to share', 'Preview a report and give one test reader access.'],
      ].map(([n,t,d]) => box('benefit',h('span',{},n),box('copy',title(t),p(d))))));
  }
  async function signIn(resume, remember) {
    if (!onOrigin()) return;
    drive = createDriveStore({ questions, clientId });
    try {
      ({ owner, exists } = await drive.startVisit(resume, remember));
      granted = true;
      trusted = remember;
      returning(remember ? await fingerprint(owner.sub) : null);
      record('Google account and access confirmed.');
      await history();
    } catch (error) {
      if (!granted) {
        returning(null);
        clearVisit();
        login();
        return alertUser(resume ? 'Select Sign in with Google to continue.' : 'Google sign-in did not finish. Check permissions and try again.');
      }
      show(2, 'History', 'Could not open your checks', actions(btn('Retry history', history)));
      throw error;
    }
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
    show(4, null, null,
      actions(alt('Refresh stored data', inspect), btn('Open history', history),
        exists && !drive.remembered && !phrase && alt('Unlock saved checks', () => unlock(history))),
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
      phrase = drive.generatePhrase();
      record('Started an in-memory rehearsal. No connection to Google.');
      return next();
    }
    login();
  }
  function unlock(next) {
    if (!exists) {
      generated ||= drive.generatePhrase();
      const confirm = input('checkbox');
      show(2, 'First save', 'Keep your recovery phrase',
        p('Save these eight groups privately. You may need them on another device or after signing out. Losing them can lock you out permanently.', 'lede'),
        pre(generated), p('Keep this out of reports, emails and screenshots.', 'warning'),
        tick(confirm, 'I have stored my recovery phrase safely.'),
        actions(btn('Continue to save', () => {
          if (!confirm.checked) return alertUser('Keep the phrase safe and confirm before continuing.');
          phrase = generated;
          return review();
        })));
    } else {
      const key = input('password', { spellcheck: 'false', autocomplete: 'off' });
      show(2, 'Existing history', 'Unlock your checks',
        p(owner.email),
        p('Use the passphrase from the original check, or the exact eight groups shown on your first visit.'),
        field('Passphrase or recovery phrase', key),
        actions(btn('Unlock history', async () => {
          phrase = key.value;
          key.value = '';
          await refresh();
          return next === save ? review() : displayHistory();
        }), alt('Inspect stored cells', inspect)));
    }
  }
  function lockRows() {
    rows = [];
    current = null;
    selected.clear();
  }
  async function refresh() {
    lockRows();
    try {
      rows = await drive.history(phrase);
      record('Read ' + rows.length + ' saved checks for this account.');
    } catch (err) {
      if (['phrase', 'unlock'].includes(err.code)) phrase = null;
      throw err;
    }
  }
  async function save() {
    if (!granted) return connectDrive(() => phrase ? (sim ? save() : review()) : unlock(save));
    if (!phrase && !drive.remembered) return unlock(save);
    pending ||= { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: 'Synthetic test visit', answers: { ...answers } };
    const firstSave = !exists;
    lockRows();
    try {
      const result = await drive.save(pending, phrase);
      record(result.created ? 'Appended one row with all 18 answers encrypted.' : 'Matched an existing check. No duplicate row added.');
      exists = true;
      await refresh();
    } catch (err) {
      if (err.code === 'unlock' || err.code === 'phrase') {
        exists = true;
        generated = phrase = null;
        unlock(save);
      }
      throw err;
    }
    const stored = rows.find(r => r.id === pending.id);
    if (!stored || questions.some(q => stored.answers[q.id] !== pending.answers[q.id])) {
      return alertUser('Could not verify the saved check. Open history before trying again.');
    }
    record('Verified all 18 answers by reading back the saved row.');
    savedCheck(stored);
    if (firstSave && live) {
      try { await drive.formatSheet(); }
      catch { alertUser('Check saved. Formatting could not be applied. Try Format Google Sheet under Advanced.'); }
    }
  }
  function savedCheck(item) {
    current = item;
    selected.clear();
    show(2, 'Encrypted history', 'Your saved check',
      p('Read back all 18 answers from ' + (live ? 'Drive.' : 'the simulated Drive.') + ' Sharing a report leaves the source spreadsheet unchanged.', 'lede'),
      digitalAction(2, [item], () => savedCheck(item)),
      p('Saved · ' + new Date(item.savedAt).toLocaleString('en-GB')),
      actions(btn('Choose answers to share', selectReport), alt('Inspect stored cells', inspect), quiet('All checks', history)),
      live && generated && h('details', {},
        h('summary', {}, 'Keep your recovery phrase for another device'),
        p('Save this privately before signing out or clearing browser data. Without it you can lose access.'), pre(generated)),
      live && trusted && !drive.remembered && p('This browser could not remember your key. Keep your recovery phrase.', 'warning'),
      details(item, false), p('A download contains readable answers. Keep the file private.', 'warning'),
      actions(alt('Download JSON', () => download(doc, 'test-check.json', toJSON(questions, [item]), 'application/json'))));
  }
  async function history() {
    if (!granted) return connectDrive(history);
    if (exists && !phrase && !drive.remembered) {
      if (trusted) {
        try { await refresh(); return displayHistory(); }
        catch (err) { if (!['unlock','phrase'].includes(err.code)) throw err; }
      }
      const snapshot = await drive.inspectStorage();
      const dates = snapshot.rows.map(r => r[snapshot.headers.indexOf('saved_at')]);
      show(2, 'Private history', 'Your checks',
        p(dates.length + (dates.length === 1 ? ' saved check' : ' saved checks') + ' · Encrypted answers are locked.', 'lede'),
        actions(btn('View spreadsheet', inspect), alt('Unlock saved checks', () => unlock(history))),
        dates.reverse().map((date,i) => box('row', p(new Date(date).toLocaleString('en-GB')),
          quiet('View check ' + (dates.length-i), () => inspectRow(snapshot, dates.length-1-i)))),
        p('You can see original cells now. Recovery is only needed to read encrypted values or add to this protected history.', 'note'));
      return;
    }
    // A previous write may have reached Drive even when the response was lost.
    try {
      await refresh();
      if (rows.length) exists = true;
    } catch (err) {
      if (err.code !== 'phrase' && err.code !== 'unlock') throw err;
      exists = true;
      unlock(history);
      if (err.code === 'unlock') alertUser(err.message);
      return;
    }
    displayHistory();
  }
  function inspectRow(snapshot, selectedIndex) {
    show(4,null,null,actions(alt('Back to history', history),btn('Unlock saved checks', () => unlock(history))),
      renderInspector(doc,snapshot,{questions,live,events,selectedIndex}));
  }
  function displayHistory() {
    show(2, 'Private history', 'Your checks',
      digitalAction(2, rows, displayHistory),
      p(rows.length ? 'Open a check to view it or share selected answers.' : 'No checks saved yet.', 'lede'),
      rows.length > 0 && dashboard(doc,h,rows),
      actions(alt('View spreadsheet', inspect)),
      rows.slice().reverse().map((r, i) => box('row', p(new Date(r.savedAt).toLocaleString('en-GB')),
        alt('Open check ' + (rows.length - i), () => savedCheck(r)))),
      actions(btn('New check', () => { answers = {}; pending = current = null; selected.clear(); index = 0; start(); }),
        Object.keys(answers).length ? alt('Review current answers', review) : alt('Fill with sample answers', sample)));
  }

  function sharing() {
    if (shares.length) return manageShares();
    return selectReport();
  }
  function selectReport() {
    if (!current) {
      show(3, 'Reports', 'Choose a saved check',
        p('Save a check or open one from history to select answers for a separate report.'),
        actions(btn('Open history', history), alt('Review answers', review)));
      return;
    }
    const to = input('email', { value: recipient, readonly: !live, oninput: e => { recipient = e.target.value.trim(); } });
    show(3, 'Report  /  1 of 2', 'What can the reader see?',
      p('Tick only the answers to include in a separate readable file. Your history and recovery phrase stay private.', 'lede'),
      p('Saved · ' + new Date(current.savedAt).toLocaleString('en-GB')),
      field('Test doctor’s Google account email address', to),
      groups.map(g => box('section', title(g.name),
        g.questions.map(q => tick(input('checkbox', { name: q.id, checked: selected.has(q.id),
          onchange: e => e.target.checked ? selected.add(q.id) : selected.delete(q.id) }),
        q.text + '  ' + formatValue(q, current.answers[q.id]))))),
      actions(btn('Preview report', preview), alt('Clear selection', () => { selected.clear(); selectReport(); })));
  }
  function preview() {
    let text, target;
    try {
      target = recipientEmail(recipient);
      text = reportText(questions, current, selected);
    } catch (err) { return alertUser(err.message); }
    const confirm = input('checkbox');
    show(3, 'Report  /  2 of 2', 'Review the exact report',
      p('Reader · ' + target, 'note'), pre(text),
      p('This creates a readable Drive file. The reader can copy it. No email will be sent.', 'warning'),
      tick(confirm, 'I control this test address and these answers are fictional.'),
      actions(btn('Grant read access', async () => {
        if (!confirm.checked) return alertUser('Confirm the test address and fictional answers first.');
        confirm.checked = false;
        const report = await drive.shareSnapshot({ recipient: target, text });
        record('Created a separate readable report and granted one account access.');
        shares.unshift({ ...report, text, recipient: target });
        selected.clear();
        manageShares();
      }), alt('Edit selection', selectReport)));
  }
  function manageShares() {
    show(3, 'Reports  /  This session', 'Reader access',
      p('Removing access cannot recall copies. ' + (live ? 'After leaving this tab, manage access in Drive.' : 'You can inspect the simulated reader’s view below.'), 'lede'),
      shares.map((share, i) => box('panel', title('Report ' + (shares.length - i) + ' · ' + share.recipient),
        p(share.revoked ? 'Access removed' : 'Can read · separate report'),
        live ? driveLink(share.webViewLink) : pre(sim.readerCopy(share.fileId) ?? 'The reader can no longer open the report.'),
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

  if (live) {
    login();
    const resume = returning();
    if (resume && doc.location.origin === liveOrigin) return run(() => signIn(resume, true));
  } else if (example) {
    return run(() => connectDrive(async () => {
      for (const [i, point] of samples.slice(-3).entries()) {
        const { response } = syntheticUsers(questions,1,2026+i)[0];
        await drive.save({ ...response, id: crypto.randomUUID(), savedAt: point.savedAt,
          answers: { ...response.answers, ...point.answers } }, phrase);
      }
      exists = true;
      await history();
    }));
  } else start();
}
