// Visit actions on the deployed GoogleStore. Both pages share one account, the same sheet and the same enc2 cell
// format. The visit's key is a data key in the account's Drive app data, with no passphrase (Dinis, 13 Dec 2026):
// Google, and any sign-in of this site with app data access, can read the answers. Encryption still keeps them from
// anyone who only sees or is sent the sheet, and from other apps. An account that still has an older
// passphrase-wrapped key is never asked for it to save (Dinis, 13 Dec 2026): it starts fresh with a new data key, its
// older rows show as locked (older format), and the passphrase is only an optional way to unlock those rows.
import { forgetDevice, forgetEarlierVersions } from './device.mjs';
import { GoogleStore } from './store.mjs';
import { checkPassphrase, createDataKey, decryptField, encryptField, migrateUserKey } from './crypto.mjs';
import { DriveStoreError } from './report-file.mjs';
import { validateAnswers } from './questionnaire.mjs';
import { config } from './config.js';
import { savePains, listPains } from './pain-store.mjs';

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
  let user, busy = false, opened = false;
  // older: this account still has a passphrase-wrapped key. olderKey: that key, unlocked in this session only.
  let older = false, olderKey = null;
  const shares = new Map();

  function clear() {
    store.endSession();
    user = null;
    opened = false;
    older = false;
    olderKey = null;
    shares.clear();
  }
  async function exclusive(fn) {
    if (busy) fail('busy', 'Wait for the current Google operation to finish.');
    busy = true;
    try { return await fn(); }
    catch (err) {
      if (err instanceof DriveStoreError) throw err;
      if (err.code === 'account_mismatch') {
        store.forgetIdentity();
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
  // The data key from app data. With none, a new key is made only for a save. An older account (a wrapped key) starts
  // fresh the same way, in its existing sheet: the new data key is written beside the wrapped key, which is kept, and
  // nothing is deleted. Without a wrapped key, a new key is never made beside saved rows it could not read.
  async function dataKey(create) {
    const key = await store.loadDataKey();
    older = Boolean(await store.loadKey());
    if (key) return key;
    if (!older && store.hasSheet && (await store.listResponses()).length) invalidRecord();
    if (!create) return null;
    const made = await createDataKey();
    if (!older) {
      await store.ensureSpreadsheet();
      if (await store.loadKey()) invalidRecord();
    }
    await store.saveDataKey(made.record);
    return store.loadDataKey();
  }
  // In an older account, a row the data key cannot open is listed as locked (older format) only if it was saved before
  // the data key was created (its record's `created`; a record without it stays strict). A later row that will not
  // open fails closed. With the older key unlocked in this session, every locked row must open with it.
  async function rows() {
    const olderBefore = older ? store.dataKeyCreated : null;
    let previous = await store.listResponses({ olderBefore });
    if (older && olderKey && previous.some(item => item.locked.length)) {
      const key = store.key;
      store.useKey(olderKey);
      try {
        const back = await store.listResponses({ olderBefore: Infinity });
        previous = previous.map((item, i) => {
          if (!item.locked.length) return item;
          if (back[i]?.id !== item.id || back[i].locked.length) invalidRecord();
          return back[i];
        });
      } finally { store.useKey(key); }
    }
    if (new Set(previous.map(item => item.id)).size !== previous.length) invalidRecord();
    return previous.map(({ id, savedAt, label, answers, locked }) => {
      if (locked?.length) {
        if (!older || !validId(id) || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) invalidRecord();
        return { id, savedAt, label, answers, locked, older: true };
      }
      const item = { id, savedAt, label, answers };
      checkResponse(item, questions);
      return item;
    });
  }
  async function open(create) {
    requireAccess();
    store.useKey(null);
    await store.refreshSpreadsheet();
    const key = await dataKey(create);
    if (key) {
      if (key.extractable !== false || key.algorithm?.name !== 'AES-GCM') invalidRecord();
      store.useKey(key);
    }
    return rows();
  }
  // Same key: a probe encrypted with the unwrapped key opens with the key read back from app data.
  async function sameKey(a, b) {
    const ctx = { sheet: store.sheetId, responseId: 'key-check', fieldId: 'key-check' };
    try { return await decryptField(b, ctx, await encryptField(a, ctx, 1)) === 1; } catch { return false; }
  }

  return {
    // One consent: who you are and Drive (store.signIn), so grantDrive() after it asks Google nothing.
    // Every sign-in first removes anything an earlier version left on this device, and leaves the sign-in flag
    // (device.mjs). Any failure after Google answers revokes the token (S2), then forgets the session.
    signIn: () => exclusive(async () => {
      clear();
      if (!/^374618197906-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
        fail('configuration', 'Configure the Health Check client in sovereign-web-platform.');
      }
      await forgetEarlierVersions();
      try {
        const me = await store.signIn();
        if (!me.email) throw Error();
        user = { ...me, sub: store.keyOwner };
        return { ...user };
      } catch (err) {
        await store.signOut().catch(() => {});
        clear();
        // Drive unticked on Google's one consent: say so, and the page offers Grant Drive access.
        if (err?.code === 'scope_missing') {
          fail('drive_declined', 'Google signed you in without Drive access. This site needs it to save and open your checks: choose Grant Drive access and allow both Drive permissions.');
        }
        fail('sign_in', 'Sign-in was cancelled or could not be verified. Check the connection and allowed origin.');
      }
    }),
    // A return visit while the sign-in flag is present: who is signed in, from Google's ID token, with no pop-up and
    // no access token (store.autoSignIn): browsers block a token window opened without a click, so the first Drive
    // action asks for the token, and for an account that granted it before Google's window closes by itself. Any refusal or timeout leaves nobody signed in; the page offers its button.
    autoSignIn: () => exclusive(async () => {
      clear();
      if (!/^374618197906-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
        fail('configuration', 'Configure the Health Check client in sovereign-web-platform.');
      }
      await forgetEarlierVersions();
      try {
        const me = await store.autoSignIn();
        if (!me.email) throw Error();
        user = { ...me, sub: store.keyOwner };
        return { ...user };
      } catch {
        clear();
        fail('auto_sign_in', 'Google did not sign you in automatically. Continue to sign in.');
      }
    }),
    grantDrive: () => exclusive(async () => {
      if (!user) fail('sign_in', 'Sign in to Google first.');
      opened = false;
      await store.grantDrive({ create: false });
      // legacy: an older passphrase-wrapped key is still there. Nothing waits on it; unlocking is optional.
      const legacy = Boolean(await store.loadKey());
      return { exists: legacy || (store.hasSheet && (await store.listResponses()).length > 0), legacy };
    }),
    formatSheet: () => exclusive(async () => {
      requireAccess();
      await store.formatSheet();
    }),
    inspectStorage: () => exclusive(async () => {
      requireAccess();
      return store.inspectStorage();
    }),
    history: () => exclusive(async () => {
      opened = false;
      const previous = await open(false);
      opened = previous.length > 0;
      return previous;
    }),
    // Optional, never needed to save. Before any new save: unwrap with the passphrase, check the key opens every saved
    // row, write the data key, read it back and check it is the same key, and only then delete the wrapped key. After
    // a fresh start (a data key beside the wrapped key): unlock the older rows for this session only, writing nothing.
    migrate: phrase => exclusive(async () => {
      opened = false;
      requireAccess();
      store.useKey(null);
      await store.refreshSpreadsheet();
      const wrapped = await store.loadKey();
      const fresh = !(await store.loadDataKey());
      let made;
      if (fresh || wrapped) {
        if (!wrapped || !store.hasSheet) invalidRecord();
        try { checkPassphrase(phrase); }
        catch { fail('phrase', 'Enter the passphrase or recovery phrase of at least 12 characters.'); }
        try { made = await migrateUserKey(wrapped, phrase, store.keyOwner); }
        catch { fail('unlock', 'Could not unlock older checks. Check the account and passphrase.'); }
        if (!fresh) olderKey = made.key;
      }
      if (fresh) {
        older = false; // the unwrapped key must open every saved row before it moves
        store.useKey(made.key);
        const before = await rows();
        await store.saveDataKey(made.record);
        const stored = await store.loadDataKey();
        if (!stored || !(await sameKey(made.key, stored))) invalidRecord();
        store.useKey(stored);
        if (JSON.stringify(await rows()) !== JSON.stringify(before)) invalidRecord();
        await store.retireWrappedKey();
      }
      const previous = await open(false);
      opened = previous.length > 0;
      return previous;
    }),
    save: item => exclusive(async () => {
      opened = false;
      requireAccess();
      checkResponse(item, questions);
      const previous = await open(true);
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
    // Where it hurts, for a check already saved and read back (pain-store.mjs): written once to the pains
    // spreadsheet with the same data key, then read back and compared. Additive: the answers sheet is not touched.
    savePains: ({ checkId, savedAt, pains, areaIds }) => exclusive(async () => {
      requireAccess();
      if (!opened) fail('locked', 'Open or save a response before saving where it hurts.');
      try { return await savePains(store, { checkId, savedAt, pains, areaIds }); }
      catch (err) {
        if (err.code === 'conflict') fail('conflict', 'This check already has different entries for where it hurts. Reopen history.');
        if (err.code === 'invalid_pain') fail('invalid_pain', 'An entry for where it hurts is not valid. Check the area, level and kind.');
        throw err;
      }
    }),
    // { checkId: [{ area, level, kind }] } for the open account, read after history() or save() unlocked it.
    pains: () => exclusive(async () => {
      requireAccess();
      if (!opened) return {};
      return listPains(store);
    }),
    // Ending a session forgets the device unconditionally, including any key an earlier version stored there, and
    // turns Google's automatic sign-in off for this site.
    signOut: () => exclusive(async () => {
      try { await forgetDevice(); } finally { store.forgetIdentity(); clear(); }
    }),
  };
}
