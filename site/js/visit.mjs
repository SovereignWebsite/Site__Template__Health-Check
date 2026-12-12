// The visit lives in one tab. Network operations always start from a button.
// The rehearsal passes in-memory services to both production adapters.
import { sections, validateAnswers } from './questionnaire.mjs';
import { formatValue, download, toJSON } from './results.mjs';
import { syntheticUsers } from './synthetic.mjs';
import { createDriveStore, DriveStoreError } from './drive-store.mjs';
import { createMailStore, MailError } from './mail-store.mjs';
import { createRehearsal } from './rehearsal.mjs';
import { reportText, recipientEmail, messageFor, validateDraft } from './visit-model.mjs';
import { clients, liveOrigin } from './visit-config.mjs';

export function mountVisit(doc, questions, live = false) {
  const screen = doc.getElementById('screen');
  const steps = doc.getElementById('steps');
  const session = doc.getElementById('session');
  const status = doc.getElementById('status');
  const groups = sections(questions);
  const sim = live ? null : createRehearsal();
  const ids = { ...clients };
  let busy = false, page = 0, index = 0, answers = {}, pending, current;
  let drive, owner, granted = false, phrase, generated, exists = false;
  let mail, sender, rows = [], shares = [], selected = new Set(), recipient = sim?.recipient || '';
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
      if (error instanceof MailError && ['account_changed', 'workspace', 'sign_in'].includes(error.code)) {
        sender = null;
        messages();
      }
      if (error instanceof DriveStoreError) {
        if (error.code === 'account_changed') {
          clearVisit();
          start();
        } else if (error.code === 'expired' || error.status === 401) {
          granted = false;
          connectDrive(history);
        }
      }
      alertUser(error instanceof DriveStoreError || error instanceof MailError ? error.message :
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
    type: 'button', class: cls, onclick: () => run(fn),
  }, label);
  const alt = (label, fn) => btn(label, fn, 'secondary');
  const quiet = (label, fn) => btn(label, fn, 'quiet');
  function show(tab, kicker, heading, ...content) {
    page++;
    status.textContent = '';
    const nav = [['Questionnaire', questionnaire], ['Review', review], ['History', history],
      ['Sharing', sharing], ['Messages', messages]];
    if (live) nav.push(['Google setup', setup]);
    steps.replaceChildren(...nav.map(([label, fn], i) => h('button', {
      type: 'button', 'aria-current': tab === i ? 'step' : null, onclick: () => run(fn),
    }, h('span', { 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), label)));
    session.replaceChildren(p(live ? 'Google test' : 'Offline rehearsal'),
      ...(owner ? [p('Drive · ' + owner.email)] : []), ...(sender ? [p('Gmail · ' + sender.email)] : []),
      quiet('End session', confirmEnd));
    screen.replaceChildren(p(kicker, 'eyebrow'), h('h2', {}, heading), ...content.flat().filter(Boolean));
  }
  function clearVisit() {
    current = pending = phrase = generated = owner = sender = null;
    exists = granted = false;
    answers = {};
    index = 0;
    rows = [];
    selected.clear();
    shares = [];
    recipient = sim?.recipient || '';
    mail?.signOut();
    mail = drive = null;
  }
  function confirmEnd() {
    show(-1, 'Session', 'End this visit?', p(live ?
      'This clears the tab, including your recovery phrase. Files, messages and Drive grants remain. Keep your phrase safe and manage earlier shares in Drive.' :
      'This clears the fictional history, reports and messages in this tab.', 'lede'),
    actions(btn('End and clear', async () => {
      await drive?.signOut();
      clearVisit();
      mountVisit(doc, questions, live);
    }, 'danger'), alt('Back to visit', questionnaire)));
  }
  function journey(name, detail) {
    return h('li', {}, h('strong', {}, name), h('span', {}, detail));
  }
  function start() {
    show(0, '18 questions  /  5 sections', 'A check-up you can share',
      p('Try the visit as a fictional patient. Use sample answers for a quick tour or fill in the questionnaire yourself.', 'lede'),
      actions(btn('Fill with sample answers', sample), alt('Start questionnaire', () => question(0))),
      h('ol', { class: 'journey' },
        journey('Check in', 'Review your answers and save an encrypted copy.'),
        journey('Share a report', 'Choose exactly what the test doctor can read.'),
        journey('Follow up', 'Send a link, open the reply and remove access.')),
      live ? actions(alt('Set up Google', setup), quiet('Send a test invitation', () => compose('invite'))) :
        p('Everything happens in this tab. The test doctor has a simulated inbox.', 'note'));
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
  function review() {
    const issue = validateAnswers(questions, answers).errors[0];
    if (issue) {
      question(groups.findIndex(g => g.questions.some(q => q.id === issue.id)));
      return alertUser('Finish this section before reviewing your visit.');
    }
    const saved = pending && rows.find(row => row.id === pending.id);
    if (saved) return savedCheck(saved);
    show(1, 'Completed  /  18 of 18', 'Review your check',
      p('Check each answer before saving. All 18 values will be encrypted in ' +
        (live ? 'your private Google spreadsheet.' : 'a simulated spreadsheet in this tab.') + ' Sharing comes later.', 'lede'),
      actions(btn('Save encrypted check', save), alt('Edit answers', () => question(0))),
      details({ answers }, true), actions(btn('Save encrypted check', save)));
  }

  function clientField(key) {
    const storage = key === 'drive';
    return field(storage ? 'Drive and Sheets · public web client ID' : 'Gmail · public web client ID',
      input('text', { value: ids[key], spellcheck: 'false', readonly: storage ? Boolean(owner) : Boolean(sender),
        placeholder: (storage ? '374618197906' : '235486550409') + '-….apps.googleusercontent.com',
        oninput: e => { ids[key] = e.target.value.trim(); } }));
  }
  function onOrigin() {
    if (live && doc.location.origin !== liveOrigin) {
      alertUser('Google testing is available only at ' + liveOrigin + '. Use the rehearsal here.');
      return false;
    }
    return true;
  }
  function setup() {
    show(5, 'This tab only', 'Google setup',
      p('The Drive client is prefilled. Add the public Gmail client ID to test email. Never enter a secret or token. End the session to change a connected account.', 'lede'),
      p('Both clients must allow ' + liveOrigin + ' as a JavaScript origin.', 'note'),
      box('panel', title('Private storage'), p('Use the Health Check web client in sovereign-web-platform.'),
        clientField('drive'), actions(alt(owner ? 'Open history' : 'Set up Drive', history))),
      box('panel', title('Test email'), p('Use the RiskMandate Internal client and a dedicated riskmandate.ai test account.'),
        clientField('mail'), actions(alt(sender ? 'Open messages' : 'Set up Gmail', messages))),
      actions(quiet('Back to questionnaire', questionnaire)));
  }
  async function connectDrive(next) {
    if (granted) return next();
    if (sim) {
      drive = createDriveStore({ clientId: sim.driveClientId, env: sim.driveEnv, questions });
      owner = await drive.signIn();
      ({ exists } = await drive.grantDrive());
      granted = true;
      phrase = drive.generatePhrase();
      return next();
    }
    if (!owner) {
      show(2, 'Google Drive', 'Choose a storage account',
        p('Sign in for your name and email. Drive access will be requested separately.', 'lede'),
        clientField('drive'), actions(btn('Sign in for Drive', async () => {
          if (!onOrigin()) return;
          drive = createDriveStore({ questions, clientId: ids.drive });
          owner = await drive.signIn();
          return connectDrive(next);
        }), alt('Google setup', setup)));
      return;
    }
    show(2, 'Google Drive', 'Connect your private history',
      p('Storage account · ' + owner.email, 'note'),
      p('Allow access to the app’s private data folder and files it creates or opens. This checks for an existing record. Saving is a separate step.'),
      actions(btn('Connect Drive', async () => {
        ({ exists } = await drive.grantDrive());
        granted = true;
        if (!exists) phrase = null;
        return next();
      })));
  }
  function unlock(next) {
    if (!exists) {
      generated ||= drive.generatePhrase();
      const confirm = input('checkbox');
      show(2, 'First save', 'Keep your recovery phrase',
        p('Save these eight groups privately. You will need them in a new tab or browser. Losing them can lock you out permanently.', 'lede'),
        pre(generated), p('Keep this out of reports, emails and screenshots.', 'warning'),
        tick(confirm, 'I have stored my recovery phrase safely.'),
        actions(btn('Continue to save', () => {
          if (!confirm.checked) return alertUser('Keep the phrase safe and confirm before continuing.');
          phrase = generated;
          return review();
        })));
    } else {
      const key = input('password', { spellcheck: 'false', maxlength: 100 });
      show(2, 'Existing history', 'Unlock your checks',
        p('Drive · ' + owner.email), field('Recovery phrase', key),
        actions(btn('Unlock history', async () => {
          phrase = key.value;
          key.value = '';
          await refresh();
          return next === save ? review() : displayHistory();
        })));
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
    } catch (err) {
      if (['phrase', 'unlock'].includes(err.code)) phrase = null;
      throw err;
    }
  }
  async function save() {
    if (!granted) return connectDrive(() => phrase ? (sim ? save() : review()) : unlock(save));
    if (!phrase) return unlock(save);
    pending ||= { id: crypto.randomUUID(), savedAt: new Date().toISOString(), label: 'Synthetic test visit', answers: { ...answers } };
    lockRows();
    try {
      await drive.save(pending, phrase);
      exists = true;
      generated = null;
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
    savedCheck(stored);
  }
  function savedCheck(item) {
    current = item;
    selected.clear();
    show(2, 'Encrypted history', 'Your saved check',
      p('Read back all 18 answers from ' + (live ? 'Drive.' : 'the simulated Drive.') + ' Sharing a report leaves the source spreadsheet unchanged.', 'lede'),
      p('Saved · ' + new Date(item.savedAt).toLocaleString('en-GB')),
      actions(btn('Choose answers to share', selectReport), alt('All checks', history)),
      details(item, false), p('A download contains readable answers. Keep the file private.', 'warning'),
      actions(alt('Download JSON', () => download(doc, 'test-check.json', toJSON(questions, [item]), 'application/json'))));
  }
  async function history() {
    if (!granted) return connectDrive(history);
    if (exists && !phrase) return unlock(history);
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
  function displayHistory() {
    show(2, 'Private history', 'Your checks',
      p(rows.length ? 'Open a check to view it or share selected answers.' : 'No checks saved yet.', 'lede'),
      rows.slice().reverse().map((r, i) => box('row', p(new Date(r.savedAt).toLocaleString('en-GB')),
        alt('Open check ' + (rows.length - i), () => savedCheck(r)))),
      actions(btn('New check', () => { answers = {}; pending = current = null; selected.clear(); index = 0; start(); }),
        alt('Review current answers', review)));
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
      field('Test doctor’s email address', to),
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
        shares.unshift({ ...report, text, recipient: target });
        selected.clear();
        manageShares();
      }), alt('Edit selection', selectReport)));
  }
  function manageShares() {
    show(3, 'Reports  /  This session', 'Reader access',
      p('Removing access cannot recall copies. ' + (live ? 'After leaving this tab, manage access in Drive.' : 'You can inspect the simulated reader’s view below.'), 'lede'),
      shares.map(share => box('panel', title(share.recipient),
        p(share.revoked ? 'Access removed' : 'Can read · separate report'),
        live ? driveLink(share.webViewLink) : pre(sim.readerCopy(share.fileId) ?? 'The reader can no longer open the report.'),
        !share.revoked && actions(btn('Draft email with link', () => compose('report', share)),
          btn('Revoke access', async () => {
            await drive.revokeShare(share);
            share.revoked = true;
            manageShares();
          }, 'danger')))),
      actions(alt('New report', selectReport), alt('Open messages', messages)));
  }

  async function connectMail(next) {
    if (sender) return next();
    async function signIn() {
      if (!onOrigin()) return;
      mail = createMailStore({ clientId: sim?.mailClientId || ids.mail, env: sim?.mailEnv });
      sender = await mail.signIn();
      return next();
    }
    if (sim) return signIn();
    show(4, 'Gmail  /  RiskMandate Internal', 'Choose the sending account',
      p('Use a dedicated riskmandate.ai test account. This sign-in checks identity. Sending and reading require separate approval.', 'lede'),
      clientField('mail'), actions(btn('Sign in for Gmail', signIn), alt('Google setup', setup)));
  }
  function compose(kind, share, original, edited) {
    if (!sender) return connectMail(() => compose(kind, share, original, edited));
    const draft = edited || messageFor(kind, share?.recipient || recipient, share, original);
    const fixed = kind === 'report' || kind === 'reply';
    const to = input('email', { value: draft.to, readonly: !live || fixed });
    const subject = input('text', { value: draft.subject, maxlength: 150, readonly: fixed });
    const body = h('textarea', { rows: 7, maxlength: 8000, readonly: kind === 'report' }, draft.body);
    show(4, 'Gmail  /  Draft', kind === 'reply' ? 'Reply to the sender' : 'Write a test email',
      p('From · ' + sender.email, 'note'), field('To', to), field('Subject', subject), field('Message', body),
      p('Keep the [Health Check test] prefix. Use fictional content only. Never send a recovery phrase.', 'hint'),
      actions(btn('Review email', () => {
        const item = { ...draft, subject: subject.value, body: body.value, to: to.value.trim() };
        try { validateDraft(item); } catch (err) { return alertUser(err.message); }
        if (fixed && item.to !== draft.to) return alertUser('The test recipient has changed.');
        const confirm = input('checkbox');
        show(4, 'Gmail  /  Review', 'Check before sending',
          p('From · ' + sender.email), p('To · ' + item.to, 'note'), title(item.subject), pre(item.body),
          p(live ? 'The next step requests Gmail send access and sends this message.' : 'Delivery and any reply are simulated.', 'warning'),
          tick(confirm, 'I control this test address and reviewed the email.'),
          actions(btn('Send test email', async () => {
            if (!confirm.checked) return alertUser('Confirm the recipient and message first.');
            confirm.checked = false;
            if (share?.revoked) return alertUser('This report is no longer shared.');
            await mail.authoriseSend();
            await mail.send(item);
            messages(live ? 'Gmail accepted the message. Check for a response when the recipient has replied.' :
              kind === 'reply' ? 'Your simulated reply was sent in the same thread.' : 'Message simulated. Check the inbox for a fictional reply.');
          }), alt('Back to draft', () => compose(kind, share, original, item))));
      }), quiet('Cancel', messages)));
  }
  function messages(notice, list, previousFilter = '') {
    if (!sender) return connectMail(messages);
    const filter = input('email', { value: sim?.recipient || previousFilter, readonly: !live });
    show(4, 'Gmail  /  ' + sender.email, 'Test messages',
      notice && p(notice, 'note'),
      actions(btn('Write a message', () => compose('note')), alt('Invite to a blank check', () => compose('invite'))),
      title('Test inbox'),
      p(live ? 'Gmail read access covers the entire mailbox. This view checks up to five recent matching inbox messages with the [Health Check test] subject prefix. Refresh manually.' :
        'Check the simulated inbox to read a reply from the fictional doctor.', live ? 'warning' : 'hint'),
      live && field('Filter by test sender (optional)', filter),
      actions(alt('Check test inbox', async () => {
        let address = '';
        if (filter.value.trim()) {
          try { address = recipientEmail(filter.value); } catch (err) { return alertUser(err.message); }
        }
        await mail.authoriseRead();
        const result = await mail.inbox(address);
        messages(result.length ? 'Only plain-text test messages are shown.' : 'No matching test messages yet.', result, address);
      })),
      list?.map(row => box('row', p(row.from), alt(row.subject, async () => {
        const item = await mail.read(row.id);
        show(4, 'Test inbox', item.subject,
          p('From · ' + item.from), p('Sender details are unverified. Check the address before replying.', 'warning'),
          pre(item.body), actions(btn('Reply', () => compose('reply', null, item)), alt('Back to messages', messages)));
      }))));
  }
  start();
}
