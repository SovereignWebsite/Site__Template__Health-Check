// Google storage for the synthetic Health Check. Nothing runs on import.
// Sign in and grant Drive from separate clicks. Opening history never creates files.
// Use the same response ID, timestamp and answers on retry. No automatic retries.
import {
  createSession, createAppData, createSheets, generateRecoveryPhrase,
  newUserKey, openUserKey, columnKey, encryptCell, decryptCell, isEncryptedCell,
} from '../vendor/g17/v0.1.1/index.mjs';
import { validateAnswers } from './questionnaire.mjs';

const POINTER = 'health-check-synthetic-v1.json';
const HOST = 'https://www.googleapis.com';
const FILES = HOST + '/drive/v3/files';
const PROFILE = HOST + '/oauth2/v3/userinfo';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const ID = /^[a-zA-Z0-9_-]{1,256}$/;
const validId = value => typeof value === 'string' && ID.test(value);
const TEST_LABEL = /\b(test|synthetic|fictional)\b/i;

export class DriveStoreError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'DriveStoreError';
    this.code = code;
    this.status = status;
  }
}
const fail = (code, message) => { throw new DriveStoreError(code, message); };
const invalidRecord = () => fail('invalid_record', 'The saved Health Check data is incomplete or has changed. Check Drive before trying again.');
const expired = () => fail('expired', 'Google access expired. Reconnect before trying again.');
const asJSON = async res => {
  if (!res.ok) throw new DriveStoreError('request', 'Google could not complete the request.', res.status);
  return res.json();
};

function checkResponse(item, questions) {
  if (!validId(item?.id) || typeof item.savedAt !== 'string' || !Number.isFinite(Date.parse(item.savedAt)) ||
      typeof item.label !== 'string' || item.label.length > 120 || !TEST_LABEL.test(item.label) ||
      !item.answers || Object.keys(item.answers).length !== questions.length ||
      !validateAnswers(questions, item.answers).ok) {
    fail('invalid_response', 'Choose one complete fictional response for this test.');
  }
}

// G17 represents every cell as text. Preserve numbers, booleans and choice values.
// The stable encrypted application ID is separate from G17's random row identifier.
function encode(item, questions) {
  checkResponse(item, questions);
  const { id, savedAt, label, answers } = item;
  return { id, savedAt, label, ...Object.fromEntries(questions.map(q => [q.id, JSON.stringify(answers[q.id])])) };
}

function decode(row, questions) {
  const { id, savedAt, label } = row;
  const answers = Object.fromEntries(questions.map(q => [q.id, JSON.parse(row[q.id])]));
  const item = { id, savedAt, label, answers };
  checkResponse(item, questions);
  return item;
}

// G17 reads column flags from the remote header on *each* append. Reject a changed
// layout at that exact read, including a header changed since history was opened.
function checkedSheet(session, key, names) {
  const header = ['_row', ...names.map(name => 'enc:' + name)];
  const isHeader = row => JSON.stringify(row) === JSON.stringify(header);
  const validRow = row => Array.isArray(row) && row.length === header.length &&
    validId(row[0]) && row.slice(1).every(isEncryptedCell);
  const restricted = {
    has: session.has,
    async fetch(url, init = {}) {
      if (!url.startsWith(SHEETS)) invalidRecord();
      if (init.method === 'POST' && url.includes(':append')) {
        const rows = JSON.parse(init.body).values;
        if (rows.length !== 1 || !(isHeader(rows[0]) || validRow(rows[0]))) invalidRecord();
      }
      const result = await session.fetch(url, init);
      if (result.ok && (!init.method || init.method === 'GET')) {
        const rows = (await result.clone().json()).values;
        if (!Array.isArray(rows) || !isHeader(rows[0]) || !rows.slice(1).every(validRow)) invalidRecord();
      }
      return result;
    },
  };
  return createSheets(restricted, { columnKey: key });
}

// Reject duplicate pointers, incomplete listings and JSON null. An existing
// pointer is never replaced, including when two tabs try to initialise at once.
function checkedAppData(session) {
  return createAppData({
    has: session.has,
    async fetch(url, init = {}) {
      if (init.method === 'PATCH' || init.method === 'DELETE') invalidRecord();
      const list = url.startsWith(FILES + '?');
      if (list) {
        const u = new URL(url);
        u.searchParams.set('fields', 'nextPageToken,incompleteSearch,files(id,name)');
        url = u.href;
      }
      const res = await session.fetch(url, init);
      if (res.ok && !init.method) {
        const data = await res.clone().json();
        if (list) {
          if (data?.nextPageToken || data?.incompleteSearch || !Array.isArray(data?.files) ||
              data.files.length > 1 || data.files.some(f => !validId(f.id) || f.name !== POINTER)) invalidRecord();
        } else if (!data || data.version !== 1 || !validId(data.id) || !data.blob ||
                   !Array.isArray(data.blob.wrapped) || !isEncryptedCell(data.binding)) invalidRecord();
      }
      return res;
    },
  });
}

async function snapshot(session, recipient, text) {
  if (typeof recipient !== 'string' || recipient.length > 254 ||
      !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(recipient)) {
    fail('recipient', 'Enter one Google account email address.');
  }
  if (typeof text !== 'string' || text.length > 64000 || !/\b(synthetic|fictional)\b/i.test(text) ||
      /(?:[A-Z0-9]{4}[- ]){7}[A-Z0-9]{4}|[A-Z0-9]{32}/i.test(text)) {
    fail('preview', 'Review the fictional report. Do not include a recovery phrase.');
  }
  // A fresh readable text file in My Drive. Its content is the exact preview.
  // No spreadsheet ID, key material, recipient or additional answers are added.
  const boundary = 'hc-' + crypto.randomUUID();
  const metadata = { name: 'Synthetic Health Check ' + new Date().toISOString().slice(0, 10) + '.txt', mimeType: 'text/plain' };
  const body = [
    '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
    '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', '', text, '--' + boundary + '--', '',
  ].join('\r\n');
  const file = await asJSON(await session.fetch(HOST + '/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
  }));
  if (!validId(file.id) || !file.webViewLink?.startsWith('https://drive.google.com/file/d/' + file.id + '/')) invalidRecord();
  try {
    const grant = await asJSON(await session.fetch(FILES + '/' + file.id + '/permissions?sendNotificationEmail=false&fields=id,type,role', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: recipient }),
    }));
    if (!validId(grant.id) || grant.type !== 'user' || grant.role !== 'reader') invalidRecord();
    return { fileId: file.id, webViewLink: file.webViewLink, permissionId: grant.id };
  } catch (err) {
    const problem = new DriveStoreError('share_failed', 'The report exists but access is unconfirmed. Check its permissions in Drive before retrying.', err.status);
    problem.webViewLink = file.webViewLink;
    throw problem;
  }
}

export function createDriveStore({ clientId = '', questions, env = {} }) {
  const names = ['id', 'savedAt', 'label', ...questions.map(q => q.id)];
  if (questions.length !== 18 || new Set(names).size !== names.length || !names.every(validId)) invalidRecord();
  const columns = names.map(name => ({ name, confidential: true }));
  let session, user, ready = false, knownId, busy = false, opened = false;
  const shares = new Map();

  function clear() {
    session = user = knownId = null;
    ready = opened = false;
    shares.clear();
  }

  async function exclusive(fn) {
    if (busy) fail('busy', 'Wait for the current Google operation to finish.');
    busy = true;
    try { return await fn(); }
    catch (err) {
      if (err instanceof DriveStoreError) throw err;
      if (err.status === 401) expired();
      // Never echo a Google response body, account ID or a sheet reference to the page.
      throw new DriveStoreError('request', 'Google could not confirm this operation. Check the connection and reopen history before retrying.', err.status);
    } finally { busy = false; }
  }

  function authorised() {
    if (!session || !user) fail('sign_in', 'Sign in to Google first.');
    if (!session.isSignedIn()) expired();
    if (!ready || !session.has('appdata') || !session.has('file')) fail('consent', 'Connect Drive first.');
    return session;
  }

  async function profile() {
    const { sub, email, name } = await asJSON(await session.fetch(PROFILE));
    if (typeof sub !== 'string' || !sub || typeof email !== 'string' || !email) {
      fail('identity', 'Could not confirm the Google account.');
    }
    return { sub, email, name: typeof name === 'string' ? name : '' };
  }

  async function readRecord() {
    const record = await checkedAppData(authorised()).read(POINTER);
    if (knownId && record?.id !== knownId) invalidRecord();
    if (record) knownId = record.id;
    return record;
  }

  async function open(phrase, create) {
    let record = await readRecord();
    if (!record && !create) return null;
    if (typeof phrase !== 'string' || !/^[a-z0-9]{32}$/i.test(phrase.replace(/[\s-]/g, ''))) {
      fail('phrase', 'Enter all eight groups of your recovery phrase.');
    }
    const wrapper = { kind: 'phrase', phrase };
    // Authenticate the account, client and sheet ID together before reading any rows.
    const context = id => JSON.stringify([POINTER, clientId, user.sub, id]);
    let sheets;
    if (!record) {
      const { keys, blob } = await newUserKey([wrapper]);
      const key = await columnKey(keys);
      sheets = checkedSheet(authorised(), key, names);
      const { id } = await sheets.create('Health Check (synthetic)', columns);
      if (!validId(id)) invalidRecord();
      const binding = await encryptCell(key, POINTER, context(id));
      await checkedAppData(authorised()).write(POINTER, { version: 1, id, blob, binding });
      knownId = id;
      record = await readRecord();
      if (record?.binding !== binding) invalidRecord();
    } else {
      let key;
      try {
        key = await columnKey(await openUserKey(record.blob, wrapper));
        if (await decryptCell(key, record.binding, context(record.id)) !== POINTER) invalidRecord();
      } catch {
        fail('unlock', 'Could not unlock this Health Check. Check the account and recovery phrase.');
      }
      sheets = checkedSheet(authorised(), key, names);
    }
    const previous = (await sheets.read(record.id)).map(row => decode(row, questions));
    if (new Set(previous.map(item => item.id)).size !== previous.length) invalidRecord();
    return { id: record.id, sheets, previous };
  }

  return {
    generatePhrase: generateRecoveryPhrase,
    signIn: () => exclusive(async () => {
      clear();
      if (!/^374618197906-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
        fail('configuration', 'Configure the dedicated Health Check client in sovereign-web-platform.');
      }
      const gis = env.gis ?? globalThis.google?.accounts?.oauth2;
      if (!gis) fail('identity', 'Google sign-in is unavailable.');
      // Sign out locally, without revoking unrelated grants in the shared Cloud project.
      const identity = {
        initTokenClient(opts) {
          return gis.initTokenClient({
            ...opts,
            ...(user ? { login_hint: user.sub } : {}),
            callback: result => {
              const seconds = Number(result?.expires_in);
              if (!result?.access_token || !Number.isFinite(seconds) || seconds <= 0) {
                opts.error_callback({ type: 'missing_grant' });
                return;
              }
              opts.callback(result);
            },
          });
        },
      };
      const request = (url, init) => (env.fetch ?? globalThis.fetch)(url, {
        ...init, cache: 'no-store', redirect: 'error',
      });
      session = createSession({ clientId, env: { ...env, gis: identity, fetch: request } });
      try { await session.signIn(); }
      catch { clear(); fail('sign_in', 'Google sign-in was cancelled or could not be confirmed.'); }
      user = await profile();
      return { ...user };
    }),
    grantDrive: () => exclusive(async () => {
      if (!user) fail('sign_in', 'Sign in to Google first.');
      ready = opened = false;
      try { await session.grant(['appdata', 'file']); }
      catch { fail('consent', 'Drive access was cancelled or could not be confirmed.'); }
      if ((await profile()).sub !== user.sub) {
        await session.signOut();
        clear();
        fail('account_changed', 'Account changed. Sign in again and select the same account at both prompts.');
      }
      ready = true;
      try { return { exists: Boolean(await readRecord()) }; }
      catch (err) { ready = false; throw err; }
    }),
    history: phrase => exclusive(async () => {
      opened = false;
      const store = await open(phrase, false);
      opened = Boolean(store?.previous.length);
      return store?.previous ?? [];
    }),
    save: (item, phrase) => exclusive(async () => {
      opened = false;
      authorised();
      const row = encode(item, questions);
      const { id, sheets, previous } = await open(phrase, true);
      const existing = previous.find(old => old.id === row.id);
      if (existing && JSON.stringify(encode(existing, questions)) !== JSON.stringify(row)) {
        fail('conflict', 'This response ID already belongs to different answers. Reopen history.');
      }
      if (!existing) await sheets.append(id, [row]);
      opened = true;
      return { created: !existing };
    }),
    shareSnapshot: ({ recipient, text }) => exclusive(async () => {
      authorised();
      if (!opened) fail('locked', 'Open or save a response before sharing.');
      const share = await snapshot(session, recipient, text);
      shares.set(share.fileId, share.permissionId);
      return share;
    }),
    revokeShare: ({ fileId, permissionId }) => exclusive(async () => {
      authorised();
      if (!validId(permissionId) || shares.get(fileId) !== permissionId) {
        fail('unknown_share', 'Manage earlier reports in Google Drive.');
      }
      const res = await session.fetch(FILES + '/' + fileId + '/permissions/' + permissionId, { method: 'DELETE' });
      if (!res.ok) fail('revoke_failed', 'Could not confirm removal. Check the report in Drive.');
      shares.delete(fileId);
    }),
    signOut: () => exclusive(async () => {
      const old = session;
      clear();
      await old?.signOut();
    }),
  };
}
