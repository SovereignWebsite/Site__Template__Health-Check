// A separate, opt-in Gmail session for synthetic tests. Use the RiskMandate Internal
// web client for this origin. Never reuse the Drive client or its access token.
// The Gmail read scope can access the mailbox. Only the UI's test subset is queried.
// Every send needs explicit consent and a separate send() call after user review.
const USER = 'https://openidconnect.googleapis.com/v1/userinfo';
const MESSAGES = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const IDENTITY = ['openid', 'email', 'profile'];
const SEND = 'https://www.googleapis.com/auth/gmail.send';
const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const LIMIT = 5;
const HEADERS = ['From', 'Subject', 'Date', 'Message-ID'];
const encoder = new TextEncoder();

export class MailError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'MailError';
    this.code = code;
    this.status = status;
  }
}

function check(ok, code, message, status) {
  if (!ok) throw new MailError(code, message, status);
}

// Deliberately support a single simple address. No display names in outgoing mail.
function address(value) {
  if (typeof value !== 'string' || value.length > 254 || /[^!-~]/.test(value)) return false;
  const [local, host, ...rest] = value.split('@');
  return !rest.length && local.length <= 64 && /^[A-Za-z0-9_+%-]+(?:\.[A-Za-z0-9_+%-]+)*$/.test(local)
    && !!host?.includes('.') && host.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s));
}
const subjectOk = s => typeof s === 'string' && s.length <= 150 && !/[^ -~]/.test(s)
  && /^(?:re: *)?\[Health Check test\](?: |$)/i.test(s) && !s.includes('=?');
const idOk = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s);
function header(part, name) {
  const matches = part?.headers?.filter(h => h.name?.toLowerCase() === name.toLowerCase());
  const value = matches?.length === 1 && matches[0].value;
  return typeof value === 'string' && !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : '';
}

// Keep only matching metadata. The search query alone cannot enforce a subject prefix.
function summary(item, sender) {
  const { id, threadId, payload, labelIds, sizeEstimate } = item;
  if (!idOk(id) || !idOk(threadId) || !labelIds?.includes('INBOX') || sizeEstimate > 131072) return null;
  const subject = header(payload, 'Subject');
  const raw = header(payload, 'From');
  const from = raw.match(/^[^<>]*<([^<>]+)>$/)?.[1] || raw;
  const messageId = header(payload, 'Message-ID');
  if (!subjectOk(subject) || !address(from) || (sender && from.toLowerCase() !== sender.toLowerCase())) return null;
  if (!/^<[a-z0-9.!#$%&'*+\/=?^_~-]+@[a-z0-9.-]+>$/i.test(messageId) || messageId.length > 255) return null;
  return Object.freeze({ id, threadId, from, subject, date: header(payload, 'Date'), messageId });
}

function plainBody(payload) {
  const error = 'Open this message in Gmail. Only small plain-text test messages without attachments are supported.';
  const parts = payload.mimeType === 'multipart/alternative' ? payload.parts : [payload];
  check(Array.isArray(parts) && parts.length <= 2 && [payload, ...parts].every(p =>
    !p.filename && !p.body?.attachmentId && !/^attachment/i.test(header(p, 'Content-Disposition'))),
  'content', error);
  const text = parts.filter(p => p.mimeType === 'text/plain');
  check(text.length === 1 && parts.every(p => ['text/plain', 'text/html'].includes(p.mimeType) && !p.parts?.length), 'content', error);
  const data = text[0].body?.data;
  check(typeof data === 'string' && data.length <= 65536 && /^[\w-]*={0,2}$/.test(data), 'content', error);
  try {
    const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { throw new MailError('content', error); }
}

function base64(text) {
  return btoa(String.fromCharCode(...encoder.encode(text)));
}

// Guard both the review screen and direct sends. A Drive file ID can resemble
// a compact G17 phrase. Exempt only the file ID in the body, never its query.
export function hasRecoveryPhrase(subject, body) {
  const grouped = /(?:[a-z0-9]{4}[-\s]+){7}[a-z0-9]{4}/i;
  const compact = /[a-z0-9]{32}/i;
  const report = /https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view\b/gi;
  return grouped.test(subject) || grouped.test(body) || compact.test(subject)
    || compact.test(body.replace(report, ' '));
}

function compose({ to, subject, body, threadId, inReplyTo }, from, opened) {
  check(address(to), 'recipient', 'Enter one test email address.');
  check(subjectOk(subject), 'subject', 'Use an ASCII test subject beginning with [Health Check test].');
  check(typeof body === 'string' && body.trim() && body.length <= 8000 && encoder.encode(body).length <= 8000,
    'body', 'Enter a short fictional note, up to 8,000 UTF-8 bytes.');
  check(!hasRecoveryPhrase(subject, body), 'recovery_phrase', 'Do not put a recovery phrase in an email.');
  const headers = ['From: ' + from, 'To: ' + to, 'Subject: ' + subject];
  const reply = threadId != null || inReplyTo != null;
  if (reply) {
    check(opened && opened.from === to && opened.threadId === threadId && opened.messageId === inReplyTo
      && opened.subject === subject, 'reply', 'Open the original test message and reply to its sender.');
    headers.push('In-Reply-To: ' + inReplyTo, 'References: ' + inReplyTo);
  }
  headers.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
  const lines = base64(body.replace(/\r\n?|\n/g, '\r\n')).match(/.{1,76}/g);
  const mime = [...headers, '', ...lines, ''].join('\r\n');
  const raw = base64(mime).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return reply ? { raw, threadId } : { raw };
}

function validateGrant(response, requested) {
  check(response?.access_token && !response.error && Number.isFinite(Number(response.expires_in)) && Number(response.expires_in) > 0,
    'consent', 'Google did not grant access. Try again when ready.');
  const granted = new Set(String(response.scope || '').split(/\s+/).filter(Boolean)
    .map(s => s.replace(/^https:\/\/www\.googleapis\.com\/auth\/userinfo\.(email|profile)$/, '$1')));
  check(granted.size === requested.length && requested.every(s => granted.has(s)), 'scope', 'Gmail permissions did not match this action.', 403);
}

/**
 * Each authorise call must start inside a user gesture. Access stays in memory.
 * env.gis, env.fetch and env.now let tests run without Google or a real account.
 */
export function createMailStore({ clientId = '', env = {}, domain = 'riskmandate.ai' } = {}) {
  const now = env.now || Date.now;
  const gis = () => env.gis ?? globalThis.google?.accounts?.oauth2;
  let user = null, grant = null, opened = null, epoch = 0, pending = false;
  const listed = new Map();

  function signOut() {
    epoch++;
    user = grant = opened = null;
    listed.clear();
    pending = false;
  }

  function current(version) {
    check(version === epoch, 'cancelled', 'The Gmail session changed. Start again.');
  }

  // All paths are built in this module from constants and validated resource IDs.
  async function request(url, access, data) {
    const endpoint = new URL(url);
    check(url === USER || (endpoint.origin === 'https://gmail.googleapis.com' && url.startsWith(MESSAGES)),
      'destination', 'Unrecognised Gmail endpoint.');
    const message = data ? 'Send unconfirmed. Check Sent in Gmail before retrying.' : 'Google could not complete this request.';
    const headers = new Headers();
    headers.set('Authorization', 'Bearer ' + access);
    if (data) headers.set('Content-Type', 'application/json');
    let response;
    try {
      response = await (env.fetch ?? globalThis.fetch)(url, {
        headers, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
        ...(data ? { method: 'POST', body: JSON.stringify(data) } : { method: 'GET' }),
      });
    } catch { throw new MailError('network', message); }
    check(response.ok, 'google', message, response.status);
    try { return await response.json(); }
    catch { throw new MailError('response', message, response.status); }
  }

  async function authorise(action) {
    check(/^235486550409-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) && domain === 'riskmandate.ai',
      'configuration', 'Configure the dedicated RiskMandate Internal Gmail client.');
    check(gis()?.initTokenClient, 'configuration', 'Google Identity Services has not loaded.');
    check(!pending, 'busy', 'Finish the current Gmail authorisation first.');
    if (action) check(user, 'sign_in', 'Sign in to your Workspace account first.');
    else signOut();
    const version = ++epoch;
    pending = true;
    grant = null;
    const requested = action ? [...IDENTITY, action] : IDENTITY;
    try {
      const response = await new Promise((resolve, reject) => {
        const cancelled = () => reject(new MailError('consent', 'Gmail authorisation did not finish.'));
        try {
          gis().initTokenClient({
            client_id: clientId, scope: requested.join(' '), include_granted_scopes: false, hd: domain,
            ...(user ? { login_hint: user.sub } : {}),
            callback: resolve, error_callback: cancelled,
          }).requestAccessToken();
        } catch { cancelled(); }
      });
      current(version);
      validateGrant(response, requested);
      const expiry = now() + Number(response.expires_in) * 1000;
      const profile = await request(USER, response.access_token);
      current(version);
      if (!profile?.sub || profile.email_verified !== true || profile.hd !== domain || !address(profile.email)
          || !profile.email.toLowerCase().endsWith('@' + domain)) {
        signOut();
        throw new MailError('workspace', 'Use your verified RiskMandate Workspace account.', 403);
      }
      if (user && (user.sub !== profile.sub || user.email !== profile.email)) {
        signOut();
        throw new MailError('account_changed', 'The Gmail account changed. Sign in again.', 403);
      }
      user = Object.freeze({ sub: profile.sub, email: profile.email, name: profile.name || '' });
      grant = { action, access: response.access_token, expiry };
      return user;
    } finally { if (version === epoch) pending = false; }
  }

  function requireGrant(action) {
    check(grant?.action === action, 'permission', 'Approve Gmail access for this action first.');
    check(grant.expiry > now(), 'expired', 'Gmail access expired. Approve this action again.', 401);
    return grant.access;
  }

  async function inbox(sender = '') {
    requireGrant(READ);
    check(sender === '' || address(sender), 'recipient', 'Check the test sender’s email address.');
    const version = epoch;
    const query = new URLSearchParams({
      labelIds: 'INBOX', maxResults: String(LIMIT),
      q: 'subject:"[Health Check test]" -has:attachment' + (sender ? ' from:' + sender : ''),
      fields: 'messages(id)',
    });
    listed.clear();
    opened = null;
    const page = await request(MESSAGES + '?' + query, requireGrant(READ));
    current(version);
    const fields = new URLSearchParams({ format: 'metadata', fields: 'id,threadId,labelIds,sizeEstimate,payload(headers)' });
    for (const name of HEADERS) fields.append('metadataHeaders', name);
    const result = [];
    for (const { id } of (page.messages || []).slice(0, LIMIT)) {
      if (!idOk(id)) continue;
      const meta = await request(MESSAGES + '/' + id + '?' + fields, requireGrant(READ));
      current(version);
      const row = summary(meta, sender);
      if (row && row.id === id) result.push(row);
    }
    for (const row of result) listed.set(row.id, row);
    return result;
  }

  async function read(id) {
    const version = epoch;
    const access = requireGrant(READ);
    const original = listed.get(id);
    check(original, 'selection', 'Choose a message from the test inbox.');
    opened = null;
    const item = await request(MESSAGES + '/' + id + '?format=full&fields=id,threadId,labelIds,sizeEstimate,payload', access);
    current(version);
    const meta = summary(item, original.from);
    check(listed.get(id) === original && meta && Object.keys(original).every(k => meta[k] === original[k]),
      'selection', 'The test message changed. Refresh the inbox.');
    const body = plainBody(item.payload);
    opened = original;
    return { ...original, body };
  }

  async function send(draft) {
    const version = epoch;
    const access = requireGrant(SEND);
    const data = compose(draft, user.email, opened);
    grant.action = null; // Consume once, even when the network reply is lost.
    const result = await request(MESSAGES + '/send', access, data);
    current(version);
    check(idOk(result?.id) && idOk(result?.threadId), 'response', 'Check Sent in Gmail before retrying.');
    return { id: result.id, threadId: result.threadId };
  }

  async function disconnect() {
    const access = grant?.access;
    signOut();
    if (access) await new Promise((resolve, reject) => {
      const failed = () => reject(new MailError('revoke', 'Signed out locally. Check Google Account permissions to confirm disconnection.'));
      try { gis().revoke(access, result => result?.successful ? resolve() : failed()); }
      catch { failed(); }
    });
  }

  return { signIn: () => authorise(null), authoriseSend: () => authorise(SEND),
    authoriseRead: () => authorise(READ), send, inbox, read, signOut, disconnect };
}
