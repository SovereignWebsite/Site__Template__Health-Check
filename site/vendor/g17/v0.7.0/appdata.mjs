// appdata.mjs: JSON files in the user's Drive app data folder (scope drive.appdata).
// session: from token.mjs createSession (its fetch adds the token, only to Google's API hosts).
import { GoogleApiError, check } from './errors.mjs';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const NAME = /^[A-Za-z0-9._-]{1,100}$/; // also keeps the Drive query free of quotes
export const KEY_FILE = 'sw-user-key.json';

export function createAppData(session) {
  const need = () => { if (!session.has('appdata')) throw new GoogleApiError(0, 'app data access not granted: call grant(["appdata"]) from a user action'); };
  const valid = (name) => { if (!NAME.test(name)) throw new GoogleApiError(0, `file name not allowed: ${name}`); };

  async function find(name) {
    valid(name); need();
    const u = new URL(API);
    u.searchParams.set('spaces', 'appDataFolder');
    u.searchParams.set('q', `name = '${name}' and trashed = false`);
    u.searchParams.set('fields', 'files(id,name,modifiedTime)');
    const res = await check(await session.fetch(u.href), `list app data ${name}`);
    return (await res.json()).files?.[0] ?? null;
  }

  const api = {
    find,
    /** Read a JSON file, or null if there is none. */
    async read(name) {
      const f = await find(name);
      if (!f) return null;
      const res = await check(await session.fetch(`${API}/${encodeURIComponent(f.id)}?alt=media`), `read app data ${name}`);
      return res.json();
    },
    /** Write a JSON file: creates it in appDataFolder, or replaces the content of the one there. */
    async write(name, value) {
      const existing = await find(name);
      const body = JSON.stringify(value);
      if (existing) {
        const res = await check(await session.fetch(`${UPLOAD}/${encodeURIComponent(existing.id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }), `update app data ${name}`);
        return res.json();
      }
      const boundary = `sw-${globalThis.crypto.randomUUID()}`;
      const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
      const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
      const res = await check(await session.fetch(`${UPLOAD}?uploadType=multipart&fields=id,name`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart }), `create app data ${name}`);
      return res.json();
    },
    async remove(name) {
      const f = await find(name);
      if (!f) return false;
      await check(await session.fetch(`${API}/${encodeURIComponent(f.id)}`, { method: 'DELETE' }), `delete app data ${name}`);
      return true;
    },
    /** The user's key blob (keystore.mjs newUserKey().blob). */
    saveKeyBlob: (blob) => api.write(KEY_FILE, blob),
    loadKeyBlob: () => api.read(KEY_FILE),
  };
  return api;
}
