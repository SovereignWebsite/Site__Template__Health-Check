// sheets.mjs: Google Sheets as a simple table store, with drive.file access (only sheets this app made).
// Row 1 holds the column names; column A is "_row", a random id per row. A confidential column's header is
// "enc:<name>" and its cells are AES-GCM encrypted with the user's column key (keystore.mjs columnKey), bound to
// spreadsheet id, column name and row id, so a cell copied to another sheet, column or row fails to decrypt.
// Values are written RAW, so text such as "=IMPORTXML(...)" is stored as text, never run as a formula.
import { GoogleApiError, check } from './errors.mjs';
import { encryptCell, decryptCell } from './keystore.mjs';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const TAB = 'data';
const COL = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/;
const ROW = '_row';
const bind = (id, column, row) => `${id}\n${column}\n${row}`;

const header = (c) => (c.confidential ? `enc:${c.name}` : c.name);
const parseHeader = (h) => (h.startsWith('enc:') ? { name: h.slice(4), confidential: true } : { name: h, confidential: false });

export function createSheets(session, { columnKey } = {}) {
  const need = () => { if (!session.has('file')) throw new GoogleApiError(0, 'Drive file access not granted: call grant(["file"]) from a user action'); };
  const keyFor = () => { if (!columnKey) throw new GoogleApiError(0, 'a confidential column needs the user key: createSheets(session, { columnKey })'); return columnKey; };

  async function columns(id) {
    const res = await check(await session.fetch(`${API}/${encodeURIComponent(id)}/values/${TAB}!1:1`), 'read header');
    const head = (await res.json()).values?.[0] ?? [];
    if (head[0] !== ROW) throw new GoogleApiError(0, 'not a table this library made (no _row column)');
    return head.slice(1).map(parseHeader);
  }

  return {
    /** create(title, [{ name, confidential }]) -> { id, url, columns } */
    async create(title, cols) {
      need();
      if (!cols?.length) throw new GoogleApiError(0, 'a table needs at least one column');
      for (const c of cols) if (!COL.test(c.name)) throw new GoogleApiError(0, `column name not allowed: ${c.name}`);
      const res = await check(await session.fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ properties: { title: String(title) }, sheets: [{ properties: { title: TAB } }] }) }), 'create spreadsheet');
      const sheet = await res.json();
      await check(await session.fetch(`${API}/${encodeURIComponent(sheet.spreadsheetId)}/values/${TAB}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [[ROW, ...cols.map(header)]] }) }), 'write header');
      return { id: sheet.spreadsheetId, url: sheet.spreadsheetUrl, columns: cols.map((c) => ({ name: c.name, confidential: !!c.confidential })) };
    },
    columns: async (id) => { need(); return columns(id); },
    /** append(id, [{ column: value, ... }]) : confidential columns are encrypted before they leave the browser. */
    async append(id, rows) {
      need();
      const cols = await columns(id);
      const values = [];
      for (const row of rows) {
        const unknown = Object.keys(row).filter((k) => !cols.some((c) => c.name === k));
        if (unknown.length) throw new GoogleApiError(0, `no such column: ${unknown.join(', ')}`);
        const rowId = globalThis.crypto.randomUUID();
        const out = [rowId];
        for (const c of cols) {
          const v = row[c.name] ?? '';
          out.push(c.confidential ? await encryptCell(keyFor(), v, bind(id, c.name, rowId)) : String(v));
        }
        values.push(out);
      }
      await check(await session.fetch(`${API}/${encodeURIComponent(id)}/values/${TAB}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) }), 'append rows');
      return values.length;
    },
    /** read(id) -> [{ column: value }] with confidential columns decrypted. */
    async read(id) {
      need();
      const res = await check(await session.fetch(`${API}/${encodeURIComponent(id)}/values/${TAB}?valueRenderOption=UNFORMATTED_VALUE`), 'read rows');
      const [head = [], ...body] = (await res.json()).values ?? [];
      if (head[0] !== ROW) throw new GoogleApiError(0, 'not a table this library made (no _row column)');
      const cols = head.slice(1).map(parseHeader);
      const out = [];
      for (const r of body) {
        const rowId = String(r[0] ?? '');
        const row = {};
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i], v = r[i + 1] ?? '';
          row[c.name] = c.confidential ? await decryptCell(keyFor(), String(v), bind(id, c.name, rowId)) : String(v);
        }
        out.push(row);
      }
      return out;
    },
  };
}
