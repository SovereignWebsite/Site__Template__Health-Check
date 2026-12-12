// One in-memory rehearsal per page. The real stores handle consent, encryption, MIME and recovery.
// The injected services never fall through to network requests, even for unsupported operations.
const driveClientId = '374618197906-rehearsal.apps.googleusercontent.com';
const mailClientId = '235486550409-rehearsal.apps.googleusercontent.com';
const recipient = 'doctor@example.org';
const identity = {
  sub: 'synthetic-demo', name: 'Test Person', email: 'test-user@riskmandate.ai',
  hd: 'riskmandate.ai', email_verified: true,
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

function simulatedReply(subject, threadId, serial) {
  const date = new Date(Date.UTC(2026, 11, 12, 9, serial)).toUTCString();
  const title = /^re:/i.test(subject) || subject.length > 146 ? subject : 'Re: ' + subject;
  const headers = {
    From: recipient, Subject: title, Date: date, 'Message-ID': '<demo-' + serial + '@example.org>',
  };
  const reply = 'Simulated reply from a test doctor\n\nThank you for the test message. Please reply to confirm you can see this note. No person has received an email.';
  return {
    id: 'in' + serial, threadId, labelIds: ['INBOX'], sizeEstimate: 800,
    payload: {
      mimeType: 'text/plain',
      headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
      body: { data: btoa(reply).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') },
    },
  };
}

export function createRehearsal() {
  const reports = new Map(), inbox = [], rows = [];
  const sheet = 'rehearsalSheet', files = '/drive/v3/files', messages = '/gmail/v1/users/me/messages';
  let record, sent = 0, fileNumber = 0;

  function drive({ origin, pathname, searchParams }, method, headers, body, grants) {
    if (!grants.has(scope('drive.file')) || !grants.has(scope('drive.appdata'))) return denied();
    if (origin === 'https://sheets.googleapis.com') {
      const base = '/v4/spreadsheets';
      const range = base + '/' + sheet + '/values/data';
      if (method === 'POST' && pathname === base && !rows.length) {
        return Response.json({ spreadsheetId: sheet });
      }
      if (method === 'POST' && pathname === range + '!A1:append' && searchParams.get('valueInputOption') === 'RAW') {
        rows.push(...JSON.parse(body).values);
        return Response.json({});
      }
      if (method === 'GET' && pathname === range + '!1:1') return Response.json({ values: rows.slice(0, 1) });
      if (method === 'GET' && pathname === range) return Response.json({ values: rows });
      return missing();
    }
    if (origin !== 'https://www.googleapis.com') return denied();
    if (method === 'GET' && pathname === files && searchParams.get('spaces') === 'appDataFolder') {
      const show = record && searchParams.get('q') === "name = '" + record.name + "' and trashed = false";
      return Response.json({ files: show ? [{ id: 'pointer', name: record.name }] : [] });
    }
    if (method === 'GET' && pathname === files + '/pointer' && record && searchParams.get('alt') === 'media') {
      return Response.json(record.value);
    }
    if (method === 'POST' && pathname === '/upload' + files && searchParams.get('uploadType') === 'multipart') {
      const [metadata, content] = uploadParts(headers, body);
      if (metadata.parents?.[0] === 'appDataFolder' && !record) {
        record = { name: metadata.name, value: JSON.parse(content) };
        return Response.json({ id: 'pointer', name: record.name });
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

  function mail({ origin, pathname, searchParams }, method, _headers, body, grants) {
    if (origin !== 'https://gmail.googleapis.com') return denied();
    if (method === 'POST' && pathname === messages + '/send' && grants.has(scope('gmail.send'))) {
      const { raw, threadId } = JSON.parse(body);
      const mime = atob(raw.replaceAll('-', '+').replaceAll('_', '/')).split('\r\n\r\n', 1)[0];
      const subject = mime.match(/^Subject: ([^\r\n]+)/m)?.[1];
      if (mime.match(/^To: ([^\r\n]+)/m)?.[1] !== recipient || !subject) return denied();
      if (threadId && !inbox.some(item => item.threadId === threadId)) return missing();
      sent++;
      const thread = threadId || 'thread' + sent;
      if (!threadId) inbox.unshift(simulatedReply(subject, thread, sent));
      return Response.json({ id: 'out' + sent, threadId: thread });
    }
    if (method !== 'GET' || !grants.has(scope('gmail.readonly'))) return denied();
    if (pathname === messages) {
      const sender = searchParams.get('q')?.match(/from:([^\s]+)/)?.[1];
      const items = sender && sender.toLowerCase() !== recipient ? [] : inbox.slice(0, 5);
      return Response.json({ messages: items.map(({ id, threadId }) => ({ id, threadId })) });
    }
    const item = inbox.find(m => pathname === messages + '/' + m.id);
    if (!item) return missing();
    if (searchParams.get('format') === 'metadata') return Response.json({ ...item, payload: { headers: item.payload.headers } });
    return searchParams.get('format') === 'full' ? Response.json(item) : denied();
  }

  return {
    driveClientId, mailClientId, recipient,
    driveEnv: environment(driveClientId, 'https://www.googleapis.com/oauth2/v3/userinfo', drive),
    mailEnv: environment(mailClientId, 'https://openidconnect.googleapis.com/v1/userinfo', mail),
    readerCopy(fileId) {
      const report = reports.get(fileId);
      return report?.permission ? report.content : null;
    },
  };
}
