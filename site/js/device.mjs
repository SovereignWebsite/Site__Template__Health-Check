// Nothing about the person is kept on this device. Earlier versions could keep a return marker in local storage
// and a key in IndexedDB ("Remember me"); forgetDevice removes both. Never persist credentials, email, answers or keys.
const marker = 'health.return.v1';
const database = 'health-device-v1';

// Remove whatever an earlier version stored here: every remembered key and the return marker. Never throws, so a
// storage failure cannot block sign-in or sign-out.
export async function forgetDevice() {
  try { localStorage.removeItem(marker); } catch { /* No local storage: nothing to remove. */ }
  await new Promise(resolve => {
    try {
      const request = indexedDB.deleteDatabase(database);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch { resolve(); }
  });
}
