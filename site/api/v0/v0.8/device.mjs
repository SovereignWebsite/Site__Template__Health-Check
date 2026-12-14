// What this device keeps: one flag saying "this browser signed in to the Google visit", so a refresh offers
// "Continue as before" (Dinis, 13 Dec 2026: "when I refresh the page/site it should remember me"). The flag is a
// time only (when this browser last signed in), never an email, name, token, key or answer. It lives until the person
// ends the session (End session, sign-out, account change) or until it has not been renewed for seven days.
// Earlier versions could keep a return marker in local storage and a key in IndexedDB ("Remember me"); forgetDevice
// removes those too. Never persist credentials, email, answers or keys. Every storage call is in try/catch.
const marker = 'health.return.v1';
const database = 'health-device-v1';
export const SIGNED_IN_FLAG = 'health.signed-in.v1';
// Remember me, explicit and with reliable removal, expiry 7 days idle (Dinis, 13 Dec 2026 ~00:22Z).
export const IDLE_DAYS = 7;
const IDLE_MS = IDLE_DAYS * 24 * 60 * 60 * 1000;

// Set or renew the flag at each sign-in. Never throws.
export function rememberSignIn(now = Date.now()) {
  try { localStorage.setItem(SIGNED_IN_FLAG, String(Math.floor(now))); } catch { /* No local storage: a refresh asks again. */ }
}

// True when this browser signed in within the last seven days. An unreadable, future or expired flag is removed
// (that is the idle expiry) and reads as false. Never throws.
export function signInRemembered(now = Date.now()) {
  try {
    const value = localStorage.getItem(SIGNED_IN_FLAG);
    if (value === null) return false;
    const at = /^\d{1,16}$/.test(value) ? Number(value) : NaN;
    if (Number.isFinite(at) && at <= now + 60_000 && now - at <= IDLE_MS) return true;
    localStorage.removeItem(SIGNED_IN_FLAG);
  } catch { /* No local storage: nothing remembered. */ }
  return false;
}

// End of session: remove the sign-in flag, whatever an earlier version stored here, the sign-in this browser kept
// (config.staySignedIn, G17 persist 'device', since v0.10.0: local storage `g17.device.v1.<clientId>`, sealed) and G17's key
// pair for it (IndexedDB "g17-tabseal": a key that seals, never a token, email or answer). G17's own sign-out removes
// the entry too (store.mjs endSession()); removing it here as well covers an End session with no store open. Without
// the pair no entry opens, so a reload anywhere in this browser asks for a tap. Never throws, so a storage failure
// cannot block sign-in or sign-out.
export const TAB_KEYS_DATABASE = 'g17-tabseal';
export const DEVICE_SIGN_IN_PREFIX = 'g17.device.v1.';
export async function forgetDevice() {
  try { localStorage.removeItem(SIGNED_IN_FLAG); } catch { /* No local storage: nothing to remove. */ }
  try {
    const kept = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(DEVICE_SIGN_IN_PREFIX)) kept.push(k); }
    for (const k of kept) localStorage.removeItem(k);
  } catch { /* No local storage: nothing kept. */ }
  await forgetEarlierVersions();
  await deleteDatabase(TAB_KEYS_DATABASE);
}

// At every sign-in: remove what an earlier version stored here (every remembered key and the return marker), and
// leave the sign-in flag, so a failed or cancelled sign-in, or a rehearsal sign-in, removes nothing. Never throws.
export async function forgetEarlierVersions() {
  try { localStorage.removeItem(marker); } catch { /* No local storage: nothing to remove. */ }
  await deleteDatabase(database);
}
function deleteDatabase(name) {
  return new Promise(resolve => {
    try {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch { resolve(); }
  });
}
