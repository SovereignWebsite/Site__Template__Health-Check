// One in-memory rehearsal per page. The shared store handles consent, encryption and recovery.
// The injected services never fall through to network requests, even for unsupported operations.
import { getConfig } from './site-config.mjs';
// The pains spreadsheet's title, as store.mjs makes it (config.painTitle), read when the rehearsal is made. A config
// handed in (createRehearsal({ config }), the same one given to createDriveStore) wins over the global one.
const painTitle = (config) => config?.painTitle || getConfig().painTitle || 'Health check pains';
const driveClientId = '374618197906-rehearsal.apps.googleusercontent.com';
const recipient = 'doctor@example.org';
const identity = {
  sub: 'synthetic-demo', name: 'Test Person', email: 'patient@example.org',
};
const denied = () => Response.json({}, { status: 403 });
const missing = () => Response.json({}, { status: 404 });
const removed = () => new Response(null, { status: 204 });
const scope = name => 'https://www.googleapis.com/auth/' + name;

function environment(clientId, profile, service) {
  let grants = new Set();
  const token = 'simulation-' + clientId.split('-')[0];
  return {
    gis: {
      initTokenClient(options) {
        return { requestAccessToken() {
          if (options.client_id !== clientId || options.include_granted_scopes !== false) {
            options.callback({ error: 'access_denied' });
            return;
          }
          grants = new Set(options.scope.split(' '));
          options.callback({ access_token: token, expires_in: 3600, scope: options.scope });
        } };
      },
      revoke(_token, callback) { grants.clear(); callback({ successful: true }); },
    },
    async fetch(url, init = {}) {
      const headers = new Headers(init.headers);
      if (headers.get('authorization') !== 'Bearer ' + token || !grants.has('openid')) return denied();
      const endpoint = new URL(url), method = init.method || 'GET';
      if (endpoint.href === profile && method === 'GET') return Response.json(identity);
      return service(endpoint, method, headers, init.body, grants);
    },
  };
}

function uploadParts(headers, body) {
  const boundary = headers.get('content-type').split('boundary=')[1];
  const parts = body.split('--' + boundary).slice(1, 3);
  const [metadata, content] = parts.map(part => part.slice(part.indexOf('\r\n\r\n') + 4, -2));
  return [JSON.parse(metadata), content];
}

export function createRehearsal({ config } = {}) {
  const reports = new Map(), rows = [];
  const sheet = 'rehearsalSheet', files = '/drive/v3/files';
  const painSheet = 'rehearsalPainSheet', sheets = new Map([[sheet, rows]]);
  const appData = new Map(); // One entry per named file, just like the check page.
  const extraTitles = new Map(); // A further sheet's title -> its spreadsheet id.
  const titles = new Map(); // Each spreadsheet's id -> its title.
  const PAIN_TITLE = painTitle(config);
  let fileNumber = 0, appDataNumber = 0, appDataWrites = 0;
  // Each app data write a new modifiedTime, as Drive gives (a questions file written elsewhere is told by it, review HC62-1).
  const modified = () => new Date(Date.UTC(2026, 0, 1) + (++appDataWrites)).toISOString();

  function drive({ origin, pathname, searchParams }, method, headers, body, grants) {
    if (!grants.has(scope('drive.file')) || !grants.has(scope('drive.appdata'))) return denied();
    if (origin === 'https://sheets.googleapis.com') {
      const base = '/v4/spreadsheets';
      // The spreadsheets the visit makes: the answers, then (on a first entry for where it hurts) the pains, and any
      // further sheet a site opens (store.mjs openSheet(), B13), each once by its title, after the answers.
      if (method === 'POST' && pathname === base) {
        const title = JSON.parse(body)?.properties?.title;
        const made = id => { titles.set(id, title); return Response.json({ spreadsheetId: id }); };
        if (!rows.length && title !== PAIN_TITLE) return made(sheet);
        if (title === PAIN_TITLE && !sheets.has(painSheet)) {
          sheets.set(painSheet, []);
          return made(painSheet);
        }
        if (rows.length && typeof title === 'string' && title !== PAIN_TITLE && !extraTitles.has(title)) {
          const id = 'rehearsalExtraSheet' + (extraTitles.size + 1);
          extraTitles.set(title, id);
          sheets.set(id, []);
          return made(id);
        }
        return denied();
      }
      // Remove older checks: the tab's id, then deleteDimension row requests applied in order.
      const [, sheetOnly, batch] = pathname.match(/^\/v4\/spreadsheets\/(\w+)(:batchUpdate)?$/) || [];
      if (sheetOnly && sheets.has(sheetOnly)) {
        // The spreadsheet's title (store.mjs checks a pointer's spreadsheet by it) and its one tab.
        if (method === 'GET' && !batch) return Response.json({ properties: { title: titles.get(sheetOnly) }, sheets: [{ properties: { sheetId: 0, title: 'data' } }] });
        if (method === 'POST' && batch) {
          const table = sheets.get(sheetOnly);
          for (const { deleteDimension } of JSON.parse(body).requests || []) {
            const { sheetId, dimension, startIndex, endIndex } = deleteDimension?.range || {};
            if (sheetId !== 0 || dimension !== 'ROWS' || !(startIndex > 0) || endIndex !== startIndex + 1 || startIndex >= table.length) return denied();
            table.splice(startIndex, 1);
          }
          return Response.json({});
        }
      }
      const [, id, rest] = pathname.match(/^\/v4\/spreadsheets\/(\w+)\/values\/(data.*)$/) || [];
      const table = sheets.get(id);
      if (!table) return missing();
      if (method === 'POST' && rest === 'data!A1:append' && searchParams.get('valueInputOption') === 'RAW') {
        table.push(...JSON.parse(body).values);
        return Response.json({});
      }
      if (method === 'GET' && rest === 'data!1:1') return Response.json({ values: table.slice(0, 1) });
      if (method === 'GET' && rest === 'data') return Response.json({ values: table });
      return missing();
    }
    if (origin !== 'https://www.googleapis.com') return denied();
    if (method === 'GET' && pathname === files && searchParams.get('spaces') === 'appDataFolder') {
      const query = searchParams.get('q');
      const matches = [...appData.values()].filter(({ name }) => query === "name = '" + name + "' and trashed = false");
      return Response.json({ files: matches.map(({ id, name, modifiedTime }) => ({ id, name, ...(modifiedTime ? { modifiedTime } : {}) })) });
    }
    if (method === 'GET' && pathname.startsWith(files + '/') && searchParams.get('alt') === 'media') {
      const record = appData.get(pathname.slice(files.length + 1));
      return record ? Response.json(record.value) : missing();
    }
    // Only Remove older checks deletes an app data file: the older wrapped key, once its rows are removed.
    if (method === 'DELETE' && pathname.startsWith(files + '/') && appData.has(pathname.slice(files.length + 1))) {
      appData.delete(pathname.slice(files.length + 1));
      return removed();
    }
    // Replacing a file's content: the store does it only for the person's questions file (B10).
    if (method === 'PATCH' && pathname.startsWith('/upload' + files + '/') && searchParams.get('uploadType') === 'media') {
      const record = appData.get(pathname.slice(files.length + 8));
      if (!record) return missing();
      record.value = JSON.parse(body);
      record.modifiedTime = modified();
      return Response.json({ id: record.id, name: record.name });
    }
    if (method === 'POST' && pathname === '/upload' + files && searchParams.get('uploadType') === 'multipart') {
      const [metadata, content] = uploadParts(headers, body);
      if (metadata.parents?.[0] === 'appDataFolder' && metadata.mimeType === 'application/json') {
        const name = metadata.name;
        if ([...appData.values()].some(file => file.name === name)) return denied();
        const id = 'appdata-' + (++appDataNumber);
        appData.set(id, { id, name, value: JSON.parse(content), modifiedTime: modified() });
        return Response.json({ id, name });
      }
      if (metadata.mimeType !== 'text/plain' || metadata.parents) return denied();
      const id = 'rehearsalSnapshot' + (++fileNumber);
      reports.set(id, { content });
      return Response.json({ id, name: metadata.name, webViewLink: 'https://drive.google.com/file/d/' + id + '/view' });
    }
    const match = pathname.match(/^\/drive\/v3\/files\/(rehearsalSnapshot\d+)\/permissions(?:\/([\w-]+))?$/);
    const report = match && reports.get(match[1]);
    if (!report) return missing();
    if (method === 'POST' && !match[2] && searchParams.get('sendNotificationEmail') === 'false') {
      const { type, role, emailAddress } = JSON.parse(body);
      if (type !== 'user' || role !== 'reader' || emailAddress !== recipient) return denied();
      report.permission = 'viewer-' + match[1];
      return Response.json({ type, role, id: report.permission });
    }
    if (method === 'DELETE' && match[2] && match[2] === report.permission) {
      delete report.permission;
      return removed();
    }
    return missing();
  }

  return {
    driveClientId, recipient,
    driveEnv: environment(driveClientId, 'https://www.googleapis.com/oauth2/v3/userinfo', drive),
    readerCopy(fileId) {
      const report = reports.get(fileId);
      return report?.permission ? report.content : null;
    },
  };
}
