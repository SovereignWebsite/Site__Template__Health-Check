// Visit actions on the deployed GoogleStore. Both pages share one account,
// one wrapped key, the same sheet and the same enc2 cell format.
import { deviceKey, forgetDevice } from './device.mjs';
import { GoogleStore } from './store.mjs';
import { checkPassphrase, createUserKey, unwrapUserKey } from './crypto.mjs';
import { generateRecoveryPhrase } from '../vendor/g17/v0.2.0/index.mjs';
import { DriveStoreError } from './report-file.mjs';
import { validateAnswers } from './questionnaire.mjs';
import { config } from './config.js';

export { DriveStoreError };
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
const TEST_LABEL = /\b(test|synthetic|fictional)\b/i;
const fail = (code, message) => { throw new DriveStoreError(code, message); };
const invalidRecord = () => fail('invalid_record', 'The saved Health Check data is incomplete or has changed. Inspect Drive before retrying.');

function checkResponse(item, questions) {
  if (!validId(item?.id) || typeof item.savedAt !== 'string' || !Number.isFinite(Date.parse(item.savedAt)) ||
      typeof item.label !== 'string' || item.label.length > 120 || !TEST_LABEL.test(item.label) ||
      !item.answers || Object.keys(item.answers).length !== questions.length ||
      !validateAnswers(questions, item.answers).ok) {
    fail('invalid_response', 'Choose one complete fictional response for this test.');
  }
}

export function createDriveStore({ clientId = '', questions, env = {} }) {
  if (questions.length !== 18 || new Set(questions.map(q => q.id)).size !== 18) invalidRecord();
  const store = new GoogleStore({ ...config, clientId }, { questions, env });
  let user, trust = false, remembered = false, busy = false, opened = false, knownKey;
  const shares = new Map();

  function clear() {
    store.endSession();
    user = knownKey = null;
    opened = false;
    remembered = trust = false;
    shares.clear();
  }
  async function exclusive(fn) {
    if (busy) fail('busy', 'Wait for the current Google operation to finish.');
    busy = true;
    try { return await fn(); }
    catch (err) {
      if (err instanceof DriveStoreError) throw err;
      if (err.code === 'account_mismatch') {
        clear();
        await forgetDevice();
        fail('account_changed', 'Account changed. Sign in with the same account at both prompts.');
      }
      if (['scope_missing', 'scope_refused', 'sign_in_cancelled'].includes(err.code)) {
        fail('consent', 'Google access was cancelled or the granted permissions did not match.');
      }
      if (err.status === 401 || err.code === 'not_signed_in') fail('expired', 'Google access expired. Sign in again.');
      if (['invalid_record', 'cell_open_failed', 'cell_format'].includes(err.code)) invalidRecord();
      // Keep raw API errors, account identifiers and file references out of the UI.
      throw new DriveStoreError('request', 'Google could not confirm this operation. Check Drive and reopen history before retrying.', err.status);
    } finally { busy = false; }
  }
  function requireAccess() {
    if (!user) fail('sign_in', 'Sign in to Google first.');
    if (!store.driveGranted) fail('consent', 'Connect Drive first.');
  }
  async function readKey() {
    const blob = await store.loadKey();
    if (!blob) {
      if (knownKey || (store.hasSheet && (await store.listResponses()).length)) invalidRecord();
      return null;
    }
    if (!store.hasSheet || !blob.wrappedKey || (knownKey && knownKey !== blob.wrappedKey)) invalidRecord();
    knownKey = blob.wrappedKey;
    return blob;
  }
  async function open(phrase, create) {
    requireAccess();
    store.useKey(null);
    await store.refreshSpreadsheet();
    const blob = await readKey();
    if (!blob && !create) return [];
    let key;
    if (blob && trust && !phrase) {
      key = await deviceKey(user.sub, blob.wrappedKey).catch(() => null);
      if (!key || key.extractable !== false || key.algorithm?.name !== 'AES-GCM') fail('unlock', 'Use recovery to read encrypted answers.');
      remembered = true;
    } else {
      try { checkPassphrase(phrase); }
      catch { fail('phrase', 'Enter the recovery phrase or original check passphrase of at least 12 characters.'); }
      if (blob) {
        try { key = await unwrapUserKey(blob, phrase, store.keyOwner); }
        catch { fail('unlock', 'Could not unlock this Health Check. Check the account and recovery phrase.'); }
      } else {
        const made = await createUserKey(phrase, store.keyOwner);
        await store.ensureSpreadsheet();
        if (await readKey()) invalidRecord();
        await store.saveKey(made.wrapped);
        if ((await readKey())?.wrappedKey !== made.wrapped.wrappedKey) invalidRecord();
        key = made.key;
      }
      if (trust) {
        try { await deviceKey(user.sub, knownKey, key); remembered = true; }
        catch { remembered = false; }
      } else if (knownKey) {
        // Without "Remember me", a key remembered on an earlier visit must not outlive this choice (privacy page:
        // ending a session removes the remembered sign-in and key).
        await deviceKey(user.sub, knownKey, null).catch(() => {});
      }
    }
    store.useKey(key);
    const previous = await store.listResponses();
    if (new Set(previous.map(item => item.id)).size !== previous.length) invalidRecord();
    return previous.map(({ id, savedAt, label, answers, locked }) => {
      if (locked?.length) invalidRecord();
      const item = { id, savedAt, label, answers };
      checkResponse(item, questions);
      return item;
    });
  }

  return {
    generatePhrase: generateRecoveryPhrase,
    get remembered() { return remembered; },
    startVisit: (resume, remember) => exclusive(async () => {
      clear();
      if (clientId !== config.clientId) fail('configuration', 'Use the configured Google client.');
      try {
        user = await store.startVisit(resume);
        trust = remember;
        return { owner: { ...user }, exists: Boolean(await readKey()) };
      } catch (error) { clear(); throw error; }
    }),
    formatSheet: () => exclusive(async () => {
      requireAccess();
      await store.formatSheet();
    }),
    signIn: () => exclusive(async () => {
      clear();
      if (!/^374618197906-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
        fail('configuration', 'Configure the Health Check client in sovereign-web-platform.');
      }
      try {
        const me = await store.signIn();
        if (!me.email) throw Error();
        user = { ...me, sub: store.keyOwner };
        return { ...user };
      } catch {
        clear();
        fail('sign_in', 'Sign-in was cancelled or could not be verified. Check the connection and allowed origin.');
      }
    }),
    grantDrive: () => exclusive(async () => {
      if (!user) fail('sign_in', 'Sign in to Google first.');
      opened = false;
      await store.grantDrive({ create: false });
      return { exists: Boolean(await readKey()) };
    }),
    inspectStorage: () => exclusive(async () => {
      requireAccess();
      return store.inspectStorage();
    }),
    history: phrase => exclusive(async () => {
      opened = false;
      const previous = await open(phrase, false);
      opened = previous.length > 0;
      return previous;
    }),
    save: (item, phrase) => exclusive(async () => {
      opened = false;
      requireAccess();
      checkResponse(item, questions);
      const previous = await open(phrase, true);
      const old = previous.find(row => row.id === item.id);
      if (old && (old.savedAt !== item.savedAt || old.label !== item.label ||
          questions.some(q => old.answers[q.id] !== item.answers[q.id]))) {
        fail('conflict', 'This response ID already belongs to different answers. Reopen history.');
      }
      if (!old) await store.saveResponse(item, { encryptAll: true });
      opened = true;
      return { created: !old };
    }),
    shareSnapshot: preview => exclusive(async () => {
      requireAccess();
      if (!opened) fail('locked', 'Open or save a response before sharing.');
      const receipt = await store.shareSnapshot(preview);
      shares.set(receipt.fileId, receipt.permissionId);
      return receipt;
    }),
    revokeShare: receipt => exclusive(async () => {
      requireAccess();
      if (!validId(receipt.permissionId) || shares.get(receipt.fileId) !== receipt.permissionId) {
        fail('unknown_share', 'Manage earlier reports in Google Drive.');
      }
      await store.revokeShare(receipt);
      shares.delete(receipt.fileId);
    }),
    // Ending a session forgets the device unconditionally (privacy page: it removes the remembered sign-in and key).
    signOut: () => exclusive(async () => {
      try { await forgetDevice(); } finally { clear(); }
    }),
  };
}
