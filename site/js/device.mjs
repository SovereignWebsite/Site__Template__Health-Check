// A browser remembers a pseudonymous account marker and a non-exportable
// key handle. Never persist credentials, email, answers or recovery text.
const marker = 'health.return.v1';
export async function fingerprint(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hc-device-v1/' + value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export function returning(value) {
  try {
    if (value === null) localStorage.removeItem(marker);
    else if (value) localStorage.setItem(marker, value);
    return localStorage.getItem(marker);
  } catch { return null; }
}
export async function deviceKey(owner, wrapped, key) {
  const id = await fingerprint(owner + '/' + wrapped);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('health-device-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onerror = request.onblocked = () => reject(Error('Device storage unavailable'));
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('keys', key === undefined ? 'readonly' : 'readwrite');
        const keys = tx.objectStore('keys');
        const op = key === null ? keys.delete(id) : key ? keys.put(key, id) : keys.get(id);
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(Error('Device storage unavailable'));
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

// Forget this device on sign-out: every remembered key and the return marker, whatever this session knows
// (a key stored on an earlier visit, under an older wrapped key, or for a session that has already ended).
export async function forgetDevice() {
  returning(null);
  await new Promise(resolve => {
    try {
      const request = indexedDB.deleteDatabase('health-device-v1');
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch { resolve(); }
  });
}
