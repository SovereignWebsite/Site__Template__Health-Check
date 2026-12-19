// Visit actions on the deployed GoogleStore. Both pages share one account, the same sheet and the same enc2 cell
// format. The visit's key is a data key in the account's Drive app data, with no passphrase (Dinis, 13 Dec 2026):
// Google, and any sign-in of this site with app data access, can read the answers. Encryption still keeps them from
// anyone who only sees or is sent the sheet, and from other apps. An account that still has an older
// passphrase-wrapped key is never asked for it to save (Dinis, 13 Dec 2026): it starts fresh with a new data key, its
// older rows show as locked (older format) until the person removes them (removeOlder).
import { forgetDevice, forgetEarlierVersions } from './device.mjs';
import { GoogleStore, sheetRowOk } from './store.mjs';
import { createDataKey } from './crypto.mjs';
import { DriveStoreError } from './drive-error.mjs';
import { validateAnswers, tidyAnswers, textAnswerError } from './questionnaire.mjs';
import { getConfig } from './site-config.mjs';
import { typedScoreError, canonicalScore, typedDateError, typedNote, noonOf, typedRow, typedItem, holdsTyped, markedTyped, carrierUnreadable } from './typed-score.mjs';
import { savePains, listPains } from './pain-store.mjs';
import { createPersonKeys, personKeysRecord, openPersonKeys } from './person-keys.mjs';
// agent-grants.mjs is loaded only when needed (config.agentAccess, v0.5): with agent access on, or, off, when the
// person's grants file already exists (to show it and mark grants revoked). See agentGrants() below.
import { deviceKey, forgetDeviceKey, defaultDeviceStore, checkDevices, mergeDevices, deviceEntry, detectDeviceLabel, checkDeviceLabel, signDevices, trustedDevices, devicesRevision, withRemovals, cleanSeen, mergeSeen } from './device-key.mjs';

export { DriveStoreError };
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
const TEST_LABEL = /\b(test|synthetic|fictional)\b/i;
const fail = (code, message) => { throw new DriveStoreError(code, message); };
// Safari (iPhone, iPad, Mac) opens Google's window only from the tap itself, so the token request runs synchronously
// in the click. If the window is blocked all the same, the page offers a fresh tap rather than saying "cancelled".
export const BLOCKED = 'Google\'s window was blocked. Tap Continue with Google to open it.';
export const CANCELLED = 'Sign-in was cancelled.';
// A sheet set up again from another tab or device since this page opened it (store.mjs, review HC53-1). A handle's
// reopen() follows the new one (review HC56-2); the entry log does so by itself, so its Retry is enough there.
const SHEET_CHANGED = 'This sheet was set up again in another tab or on another device. Reload the page, then try again.';
const UNAVAILABLE = 'Google sign-in did not load. Check the connection, then reload the page.';
export const AGENT_ACCESS_OFF = 'Agent access is off on this site.';
const invalidRecord = () => fail('invalid_record', 'The saved Health Check data is incomplete or has changed. Inspect Drive before retrying.');

function checkResponse(item, questions, labelRule) {
  if (!validId(item?.id) || typeof item.savedAt !== 'string' || !Number.isFinite(Date.parse(item.savedAt)) ||
      typeof item.label !== 'string' || item.label.length > 120 || (labelRule !== null && !labelRule.test(item.label)) ||
      !item.answers || Object.keys(item.answers).length !== questions.length ||
      !validateAnswers(questions, item.answers).ok) {
    fail('invalid_response', 'Choose one complete fictional response for this test.');
  }
}

// Options for another site that reuses this module unchanged (cl-1.health.conductor's request, 13 Dec 2026); every
// default is the health check's:
//   questionCount  how many questions a check has (default 18); null accepts any number of distinct questions. A text
//                  question (v0.8, an optional note) is not counted: the template's 18 and a note are 19 questions.
//   labelRule      what a check's label must match (default: test, synthetic or fictional). null: any label, for a
//                  live site where people keep their own real data (Dinis, 13 Dec 2026 ~18:46Z, recorded in
//                  cl-1.health.conductor's decisions.md); set config.responseLabel to null with it.
//   config         the site's config (default getConfig() from ./site-config.mjs, when called): storePrefix, spreadsheetTitle, painTitle, responseLabel,
//                  clientProject (the Google Cloud project number its client ID must start with), sharing (false: no
//                  report sharing; phase one of the live health sites has none, Dinis 13 Dec 2026 ~18:46Z),
//                  agentAccess (v0.5; anything but true: off. grantAgent refuses with code 'agent_access_off' before
//                  any request and the grants file is never made. A grants file made while access was on (v0.4, or a
//                  site that turned it off later) is still read, shown by grants() with off: true, and revokeGrant
//                  can still mark its grants revoked, since that only protects the person. With no grants file,
//                  grants() answers { off: true, grants: [] } after one request, the search for that file, and
//                  agent-grants.mjs is never loaded).
//   painStore      { savePains, listPains } (default ./pain-store.mjs).
//   staySignedIn   true for the live Google visit only: keep the sign-in in this browser for the token's hour, across a
//                  reload or a browser restart (resume()), if config.staySignedIn is also true. Default false: the rehearsal and the example never keep it.
//   deviceKeys     where this device's key pair is kept (device-key.mjs): default the browser's key database
//                  "health-check-device-keys" (defaultDeviceStore()), else this page's memory; the rehearsal passes memoryDeviceStore().
//   deviceName     the device's name in the person's device list when it is first added (default: device-key.mjs
//                  detectDeviceLabel(), worked out on first use, e.g. "Chrome on Android Pixel 8" or "Firefox on Linux").
//                  The person can rename it later (renameThisDevice).
export function createDriveStore({ clientId = '', questions, env = {}, questionCount = 18, labelRule = TEST_LABEL, config = getConfig(), painStore = { savePains, listPains }, staySignedIn = false,
  deviceKeys = defaultDeviceStore(), deviceName = null }) {
  const needed = questions.filter(q => q?.type !== 'text').length, count = questionCount ?? needed;
  if (!Number.isInteger(count) || count < 1 || needed !== count || new Set(questions.map(q => q.id)).size !== questions.length) invalidRecord();
  if (labelRule !== null && (!(labelRule instanceof RegExp) || labelRule.global || labelRule.sticky)) fail('configuration', 'The label rule must be null or a regular expression without the g or y flag.');
  const project = config.clientProject ?? '374618197906';
  if (!/^[0-9]{6,20}$/.test(project)) fail('configuration', 'The client project must be a Google Cloud project number.');
  const clientOk = new RegExp(`^${project}-[a-zA-Z0-9_-]+\\.apps\\.googleusercontent\\.com$`);
  if (typeof painStore?.savePains !== 'function' || typeof painStore?.listPains !== 'function') fail('configuration', 'The pain store needs savePains and listPains.');
  const store = new GoogleStore({ ...config, clientId }, { questions, env, persist: staySignedIn === true });
  // This device's label for a new entry: the name given, else the one the browser tells (detectDeviceLabel), once.
  let labelMade = typeof deviceName === 'string' ? Promise.resolve(deviceName) : null;
  const nameHere = () => (labelMade ??= detectDeviceLabel());
  // Agent access (v0.5), fixed when the store is made: only an explicit true turns it on.
  const agentsOn = config.agentAccess === true;
  const agentsOff = () => Promise.reject(new DriveStoreError('agent_access_off', AGENT_ACCESS_OFF));
  // agent-grants.mjs, loaded on first use: with agent access on, or, off (review HC68-1), only when the person's grants
  // file exists, so a grant given while access was on can still be seen and marked revoked. Off with no grants file:
  // code 'agent_access_off' after one search for the file, and nothing loaded.
  let grantsModule = null;
  const agentGrants = async () => {
    if (!agentsOn && !await store.grantsExist()) fail('agent_access_off', AGENT_ACCESS_OFF);
    grantsModule ??= await import('./agent-grants.mjs');
    return grantsModule;
  };
  let user, busy = false, opened = false;
  // older: this account still has a passphrase-wrapped key.
  let older = false;
  const shares = new Map();
  // Further sheets whose last append failed after it may have reached Google, by account and sheet name (review
  // HC54-1): kept here, not on a handle, so a handle opened after a sign-out and a new sign-in still reads first.
  const uncertain = new Set();

  function clear() {
    store.endSession();
    forgetLocal();
  }
  // forgotten: "Forget this device" was chosen in this session; no new device key is made until the next sign-in.
  let forgotten = false;
  function forgetLocal() {
    forgotten = false;
    user = null;
    opened = false;
    older = false;
    shares.clear();
  }
  // One Google operation at a time, with a synchronous flag: fn runs at once, so a token request in it is still in
  // the click (Safari).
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
      if (err.code === 'popup_blocked') fail('popup_blocked', BLOCKED);
      if (err.code === 'agent_access_off') fail('agent_access_off', AGENT_ACCESS_OFF);
      if (err.code === 'gis_missing') fail('unavailable', UNAVAILABLE);
      if (err.code === 'sign_in_cancelled') fail('consent', 'Google access was cancelled.');
      if (['scope_missing', 'scope_refused', 'sign_in_refused'].includes(err.code)) {
        fail('consent', 'Google access was cancelled or the granted permissions did not match.');
      }
      if (err.status === 401 || err.code === 'not_signed_in') fail('expired', 'Google access expired. Sign in again.');
      if (err.code === 'sheet_changed') fail('sheet_changed', SHEET_CHANGED);
      // The questions file was written elsewhere since it was read (review HC62-1): the caller reads it again and merges.
      if (err.code === 'changed') fail('changed', 'Your questions were changed in another tab or on another device since they were read.');
      if (['invalid_record', 'cell_open_failed', 'cell_format', 'wrong_sheet'].includes(err.code)) invalidRecord();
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
  // A list the person signs, kept in app data: the device list (B2, device-key.mjs) and the grants list (B6,
  // agent-grants.mjs). Both follow one pattern, so it is written once here. spec: { name (for messages), seenKey(person)
  // (the key of this list's note in the device key store's 'seen' record), read({ withVersion }), write(doc, { expect }),
  // check(doc) (strict; throws), verify(doc, personPublicJwk), revision(doc), field (the array: 'devices' or 'grants'),
  // mark (the permanent mark: 'removed' or 'revoked'), marked(list, map), merge(a, b), sign(doc, privateKey, revision) }.
  //
  // What this browser has seen of the person's signed list (review HC65-1): { revision, removed, list }, the highest
  // revision, every mark seen in a trusted list (removed devices, revoked grants: permanent) and the last trusted list
  // (review HC66-1), kept in the device key store (seen / noteSeen) and in this page's memory. Never lowered. When the
  // store's seen() throws (review HC66-2), what this browser has seen is unknown: no list is trusted for a decision and
  // nothing is written, so an older list put back is never taken as current on a page that cannot compare.
  const seenHere = new Map();
  function signedList(spec) {
    async function seenFor(person) {
      const key = spec.seenKey(person);
      let kept = null, unknown = false;
      try { kept = await deviceKeys.seen?.(key); } catch { unknown = true; }
      const note = mergeSeen(cleanSeen(seenHere.get(key)), cleanSeen(kept));
      return unknown ? { ...note, unknown: true } : note;
    }
    async function noteSeen(person, note) {
      const key = spec.seenKey(person);
      seenHere.set(key, mergeSeen(cleanSeen(seenHere.get(key)), cleanSeen(note)));
      try { await deviceKeys.noteSeen?.(key, note); } catch { /* this page's memory still has it */ }
      return seenFor(person);
    }
    const marks = (list) => {
      const out = {};
      for (const d of list[spec.field]) if (d[spec.mark]) out[d.fingerprint] = d[spec.mark];
      return out;
    };
    // The last trusted list this browser kept (review HC66-1), checked again: its signature, and its revision the one noted.
    async function lastTrusted(person, seen) {
      if (!seen.list) return null;
      try {
        const list = await spec.check(seen.list);
        if (spec.revision(list) !== seen.revision || !await spec.verify(list, person.ecdsa.publicJwk)) return null;
        return list;
      } catch { return null; }
    }
    // The list, read and checked: { list, trusted, stale, unknown, behind, seen, kept, version }. trusted only when it
    // is signed with the person's ECDSA key (Semgrep HC73-1), its revision is not below the highest this browser has
    // seen for the person (review HC65-1; stale when it is: an older list put back), and what this browser has seen is
    // known (review HC66-2). An untrusted list is for showing, with a warning, never for a decision. A trusted list is
    // noted. kept: the last trusted list this browser kept (lastTrusted), when Drive's is not trusted. behind (review
    // HC67-2): the list is stale and this browser has no trusted list of its own at the revision it has seen (a note
    // written before review HC66 has a revision but no list): it is treated as unknown (unknown is true too), so
    // nothing is written from it until a trusted list at or above that revision is read and kept.
    async function readNow(person, { withVersion = false } = {}) {
      const read = withVersion ? await spec.read({ withVersion: true }) : { doc: await spec.read() };
      let list;
      try { list = read.doc ? await spec.check(read.doc) : null; } catch { invalidRecord(); }
      const signed = Boolean(list && person && await spec.verify(list, person.ecdsa.publicJwk));
      let seen = person ? await seenFor(person) : { revision: 0, removed: {} };
      let unknown = Boolean(seen.unknown);
      const stale = signed && !unknown && spec.revision(list) < seen.revision;
      const trusted = signed && !stale && !unknown;
      if (trusted) seen = await noteSeen(person, { revision: spec.revision(list), removed: marks(list), list });
      const kept = trusted || unknown || !person ? null : await lastTrusted(person, seen);
      const behind = stale && !kept;
      if (behind) unknown = true;
      return { list, trusted, stale, unknown, behind, seen, kept, ...(withVersion ? { version: read.version } : {}) };
    }
    // The list, changed by fn (a trusted list or null -> a list) and merged with what is there: read with its version,
    // signed with the person's ECDSA key, written with { expect }, read back; a write refused because another tab or
    // device wrote meanwhile, or a read-back that is not trusted or does not keep every entry and mark, is merged and
    // tried again, at most three times. The base is the list there when trusted, else the last trusted list this browser
    // kept (review HC66-1: a list put back, or not signed, never makes a write start from nothing and drop entries or
    // marks); a list that is not trusted is never merged in. Refused when what this browser has seen is unknown
    // (review HC66-2). -> the list as kept (trusted).
    // edit (optional): a last change to the merged list before it is signed, for a change a merge would not keep (a new
    // label: a merge keeps the label already listed).
    async function change(fn, person, edit = null) {
      for (let tries = 0; tries < 3; tries++) {
        const { list, trusted, seen, unknown, behind, kept: lastKept, version } = await readNow(person, { withVersion: true });
        if (behind) fail('seen_unknown', `Your ${spec.name} in Drive is older than one this browser has seen, and this browser kept no copy of that newer list, so it will not change it now. Open this site on a device that has the newer list.`);
        if (unknown) fail('seen_unknown', `This browser could not read what it has seen of your ${spec.name}, so it will not change it now. Reload the page and try again.`);
        const base = trusted ? list : lastKept;
        // Marks this browser has seen stay (review HC65-1), and the revision is one more than any it has seen.
        const revision = Math.max(seen.revision, spec.revision(base)) + 1;
        const add = fn(base);
        let next;
        try {
          const merged = spec.marked(spec.merge(spec.marked(base, seen.removed), add), seen.removed);
          next = await spec.sign(edit ? edit(merged) : merged, person.ecdsa.privateKey, revision);
        }
        catch { invalidRecord(); }
        if (trusted && JSON.stringify(next[spec.field]) === JSON.stringify(list[spec.field])) return list;
        try { await spec.write(next, { expect: version }); }
        catch (err) { if (err?.code === 'changed') continue; throw err; }
        const back = await readNow(person);
        if (!back.trusted) continue;
        const kept = new Map(back.list[spec.field].map(d => [d.fingerprint, d]));
        if (next[spec.field].every(d => kept.has(d.fingerprint) && (!d[spec.mark] || kept.get(d.fingerprint)[spec.mark]))) return back.list;
      }
      fail('changed', `Your ${spec.name} kept changing on another device. Try again.`);
    }
    return { seenFor, readNow, change };
  }
  const deviceList = signedList({
    name: 'device list', seenKey: person => person.ecdsa.fingerprint, field: 'devices', mark: 'removed',
    read: options => store.readDevices(options), write: (doc, options) => store.writeDevices(doc, options),
    check: checkDevices, verify: trustedDevices, revision: devicesRevision, marked: withRemovals, merge: mergeDevices, sign: signDevices,
  });
  // The grants list (B6, agent-grants.mjs): the same code, its own note in the 'seen' record ("grants:" and the person's
  // ECDSA fingerprint), revocations permanent as device removals are.
  // Made on first use, from the module agentGrants() loaded (it refuses when access is off and there is no file).
  let grantListMade = null;
  function grantList(mod) {
    if (grantListMade) return grantListMade;
    const { checkGrants, trustedGrants, grantsRevision, withRevocations, mergeGrants, signGrants } = mod;
    grantListMade = signedList({
      name: 'grants list', seenKey: person => `grants:${person.ecdsa.fingerprint}`, field: 'grants', mark: 'revoked',
      read: options => store.readGrants(options), write: (doc, options) => store.writeGrants(doc, options),
      check: checkGrants, verify: trustedGrants, revision: grantsRevision, marked: withRevocations, merge: mergeGrants, sign: signGrants,
    });
    return grantListMade;
  }
  // The grants list as shown: a trusted list with every revocation this browser has seen; an untrusted one as it is.
  async function grantsNow(person, mod) {
    if (!person) return { grants: [], trusted: false, stale: false, unknown: false };
    const { list, trusted, stale, unknown, seen } = await grantList(mod).readNow(person);
    const shown = trusted ? mod.withRevocations(list, seen.removed) : list;
    return { grants: shown?.grants || [], trusted: Boolean(list && trusted), stale: Boolean(list && stale), unknown };
  }
  const seenFor = deviceList.seenFor;
  const readDevicesNow = deviceList.readNow;
  const changeDevices = deviceList.change;
  // Removals of this browser's device keys not yet seen kept (review HC64-3), each { person, entry }: person is the
  // person's ECDSA fingerprint (so a removal is applied only to that person's list), entry the device entry marked
  // removed. Kept in this page's memory and in the device key store (a later page re-applies them); a removal stays
  // until a later read of the signed list shows it, as a writer that read the list before the removal can still
  // write it over after the removal's own read-back.
  const pendingHere = new Map();
  async function pendingRemovals() {
    let kept = [];
    try { kept = await deviceKeys.pending?.() ?? []; } catch { kept = []; }
    const all = new Map(pendingHere);
    for (const p of Array.isArray(kept) ? kept : []) {
      if (p && typeof p.person === 'string' && p.entry && typeof p.entry.fingerprint === 'string' && !all.has(p.entry.fingerprint)) {
        try {
          const [entry] = (await checkDevices({ version: 1, kind: 'health-check-devices', devices: [p.entry] })).devices;
          if (entry.removed) all.set(entry.fingerprint, { person: p.person, entry });
        } catch { /* not a removal this page made: ignored */ }
      }
    }
    return all;
  }
  async function keepPending(all) {
    pendingHere.clear();
    for (const [fp, p] of all) pendingHere.set(fp, p);
    try { await deviceKeys.setPending?.([...all.values()]); } catch { /* this page's memory still has them */ }
  }
  // Re-apply the removals for this person that the signed list does not show yet (only when write); forget those it
  // shows. -> { list, trusted } as they are now.
  async function applyPending(person, list, trusted, write) {
    const all = await pendingRemovals();
    const mine = [...all.values()].filter(p => p.person === person.ecdsa.fingerprint);
    if (!mine.length) return { list, trusted };
    const shown = (fp) => trusted && list?.devices.some(d => d.fingerprint === fp && d.removed);
    for (const p of mine) if (shown(p.entry.fingerprint)) all.delete(p.entry.fingerprint);
    const missing = mine.filter(p => all.has(p.entry.fingerprint));
    if (missing.length && write) { list = await changeDevices(() => ({ devices: missing.map(p => p.entry) }), person); trusted = true; }
    await keepPending(all);
    return { list, trusted };
  }
  // The person's keys opened with the data key, or null when the account has no data key or no keys yet.
  async function openedPerson(key) {
    const record = key ? await store.readPersonKeys() : null;
    if (!record) return null;
    try { return await openPersonKeys(record, key); } catch { return invalidRecord(); }
  }
  const publicHalf = ({ publicJwk, fingerprint }) => ({ publicJwk, fingerprint });
  // The person's keys (B2, person-keys.mjs) and this device's (device-key.mjs). Made only once the account has a data
  // key (after its first save): the person's pairs written once to app data, sealed with the data key, and opened again
  // here to check them; this device's pair in this browser, added to the device list, which is signed with the
  // person's ECDSA key. -> { person, device, devices, devicesTrusted, devicesStale, waiting }.
  async function keysNow(create) {
    await store.refreshSpreadsheet();
    const key = store.hasSheet ? await store.loadDataKey() : null;
    if (!key) return { person: null, device: null, devices: [], devicesTrusted: false, devicesStale: false, devicesUnknown: false, waiting: true };
    let record = await store.readPersonKeys();
    let made = false;
    if (!record && create) {
      const fresh = await personKeysRecord(await createPersonKeys(), key);
      try { record = await store.writePersonKeys(fresh); }
      catch (err) {
        // Another tab or device wrote first, between the look and the write: use the one kept.
        record = await store.readPersonKeys();
        if (!record) throw err;
      }
      made = record.sealed === fresh.sealed;
    }
    let opened = null, person = null;
    if (record) {
      try { opened = await openPersonKeys(record, key); } catch { invalidRecord(); }
      person = { created: opened.created, ecdh: publicHalf(opened.ecdh), ecdsa: publicHalf(opened.ecdsa), made };
    }
    let device = await deviceKey({ store: deviceKeys, create: create && !forgotten });
    let { list, trusted, stale, unknown } = await readDevicesNow(opened);
    // What this browser has seen could not be read (review HC66-2): the list is shown with a warning, decides nothing,
    // and nothing is written to it.
    const write = create && !unknown;
    if (opened) ({ list, trusted } = await applyPending(opened, list, trusted, write));
    // Removals this browser has seen in a trusted list stay removed, whatever this list says (review HC65-1).
    const seen = opened ? await seenFor(opened) : { removed: {} };
    // A trusted list that shows active a device this browser has seen removed (an older list signed again by a browser
    // that never saw the removal) gets the removal written again (with create).
    if (write && trusted && list.devices.some(d => !d.removed && seen.removed[d.fingerprint] !== undefined)) {
      list = await changeDevices(() => ({ devices: [] }), opened);
    }
    if (trusted) list = withRemovals(list, seen.removed);
    // A key the signed list marks removed, or one this browser has seen removed, was forgotten: it is not used again; a
    // new one is made. An unsigned or stale list decides nothing.
    if (device && ((trusted && list.devices.some(d => d.fingerprint === device.fingerprint && d.removed)) || seen.removed[device.fingerprint])) {
      await forgetDeviceKey({ store: deviceKeys });
      device = await deviceKey({ store: deviceKeys, create: create && !forgotten });
    }
    if (device && write && opened && !(trusted && list.devices.some(d => d.fingerprint === device.fingerprint))) {
      const label = await nameHere();
      list = await changeDevices(() => ({ devices: [deviceEntry(device, label)] }), opened);
      trusted = true;
    }
    return {
      person,
      device: device ? { fingerprint: device.fingerprint, publicJwk: device.publicJwk, created: device.created } : null,
      devices: (list?.devices || []).map(d => ({ ...d, current: d.fingerprint === device?.fingerprint })),
      devicesTrusted: Boolean(list && trusted),
      devicesStale: Boolean(list && !trusted && stale),
      devicesUnknown: Boolean(unknown),
      waiting: false,
    };
  }
  // In an older account, a row the data key cannot open is listed as locked (older format) only if it was saved before
  // the data key was created (its record's `created`; a record without it stays strict). A later row that will not
  // open fails closed.
  async function rows() {
    const olderBefore = older ? store.dataKeyCreated : null;
    const previous = await store.listResponses({ olderBefore });
    if (new Set(previous.map(item => item.id)).size !== previous.length) invalidRecord();
    return previous.map(({ id, savedAt, label, answers, locked }) => {
      if (locked?.length) {
        if (!older || !validId(id) || typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) invalidRecord();
        return { id, savedAt, label, answers, locked, older: true };
      }
      // A text answer reads as v0.8 would write it (review HC75-5: an older page did not compose to NFC or trim).
      const item = { id, savedAt, label, answers: tidyAnswers(questions, answers) };
      checkResponse(item, questions, labelRule);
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
  return {
    // One consent: who you are and Drive (store.signIn), so grantDrive() after it asks Google nothing.
    // Every sign-in also removes anything an earlier version left on this device, and leaves the sign-in flag
    // (device.mjs). Any failure after Google answers revokes the token (S2), then forgets the session.
    // Call it from the click itself and await nothing before it: store.signIn() asks GIS for the token (Google's
    // window) synchronously, before this function's first await, as Safari requires. The earlier-version clean-up
    // starts in the same tap, after the request, and is finished before sign-in returns or fails.
    signIn: () => exclusive(async () => {
      clear();
      if (!clientOk.test(clientId)) {
        fail('configuration', 'Configure the Health Check client in sovereign-web-platform.');
      }
      const asked = store.signIn();
      const cleaned = forgetEarlierVersions();
      try {
        const me = await asked;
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
        if (err?.code === 'popup_blocked') fail('popup_blocked', BLOCKED);
        if (err?.code === 'sign_in_cancelled') fail('cancelled', CANCELLED);
        if (err?.code === 'gis_missing') fail('unavailable', UNAVAILABLE);
        fail('sign_in', 'Sign-in could not be verified. Check the connection and allowed origin.');
      } finally {
        await cleaned;
      }
    }),
    // A return visit while the sign-in flag is present: who is signed in, from Google's ID token, with no pop-up and
    // no access token (store.autoSignIn): browsers block a token window opened without a click, so the first Drive
    // action asks for the token, and for an account that granted it before Google's window closes by itself. Any refusal or timeout leaves nobody signed in; the page offers its button.
    autoSignIn: () => exclusive(async () => {
      clear();
      if (!clientOk.test(clientId)) {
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
    // After a reload or a browser restart (G17 persist 'device', since v0.10.0, store.resume()): the sign-in this browser kept,
    // within the token's hour, taken back with no pop-up, so it runs at page load before autoSignIn. On success the person is signed in as after signIn(),
    // with the token (and Drive, if it came with it: driveGranted); otherwise nobody is signed in, the kept entry is
    // removed and it resolves null, with no error for the person: the page carries on as before.
    // resume({ signal }) (API v0.7): the signal goes to store.resume() and so to G17 v0.11.0's resume. Once aborted
    // (resumeWithin's time ran out) it resolves null soon after, removing nothing (not clear(): the kept entry stays
    // for G17's own rules), and this store is free again: the page may use it for the next step.
    resume: ({ signal } = {}) => exclusive(async () => {
      forgetLocal(); // not clear(): store.endSession() would remove the entry store.resume() reads
      if (!clientOk.test(clientId)) { clear(); return null; }
      try {
        const me = await store.resume(signal ? { signal } : undefined);
        if (!me?.email) { if (!signal?.aborted) clear(); return null; }
        await forgetEarlierVersions();
        user = { ...me, sub: store.keyOwner };
        return { ...user };
      } catch {
        clear();
        return null;
      }
    }),
    // Whether Drive came with the token held (after signIn() or resume()): grantDrive() then asks Google nothing.
    get driveGranted() { return store.driveGranted; },
    // From a click, like signIn: store.grantDrive() asks for the token, when it is not held, before its first await.
    grantDrive: () => exclusive(async () => {
      if (!user) fail('sign_in', 'Sign in to Google first.');
      opened = false;
      await store.grantDrive({ create: false });
      // legacy: an older passphrase-wrapped key is still there. Nothing waits on it; its rows can be removed.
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
    // Remove older checks (Dinis, 13 Dec 2026): delete the older rows that only the passphrase-wrapped key opens, then
    // that key. Newer rows must read back exactly as before. An older account with no data key yet gets one first, so
    // every older row was saved before it. Returns the history after removal, with no locked rows.
    removeOlder: () => exclusive(async () => {
      opened = false;
      requireAccess();
      store.useKey(null);
      await store.refreshSpreadsheet();
      const before = await open(Boolean(await store.loadKey()));
      if (!older) {
        if (before.some(item => item.older)) invalidRecord();
        opened = before.length > 0;
        return { removed: 0, rows: before };
      }
      const newer = before.filter(item => !item.older);
      const removed = await store.removeOlderRows();
      if (removed !== before.filter(item => item.older).length) invalidRecord();
      await store.removeWrappedKey();
      const after = await open(false);
      // Every newer check reads back as before. A check saved meanwhile from another tab or device may join them.
      const byId = new Map(after.map(item => [item.id, JSON.stringify(item)]));
      if (older || after.some(item => item.older) || newer.some(item => byId.get(item.id) !== JSON.stringify(item))) {
        invalidRecord();
      }
      opened = after.length > 0;
      return { removed, rows: after };
    }),
    // Delete whole checks the person chose, with their entries for where it hurts (store.removeChecks). Returns the
    // history afterwards; every check not chosen must read back exactly as before.
    removeChecks: ids => exclusive(async () => {
      opened = false;
      requireAccess();
      const before = await open(false);
      if (!Array.isArray(ids) || !ids.length || ids.some(id => !before.some(item => item.id === id && !item.older))) {
        fail('unknown_check', 'Choose saved checks from your history to delete.');
      }
      const kept = before.filter(item => !ids.includes(item.id));
      // A delete that stops part way (the sheet changed meanwhile, or Google did not confirm) leaves nothing hidden:
      // where it hurts goes first, so the checks are still there to delete again (review note on c3c88d9).
      let removed;
      try { removed = await store.removeChecks(ids); }
      catch (err) {
        if (err instanceof DriveStoreError) throw err;
        if (err?.status === 401 || err?.code === 'not_signed_in') fail('expired', 'Google access expired. Sign in again.');
        fail('delete_stopped', 'The delete stopped part way. Open History and try Delete again.');
      }
      const after = await open(false);
      const byId = new Map(after.map(item => [item.id, JSON.stringify(item)]));
      if (removed !== ids.length || after.some(item => ids.includes(item.id)) ||
          kept.some(item => byId.get(item.id) !== JSON.stringify(item))) invalidRecord();
      opened = after.length > 0;
      return { removed, rows: after };
    }),
    save: given => exclusive(async () => {
      opened = false;
      requireAccess();
      // The main sheet takes answers only (review HC75-5): a typed score goes in a further sheet, through saveTyped.
      if (markedTyped(given)) fail('invalid_response', 'The main sheet takes answers only: a typed score (typed, score) goes in a further sheet that declares typedScore, through saveTyped.');
      // A text answer (v0.8) is optional: one not given is null, and a given one is tidied (tidyAnswers).
      const item = given && typeof given === 'object' && given.answers && typeof given.answers === 'object' ? { ...given,
        answers: tidyAnswers(questions, { ...Object.fromEntries(questions.filter(q => q.type === 'text').map(q => [q.id, null])), ...given.answers }) } : given;
      checkResponse(item, questions, labelRule);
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
      if (config.sharing === false) fail('disabled', 'Sharing is not offered on this site.');
      requireAccess();
      if (!opened) fail('locked', 'Open or save a response before sharing.');
      const receipt = await store.shareSnapshot(preview);
      shares.set(receipt.fileId, receipt.permissionId);
      return receipt;
    }),
    revokeShare: receipt => exclusive(async () => {
      if (config.sharing === false) fail('disabled', 'Sharing is not offered on this site.');
      requireAccess();
      if (!validId(receipt.permissionId) || shares.get(receipt.fileId) !== receipt.permissionId) {
        fail('unknown_share', 'Manage earlier reports in Google Drive.');
      }
      await store.revokeShare(receipt);
      shares.delete(receipt.fileId);
    }),
    // Where it hurts, for a check already saved and read back (pain-store.mjs): written once to the pains
    // spreadsheet with the same data key, then read back and compared. Additive: the answers sheet is not touched.
    savePains: ({ checkId, savedAt, pains, areaIds, ranges }) => exclusive(async () => {
      requireAccess();
      if (!opened) fail('locked', 'Open or save a response before saving where it hurts.');
      try { return await painStore.savePains(store, { checkId, savedAt, pains, areaIds, ranges }); }
      catch (err) {
        if (err.code === 'conflict') fail('conflict', 'This check already has different entries for where it hurts. Reopen history.');
        if (err.code === 'invalid_pain') fail('invalid_pain', 'An entry for where it hurts is not valid. Check the area and the level.');
        throw err;
      }
    }),
    // { checkId: [{ area, level, kind }] } for the open account, one rating per area (v0.9, kind the band of level),
    // read after history() or save() unlocked it.
    pains: () => exclusive(async () => {
      requireAccess();
      if (!opened) return {};
      return painStore.listPains(store);
    }),
    // The person's own questions and changes (B10): the app data file store.mjs keeps (<prefix>.questions.json).
    // questionOverrides() -> the document or null; saveQuestionOverrides(doc) -> { saved: true }. Check what it holds
    // with question-overrides.mjs (createQuestionOverrides does, on every read and before every write).
    // questionOverrides({ withVersion: true }) -> { doc, version }, and saveQuestionOverrides(doc, { expect: version })
    // refuses with code 'changed' when the file was written elsewhere since (Drive's modifiedTime, review HC62-1).
    questionOverrides: (options = {}) => exclusive(async () => {
      requireAccess();
      return store.readQuestionOverrides({ withVersion: Boolean(options?.withVersion) });
    }),
    saveQuestionOverrides: (doc, options = {}) => exclusive(async () => {
      requireAccess();
      return store.writeQuestionOverrides(doc, options?.expect === undefined ? {} : { expect: options.expect });
    }),
    // Your keys (B2): keys() -> { person, device, devices, devicesTrusted, devicesStale, waiting }. devicesTrusted: the
    // list is signed by the person's ECDSA key (Semgrep HC73-1) and is not older than one this browser has seen
    // (review HC65-1); when false it is only for showing, with a warning. devicesStale: signed, but an older revision
    // than this browser has seen (an older list put back). devicesUnknown: this browser could not read what it has seen
    // of the list (review HC66-2), or, with devicesStale too, the list is stale and this browser kept no trusted list
    // at the revision it has seen (review HC67-2), so the list decides nothing and nothing is written to it. person: { created, ecdh, ecdsa, made }, each half
    // { publicJwk, fingerprint } (no private half leaves the drive store); device: this browser's { fingerprint,
    // publicJwk, created }; devices: the device list, each { fingerprint, publicJwk, label, added, removed?, current };
    // waiting: true while the account has no data key yet (nothing is made before the first save). With create (the
    // default) the person's pairs and this device's are made and listed when missing; keys({ create: false }) only reads.
    keys: (options = {}) => exclusive(async () => {
      requireAccess();
      return keysNow(options?.create !== false);
    }),
    // Agent access (B6, agent-grants.mjs). grants() -> { waiting, person (the ECDSA fingerprint that signs grants),
    // grants: [{ fingerprint, publicJwk, name, granted, revoked? }], trusted, stale, unknown }: the list as kept in app
    // data, signed with the person's key and checked as the device list is (an untrusted list is for showing only).
    // With agent access off (config.agentAccess not true, review HC68-1): a grants file made while it was on is still
    // read and shown, with off: true, so the person can see every agent that holds their data key and mark it revoked.
    // With no grants file: { off: true, waiting: false, person: null, grants: [], ... } after one request (the search
    // for the file), nothing else read, nothing written and agent-grants.mjs not loaded.
    grants: () => exclusive(async () => {
      requireAccess();
      const off = agentsOn ? {} : { off: true };
      let mod;
      try { mod = await agentGrants(); }
      catch (err) {
        if (err?.code !== 'agent_access_off') throw err;
        return { off: true, waiting: false, person: null, grants: [], trusted: false, stale: false, unknown: false };
      }
      await store.refreshSpreadsheet();
      const key = store.hasSheet ? await store.loadDataKey() : null;
      const person = await openedPerson(key);
      if (!person) return { ...off, waiting: true, person: null, grants: [], trusted: false, stale: false, unknown: false };
      return { ...off, waiting: false, person: person.ecdsa.fingerprint, ...await grantsNow(person, mod) };
    }),
    // Give an agent the data key: agentKey is the text the agent showed (JSON or compact, agent-grants.mjs parseAgentKey).
    // The data key's 32 bytes are wrapped to the agent's key and the grant signed with the person's ECDSA key; the
    // agent is added to the signed grants list, read back, and only then is the grant returned, so a grant the person is
    // shown is always listed. A key once revoked is refused (code 'revoked': the agent must make a new key); with no
    // data key yet, code 'waiting'. -> { grant, text, agent: { name, fingerprint } }. The data key's bytes never leave
    // here except inside the wrap. With agent access off: refused, code 'agent_access_off', before anything else.
    grantAgent: (agentKey) => !agentsOn ? agentsOff() : exclusive(async () => {
      requireAccess();
      const mod = await agentGrants();
      const { parseAgentKey, grantTo, grantEntry } = mod;
      const grants = grantList(mod);
      let agent;
      try { agent = await parseAgentKey(agentKey); }
      catch { fail('agent_key', 'This is not an agent key this site can read. Copy the whole key text the agent shows, or scan its QR code again.'); }
      await store.refreshSpreadsheet();
      const key = store.hasSheet ? await store.loadDataKey() : null;
      if (!key) fail('waiting', 'Save a check first: your data key is made with your first save.');
      await keysNow(true);
      const person = await openedPerson(key);
      if (!person) invalidRecord();
      const { list, trusted, unknown, seen } = await grants.readNow(person);
      if (unknown) fail('seen_unknown', 'This browser could not read what it has seen of your grants list, so it will not change it now. Reload the page and try again.');
      if (seen.removed[agent.fingerprint] || (trusted && list.grants.some(g => g.fingerprint === agent.fingerprint && g.revoked))) {
        fail('revoked', 'You revoked this agent key before. Ask the agent to make a new key.');
      }
      const bytes = await store.loadDataKeyBytes();
      if (!bytes) invalidRecord();
      let made;
      try { made = await grantTo(agent, bytes, { personKeys: person }); }
      finally { bytes.fill(0); }
      const listed = await grants.change(() => ({ grants: [grantEntry(agent, made.grant.granted)] }), person);
      // Revoked on another device between the check above and the write (review HC67-3): the merge kept the revocation,
      // so the grant is not given. The grant made here is dropped, never shown.
      const after = await grants.seenFor(person);
      if (after.removed[agent.fingerprint] || listed.grants.some(g => g.fingerprint === agent.fingerprint && g.revoked)) {
        made = null;
        fail('revoked', 'You revoked this agent key on another device while access was being given, so it was not given. Ask the agent to make a new key.');
      }
      return { ...made, agent: { name: agent.name, fingerprint: agent.fingerprint } };
    }),
    // Mark a grant revoked in the signed list (permanent). It does NOT take back the key already given: only a data key
    // rotation (later) does. -> the list as shown after it. Allowed with agent access off too (review HC68-1): marking
    // a grant revoked only protects the person. Off with no grants file: code 'agent_access_off' (there is nothing to
    // revoke), and the file is never made (GoogleStore.writeGrants refuses to make it as well).
    revokeGrant: (fingerprint) => exclusive(async () => {
      requireAccess();
      const mod = await agentGrants();
      const grants = grantList(mod);
      await store.refreshSpreadsheet();
      const person = await openedPerson(store.hasSheet ? await store.loadDataKey() : null);
      if (!person) fail('waiting', 'No grants yet.');
      const at = new Date().toISOString();
      await grants.change((base) => {
        const entry = base?.grants.find(g => g.fingerprint === fingerprint);
        if (!entry) fail('unknown_grant', 'Choose a grant from your list.');
        return { grants: [{ ...entry, revoked: entry.revoked ?? at }] };
      }, person);
      return { ...(agentsOn ? {} : { off: true }), waiting: false, person: person.ecdsa.fingerprint, ...await grantsNow(person, mod) };
    }),
    // Rename this device in the person's device list (Dinis Cruz, 14 Dec 2026: a label for the device): label is what
    // the person typed, tidied and checked by device-key.mjs checkDeviceLabel (letters, digits and spaces, 1 to 40;
    // code 'device_label' otherwise). The same signed write as every change to the list (read with its version, signed
    // with the person's ECDSA key, written, read back), and the read-back must show the new label. Only this browser's
    // own device, and only while it is listed and not forgotten (code 'no_device'). -> { label, devices } as keys() gives them.
    renameThisDevice: (label) => exclusive(async () => {
      requireAccess();
      const clean = checkDeviceLabel(label);
      if (!clean) fail('device_label', 'Use letters, digits and spaces only, 1 to 40 characters.');
      const device = await deviceKey({ store: deviceKeys, create: false });
      if (!device) fail('no_device', 'This browser has no device key now. Sign in again to make one, then rename it.');
      await store.refreshSpreadsheet();
      const person = await openedPerson(store.hasSheet ? await store.loadDataKey() : null);
      if (!person) fail('waiting', 'Your keys are made after your first save.');
      const listed = (list) => list?.devices.find(d => d.fingerprint === device.fingerprint);
      const kept = await changeDevices((base) => {
        const entry = listed(base);
        if (!entry || entry.removed) fail('no_device', 'This device is not in your device list. Refresh stored data and try again.');
        return { devices: [] };
      }, person, (list) => ({ ...list, devices: list.devices.map(d => (d.fingerprint === device.fingerprint ? { ...d, label: clean } : d)) }));
      if (listed(kept)?.label !== clean) fail('changed', 'Your device list changed on another device. Try again.');
      const now = await keysNow(false);
      return { label: clean, devices: now.devices };
    }),
    // Forget this device: mark its key removed in the signed device list, then, once a read-back shows the mark, delete
    // it from this browser; the removal stays pending until a later read shows it (review HC64-3). No new device key
    // is made until the next sign-in. -> { forgotten: true, fingerprint } or { forgotten: false } when there was none.
    forgetThisDevice: () => exclusive(async () => {
      requireAccess();
      const device = await deviceKey({ store: deviceKeys, create: false });
      if (!device) { forgotten = true; return { forgotten: false }; }
      await store.refreshSpreadsheet();
      const person = await openedPerson(store.hasSheet ? await store.loadDataKey() : null);
      if (person) {
        const entry = { ...deviceEntry(device, await nameHere(), device.created), removed: new Date().toISOString() };
        // Kept pending (review HC64-3) before the write, so a later page re-applies it if this one stops part way, and
        // after it, until a later read of the signed list shows it.
        const all = await pendingRemovals();
        all.set(entry.fingerprint, { person: person.ecdsa.fingerprint, entry });
        await keepPending(all);
        // Merged with the list there: an entry already listed keeps its name and the time it was added. The key is
        // deleted here only once the read-back shows it marked removed (changeDevices throws otherwise).
        await changeDevices(() => ({ devices: [entry] }), person);
      }
      await forgetDeviceKey({ store: deviceKeys });
      if (await deviceKey({ store: deviceKeys, create: false })) fail('request', 'This browser did not delete its device key. Try again, or clear this site\'s data in the browser.');
      forgotten = true;
      return { forgotten: true, fingerprint: device.fingerprint };
    }),
    // A further encrypted spreadsheet beside the answers (B13: one sign-in, several sheets), e.g. a profile:
    // sheet('profile', profileQuestions) after sign-in. The same session, scopes and data key: no second consent. Its
    // rows are checked as a check is (an id, a time, a label that meets the label rule, every question answered and
    // valid) and saved once: the same id with different answers is a conflict. The handle belongs to the account that
    // made it; after a sign-out or another account, make a new one.
    //   save(item) -> { created }, append([item]) -> { created }, list() -> [item], remove(ids) -> { removed, rows }
    //   reopen() -> { changed }: after sheet_changed, follow the pointer to the spreadsheet it names now (review HC56-2)
    //   former() -> { items: [item], unreadable }: the rows of the spreadsheets this handle used before a reopen(), each
    //               checked as list() checks one; unreadable: how many of those spreadsheets could not be read, or held
    //               rows not sealed as enc3 (left out, review HC57-3)
    // list() leaves out a row it cannot trust as a whole and names its id in the result's skipped (not enumerable): a
    // row not sealed as enc3, and (v0.8, review HC74-2) a row whose text answer this version refuses (an older page,
    // which checks no text, wrote it), also named in the result's unreadable. The other rows read as before; a page that
    // lists rows says how many were left out. save() and saveTyped() refuse such a row's id (conflict).
    // A question with optional: true may be left null (every key is still given); the rest are checked as a check's.
    // Typed results (v0.8, typed-score.mjs): with options.typedScore = { label, min, max, step, earliest }, the sheet
    // also takes a score typed in from an old paper test instead of answers:
    //   saveTyped({ id, label, date, score, note }) -> { created }: date YYYY-MM-DD, from earliest to today (local);
    //               saved_at is that date at local noon. The same id with other content is a conflict, as in save().
    //   list() gives such a row as { id, savedAt, label, answers (every one null), typed: true, score, source:
    //               'typed from paper', date, note }; remove(ids) deletes it as any row. To change one, remove it and
    //               save it again. save() and append() take answers only: a row marked typed is refused there.
    sheet: (name, sheetQuestions, options = {}) => {
      if (!user) fail('sign_in', 'Sign in to Google first.');
      let extra;
      try { extra = store.openSheet(name, sheetQuestions, options); }
      catch (err) { fail('configuration', err?.message || 'This sheet cannot be opened.'); }
      const owner = user.sub, qs = extra.questions, typed = extra.typedScore ?? null;
      // unsure: an append failed after it may have reached Google, so the next append to this sheet, from this handle or
      // a later one, first reads which rows are there.
      const unsureKey = owner + '\n' + extra.name;
      // The same row twice (an id, a time, a label and every answer alike) is one row.
      const sameRow = (a, b) => a.savedAt === b.savedAt && a.label === b.label && qs.every(q => JSON.stringify(a.answers[q.id] ?? null) === JSON.stringify(b.answers[q.id] ?? null));
      // A stored row (a typed one holds its record in the first question's cell) as list() gives it (typedItem).
      const shown = item => (typed && holdsTyped(qs, item.answers) ? typedItem(qs, item) : item);
      const mine = () => {
        if (!user || user.sub !== owner) fail('sign_in', 'Sign in to Google again, then open this sheet again.');
        requireAccess();
      };
      // The row check store.mjs uses too (sheetRowOk, review HC53-4), with this site's label rule. A question marked
      // optional (B14's entry log: a symptom, a value before) may be null; every key is still there.
      const checkItem = item => {
        if (!sheetRowOk(qs, item, labelRule, typed)) fail('invalid_response', `Choose one complete row for the ${extra.name} sheet.`);
      };
      // A row given to save() or append() holds answers: a typed one is made by saveTyped only (v0.8).
      const answered = item => {
        if (markedTyped(item) || holdsTyped(qs, item?.answers)) fail('invalid_response', `Give answers here, or use saveTyped for a typed score in the ${extra.name} sheet.`);
        return item;
      };
      // A text answer (v0.8) tidied as it is saved (questionnaire.mjs tidyAnswers: CRLF to LF, trimmed, empty is null),
      // so a row given again compares with the row read back.
      const tidy = item => (item && typeof item === 'object' && !Array.isArray(item) ? { ...item, answers: tidyAnswers(qs, item.answers) } : item);
      // A stored row with a text answer (v0.8) that this version refuses: not a string, too long, or holding characters
      // it does not accept. Only text answers are looked at; any other fault is still a changed record.
      const texts = qs.filter(q => q.type === 'text');
      const badText = item => !holdsTyped(qs, item.answers) && texts.some(q => item.answers && typeof item.answers === 'object' &&
        textAnswerError(q, item.answers[q.id]) !== null);
      const carrierLost = item => typed !== null && carrierUnreadable(qs, typed, item.answers);
      const rowsOf = async () => {
        if (!store.key) {
          if (await extra.find()) invalidRecord(); // a sheet of encrypted rows, and no key to open them
          return [];
        }
        // A row saved twice (a lost reply, then the same append again) is kept once; the same id with other content
        // is a changed record.
        const byId = new Map(), unreadable = [];
        const listed = await extra.list();
        for (const { id, savedAt, label, answers, locked } of listed) {
          if (locked?.length) invalidRecord();
          // A carrier cell this version cannot read (reviews HC75-2 and HC75-4: a typed score outside a declaration
          // narrowed since, or a value that is no answer to the first question) makes only its own row unreadable.
          if (carrierLost({ answers })) { unreadable.push(String(id)); continue; }
          // A text answer this version does not accept (an older page wrote it: v0.7 checks no text, review HC74-2)
          // makes only its own row unreadable: it is left out and its id listed in skipped, as a row not sealed is.
          if (badText({ answers })) { unreadable.push(String(id)); continue; }
          // Text answers read as v0.8 would write them (review HC75-5: an older page did not compose to NFC or trim).
          const item = { id, savedAt, label, answers: tidyAnswers(qs, answers) };
          // A typed score with answers beside it, or at another time than its date, was not written by this API.
          if (holdsTyped(qs, answers) && !sheetRowOk(qs, item, labelRule, typed)) invalidRecord();
          checkItem(item);
          const seen = byId.get(id);
          if (seen && !sameRow(seen, item)) invalidRecord();
          if (!seen) byId.set(id, item);
        }
        // Rows not sealed as enc3 (review HC58-1) are left out by the store and named here, never trusted.
        // Rows with a text answer not accepted (review HC74-2) are named there too, and in unreadable on their own.
        const out = Object.defineProperty([...byId.values()].map(shown), 'skipped', { value: [...(listed.skipped || []), ...unreadable] });
        return Object.defineProperty(out, 'unreadable', { value: unreadable });
      };
      return Object.freeze({
        name: extra.name,
        title: extra.title,
        save: given => exclusive(async () => {
          mine();
          const item = tidy(answered(given));
          checkItem(item);
          await open(true);
          const have = await rowsOf();
          if (have.unreadable?.includes(item.id)) fail('conflict', `This row ID already belongs to a row of the ${extra.name} sheet that cannot be read.`);
          const old = have.find(row => row.id === item.id);
          if (old && (old.typed || old.savedAt !== item.savedAt || old.label !== item.label || qs.some(q => old.answers[q.id] !== item.answers[q.id]))) {
            fail('conflict', `This row ID already belongs to different answers in the ${extra.name} sheet.`);
          }
          if (!old) await extra.save(item);
          return { created: !old };
        }),
        // Several new rows in one append (B14: a burst of entries is one request), for an append-only sheet. It reads
        // nothing first, unless the last append to this sheet (from any handle of this drive store, for this account)
        // failed after it may have reached Google: then rows already there with the same content are not added again,
        // and the same id with other content is a conflict.
        append: given => exclusive(async () => {
          mine();
          if (!Array.isArray(given) || !given.length || given.length > 500 || new Set(given.map(item => item?.id)).size !== given.length) {
            fail('invalid_response', `Choose 1 to 500 new rows for the ${extra.name} sheet.`);
          }
          const items = given.map(item => tidy(answered(item)));
          items.forEach(checkItem);
          if (!store.key) await open(true);
          let fresh = items;
          if (uncertain.has(unsureKey)) {
            const have = new Map((await rowsOf()).map(row => [row.id, row]));
            for (const item of items) {
              const old = have.get(item.id);
              if (old && (old.typed || !sameRow(old, item))) {
                fail('conflict', `This row ID already belongs to different answers in the ${extra.name} sheet.`);
              }
            }
            fresh = items.filter(item => !have.has(item.id));
          }
          uncertain.add(unsureKey);
          if (fresh.length) await extra.append(fresh);
          uncertain.delete(unsureKey);
          return { created: fresh.length };
        }),
        // A score typed in from a paper test (v0.8): no answers, the score, its source and the note sealed in the first
        // question's cell, saved_at the test's date at local noon. Checked before anything is read or written.
        saveTyped: given => exclusive(async () => {
          mine();
          if (!typed) fail('configuration', `The ${extra.name} sheet does not take typed scores: give it typedScore when it is opened.`);
          if (!given || typeof given !== 'object' || Array.isArray(given)) fail('invalid_response', 'Give the typed score as { id, label, date, score, note }.');
          const unknown = Object.keys(given).filter(k => !['id', 'label', 'date', 'score', 'note'].includes(k));
          if (unknown.length) fail('invalid_response', `A typed score takes id, label, date, score and note, not ${unknown.join(', ')}.`);
          const why = typedDateError(typed, given.date) || typedScoreError(typed, given.score);
          if (why) fail('invalid_response', why);
          const { note, error } = typedNote(given.note);
          if (error) fail('invalid_response', error);
          const item = typedRow(qs, { id: given.id, label: given.label, savedAt: noonOf(given.date), score: canonicalScore(typed, given.score), date: given.date, note });
          checkItem(item);
          await open(true);
          const have = await rowsOf();
          if (have.unreadable?.includes(item.id)) fail('conflict', `This row ID already belongs to a row of the ${extra.name} sheet that cannot be read.`);
          const old = have.find(row => row.id === item.id);
          const want = typedItem(qs, item);
          if (old && JSON.stringify(old) !== JSON.stringify(want)) {
            fail('conflict', `This row ID already belongs to a different row in the ${extra.name} sheet.`);
          }
          if (!old) await extra.save(item);
          return { created: !old };
        }),
        list: () => exclusive(async () => {
          mine();
          await open(false);
          return rowsOf();
        }),
        reopen: () => exclusive(async () => {
          mine();
          await open(false);
          const { changed } = await extra.reopen();
          return { changed };
        }),
        former: () => exclusive(async () => {
          mine();
          await open(false);
          const items = [];
          let unreadable = 0;
          for (const { rows, error } of await extra.former()) {
            if (error || rows.some(r => r.locked?.length)) { unreadable++; continue; }
            const good = [];
            let bad = false;
            for (const { id, savedAt, label, answers } of rows) {
              // A row with a text answer this version refuses (review HC74-2), or a carrier cell it cannot read (reviews
              // HC75-2 and HC75-4), stays behind; the rest go across, their text answers tidied (review HC75-5).
              if (badText({ answers }) || carrierLost({ answers })) { bad = true; continue; }
              const item = { id, savedAt, label, answers: tidyAnswers(qs, answers) };
              if (!sheetRowOk(qs, item, labelRule, typed)) { good.length = 0; bad = true; break; }
              good.push(shown(item));
            }
            // Rows the store left out as not sealed (enc3, review HC58-1) cannot be carried over: the spreadsheet
            // counts as unreadable, so the person is told, while its sealed rows still go across (review HC57-3).
            if (bad || rows.skipped?.length) unreadable++;
            items.push(...good);
          }
          return { items, unreadable };
        }),
        remove: ids => exclusive(async () => {
          mine();
          await open(false);
          const before = await rowsOf();
          if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || ids.some(id => !before.some(item => item.id === id))) {
            fail('unknown_row', `Choose saved rows of the ${extra.name} sheet to delete.`);
          }
          const kept = before.filter(item => !ids.includes(item.id));
          let removed;
          try { removed = await extra.remove(ids); }
          catch (err) {
            if (err instanceof DriveStoreError) throw err;
            if (err?.status === 401 || err?.code === 'not_signed_in') fail('expired', 'Google access expired. Sign in again.');
            if (err?.code === 'sheet_changed') fail('sheet_changed', SHEET_CHANGED);
            fail('delete_stopped', 'The delete stopped part way. Open the sheet again and try Delete again.');
          }
          const after = await rowsOf();
          const byId = new Map(after.map(item => [item.id, JSON.stringify(item)]));
          if (removed !== ids.length || after.some(item => ids.includes(item.id)) ||
              kept.some(item => byId.get(item.id) !== JSON.stringify(item))) invalidRecord();
          return { removed, rows: after };
        }),
      });
    },
    // Ending a session forgets the device unconditionally, including any key an earlier version stored there, and
    // turns Google's automatic sign-in off for this site.
    signOut: () => exclusive(async () => {
      try { await forgetDevice(); } finally { store.forgetIdentity(); clear(); }
    }),
  };
}
// API v0.10: the visit's actions are the health store, whatever backend keeps the data (backend.mjs; design
// 2026-12-19-storage-two-backends.md). createHealthStore is the name from v0.10 on; createDriveStore stays for the
// sites that call it. Today both make the Google Drive store; the contract's backends follow in later v0.10 branches.
export const createHealthStore = createDriveStore;
