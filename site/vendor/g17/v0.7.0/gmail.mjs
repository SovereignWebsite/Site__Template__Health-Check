// gmail.mjs: Gmail through the shared session (token.mjs createSession with GMAIL_SCOPES and GMAIL_HOSTS), G26.
// Metadata first: labels, message lists and headers need gmail.metadata (or readonly). Searching and reading a whole
// message need gmail.readonly, a restricted scope, asked for only by an explicit grant. Sending needs gmail.send.
// gmail.modify (v0.5.0) changes labels, read state, archive, trash and drafts; Google lets a modify token also read the
// whole mailbox and send, so a held modify satisfies those checks too (pages must say so before asking for it).
// Each call checks its permission before any request. Messages are plain text; headers are refused if they hold a
// line break, so a caller's text can never add a header (no Bcc injection).
import { GoogleApiError, check } from './errors.mjs';

export const GMAIL_SCOPES = Object.freeze({
  metadata: 'https://www.googleapis.com/auth/gmail.metadata',
  readonly: 'https://www.googleapis.com/auth/gmail.readonly',
  send: 'https://www.googleapis.com/auth/gmail.send',
  modify: 'https://www.googleapis.com/auth/gmail.modify',
});
export const GMAIL_HOSTS = Object.freeze(['gmail.googleapis.com']);
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEADERS = ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID', 'References', 'Reply-To'];
const ADDR = "[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+";
// G27 (GM-1): one parse only. A bare address, or a display name and the address in matched brackets. An unquoted
// name may not hold <>@",;\ ; a quoted one may not hold " or \ . The name is written back quoted when it holds
// RFC 5322 specials, and RFC 2047 encoded when it is not ASCII.
const BARE = new RegExp(`^<?(${ADDR})>?$`);
const NAMED = new RegExp(`^(?:"([^"\\\\]*)"|([^<>@",;\\\\]*?))\\s*<(${ADDR})>$`);

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const b64url = (s) => b64(enc.encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const noBreak = (v, what) => { if (/[\r\n]/.test(String(v))) throw new GoogleApiError(0, `line breaks are not allowed in ${what}`); return String(v); };
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(enc.encode(s))}?=`); // RFC 2047 for non-ASCII
function addressList(v, what) {
  const list = (Array.isArray(v) ? v : [v]).filter((x) => x !== undefined && x !== '');
  if (list.length > 50) throw new GoogleApiError(0, `at most 50 addresses in ${what}`);
  return list.map((a) => {
    if (String(a).length > 320) throw new GoogleApiError(0, `not an email address in ${what}: too long`); // G28-2: before any pattern
    const s = noBreak(a, what).trim();
    const bare = BARE.exec(s);
    if (bare && (s[0] === '<') === s.endsWith('>')) return bare[1];
    const named = NAMED.exec(s);
    if (!named) throw new GoogleApiError(0, `not an email address in ${what}: ${a}`);
    const name = (named[1] ?? named[2]).trim().replace(/\s+/g, ' ');
    if (!name) return named[3];
    const shown = !/^[\x20-\x7e]*$/.test(name) ? word(name) : /[()<>[\]:;@\\,."]/.test(name) ? `"${name}"` : name;
    return `${shown} <${named[3]}>`;
  });
}
const addresses = (v, what) => addressList(v, what).join(', ');
const addressKey = (formatted) => (/<([^<>]+)>$/.exec(formatted)?.[1] || formatted).toLowerCase();
// A header's address list (sender-controlled), split on commas outside quotes and angle brackets in one pass.
const MAX_LIST = 50 * 320;
function splitList(header, what) {
  const s = String(header || '');
  if (s.length > MAX_LIST) throw new GoogleApiError(0, `not an email address in ${what}: too long`);
  const out = [];
  let quoted = false, angle = false, start = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '"' && !angle) quoted = !quoted;
    else if (c === '<' && !quoted) angle = true;
    else if (c === '>' && !quoted) angle = false;
    else if (c === ',' && !quoted && !angle) { out.push(s.slice(start, k)); start = k + 1; }
  }
  out.push(s.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}
function message({ to, cc, subject = '', text = '', extra = [] }) {
  const toList = addresses(to, 'To');
  if (!toList) throw new GoogleApiError(0, 'not an email address in To: at least one is needed');
  const lines = [`To: ${toList}`];
  if (cc && (Array.isArray(cc) ? cc.length : true)) lines.push(`Cc: ${addresses(cc, 'Cc')}`);
  lines.push(`Subject: ${word(noBreak(subject, 'the subject'))}`);
  for (const [k, v] of extra) lines.push(`${k}: ${noBreak(v, k)}`);
  lines.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
  const body = b64(enc.encode(String(text))).replace(/.{76}/g, '$&\r\n');
  return `${lines.join('\r\n')}\r\n\r\n${body}`;
}
// Reading (v0.4.0): Gmail returns each MIME part's body as base64url bytes, transfer encoding already undone.
const MAX_DEPTH = 30;
const CHARSETS = new Set(['utf-8', 'utf8', 'us-ascii', 'ascii', 'iso-8859-1', 'latin1', 'iso-8859-15', 'windows-1252', 'utf-16', 'utf-16le', 'utf-16be']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function bytesOf(data) {
  const s = atob(String(data).replace(/-/g, '+').replace(/_/g, '/'));
  const b = new Uint8Array(s.length);
  for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k);
  return b;
}
function decodePart(p) {
  const ct = (p.headers || []).find((h) => String(h.name).toLowerCase() === 'content-type')?.value || '';
  let cs = (/charset\s*=\s*"?([A-Za-z0-9._-]+)"?/i.exec(ct)?.[1] || 'utf-8').toLowerCase();
  if (!CHARSETS.has(cs)) cs = 'utf-8';
  try { return new TextDecoder(cs).decode(bytesOf(p.body.data)); } catch { return new TextDecoder('utf-8').decode(bytesOf(p.body.data)); }
}
const entity = (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ''; }
  return ENTITIES[e.toLowerCase()] ?? m;
};
// HTML mail to plain text, in one linear pass (G28-1: no backtracking patterns on sender-controlled input).
// Comments, and head, script, style and title with their content, are dropped; block tags become line breaks; every
// other tag is dropped; entities are decoded. An unclosed comment, block or tag drops the rest of the mail, so nothing
// hidden is shown and nothing is scanned twice. A "<" that starts no tag is text, as in HTML. The result is text for
// textContent, never markup.
const MAX_HTML = 2000000;
const SKIP = new Set(['head', 'script', 'style', 'title']);
const BLOCK = new Set(['br', 'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'hr']);
function htmlToText(html) {
  const s = String(html).slice(0, MAX_HTML), low = s.replace(/[A-Z]/g, (c) => c.toLowerCase()); // ASCII only: positions keep their length (G28-3)
  const out = [];
  let i = 0, j = 0; // i: start of the text not yet kept; j: where to look for the next "<"
  for (;;) {
    const lt = s.indexOf('<', j);
    if (lt < 0) { out.push(s.slice(i)); break; }
    const c = low[lt + 1] || '';
    if (!(c >= 'a' && c <= 'z') && c !== '/' && c !== '!' && c !== '?') { j = lt + 1; continue; } // text, quickly
    const tag = /^<(\/?)([a-z][a-z0-9]{0,15})?/.exec(low.slice(lt, lt + 18));
    const comment = low.startsWith('<!--', lt);
    if (!comment && !tag[2] && !tag[1] && low[lt + 1] !== '!' && low[lt + 1] !== '?') { j = lt + 1; continue; } // text
    out.push(s.slice(i, lt));
    let next;
    if (comment) { const end = s.indexOf('-->', lt + 4); next = end < 0 ? -1 : end + 3; } else {
      const gt = s.indexOf('>', lt + 1);
      const name = tag[2] || '';
      if (gt >= 0 && !tag[1] && SKIP.has(name)) {
        const close = low.indexOf(`</${name}`, gt + 1);
        const cg = close < 0 ? -1 : s.indexOf('>', close);
        next = cg < 0 ? -1 : cg + 1;
      } else {
        next = gt < 0 ? -1 : gt + 1;
        if (gt >= 0 && BLOCK.has(name)) out.push('\n');
      }
    }
    if (next < 0) break; // unclosed: drop the rest
    i = j = next;
  }
  return out.join('')
    .replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z]{2,8});/g, entity)
    .replace(/\u00a0/g, ' ')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}
/** messageText(message from get(id, { full: true })) -> { text, source: 'plain' | 'html' | 'none', attachments }. No request is made. */
export function messageText(m) {
  if (!m || typeof m !== 'object') throw new GoogleApiError(0, 'messageText needs a message from get(id, { full: true })');
  const plain = [], html = [], attachments = [];
  (function walk(p, depth) {
    if (!p || depth > MAX_DEPTH) return;
    const type = String(p.mimeType || '').toLowerCase();
    if (Array.isArray(p.parts)) { for (const c of p.parts) walk(c, depth + 1); return; }
    if (p.filename || (p.body?.attachmentId && !type.startsWith('text/'))) {
      if (p.filename) attachments.push({ filename: String(p.filename), mimeType: type, size: Number(p.body?.size) || 0, attachmentId: String(p.body?.attachmentId || '') });
      return;
    }
    if (!p.body?.data) return;
    if (type === 'text/plain') plain.push(decodePart(p)); else if (type === 'text/html') html.push(decodePart(p));
  })(m.payload, 0);
  const text = plain.length ? plain.join('\n').replace(/\r\n?/g, '\n') : html.length ? htmlToText(html.join('\n')) : '';
  return { text, source: plain.length ? 'plain' : html.length ? 'html' : 'none', attachments };
}
const headerMap = (payload) => Object.fromEntries((payload?.headers || []).map((h) => [String(h.name).toLowerCase(), String(h.value)]));

/** createGmail(session) -> { labels, list, get, thread, send, reply, replyAll, modifyLabels, modifyThread, trash, untrash, createLabel, createDraft, updateDraft, listDrafts, getDraft, sendDraft }; session from createSession({ scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, ... }). */
export function createGmail(session) {
  const need = (...names) => { if (!names.some((n) => session.has(n))) throw new GoogleApiError(0, `needs Gmail permission: ${names.join(' or ')} (ask with grant() from a user action)`); };
  const id = (v) => { if (!ID.test(String(v))) throw new GoogleApiError(0, `not a Gmail id: ${v}`); return String(v); };
  const READ = ['metadata', 'readonly', 'modify'], FULL = ['readonly', 'modify'], SEND = ['send', 'modify'];
  const format = (u, full) => {
    if (full) { need(...FULL); u.searchParams.set('format', 'full'); return; }
    need(...READ); u.searchParams.set('format', 'metadata');
    for (const h of HEADERS) u.searchParams.append('metadataHeaders', h);
  };
  const shape = (m, full) => ({ id: m.id, threadId: m.threadId, labelIds: m.labelIds || [], snippet: m.snippet, headers: headerMap(m.payload), ...(full ? { payload: m.payload } : {}) });
  const getJson = async (url, what) => (await check(await session.fetch(url), what)).json();
  async function post(path, body, what, method = 'POST') {
    return (await check(await session.fetch(`${API}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), what)).json();
  }
  const labelIds = (v = []) => { if (!Array.isArray(v) || v.length > 100) throw new GoogleApiError(0, 'at most 100 labels at a time'); return v.map(id); };
  function changes({ add = [], remove = [] } = {}) {
    const body = { addLabelIds: labelIds(add), removeLabelIds: labelIds(remove) };
    if (!body.addLabelIds.length && !body.removeLabelIds.length) throw new GoogleApiError(0, 'add or remove at least one label');
    return body;
  }
  const draftRaw = ({ to, cc, subject, text }) => ({ raw: b64url(message({ to, cc, subject, text })) });
  function replyParts(original) {
    const h = original?.headers || {};
    const to = h['reply-to'] || h.from;
    if (!to || !original?.threadId) throw new GoogleApiError(0, 'reply needs a message from get() (its headers and thread)');
    const subject = /^re:/i.test(h.subject || '') ? h.subject : `Re: ${h.subject || ''}`;
    const extra = [];
    if (h['message-id']) extra.push(['In-Reply-To', h['message-id']], ['References', [h.references, h['message-id']].filter(Boolean).join(' ')]);
    return { h, to, subject, extra, threadId: id(original.threadId) };
  }

  return {
    /** The mailbox's labels. Needs metadata or readonly. */
    async labels() { need(...READ); return (await getJson(`${API}/labels`, 'list labels')).labels || []; },
    /** list({ labelIds, q, max, page }) -> { messages: [{ id, threadId }], next }. q (search) needs readonly. */
    async list({ labelIds = [], q, max = 25, page } = {}) {
      need(...READ);
      if (q !== undefined && !FULL.some((n) => session.has(n))) throw new GoogleApiError(0, 'search needs Gmail permission: readonly (Gmail does not allow q with metadata)');
      if (!Number.isInteger(max) || max < 1 || max > 500) throw new GoogleApiError(0, 'max must be 1 to 500');
      const u = new URL(`${API}/messages`);
      u.searchParams.set('maxResults', String(max));
      for (const l of labelIds) u.searchParams.append('labelIds', id(l));
      if (q !== undefined) u.searchParams.set('q', noBreak(q, 'the search'));
      if (page) u.searchParams.set('pageToken', noBreak(page, 'the page token'));
      const r = await getJson(u.href, 'list messages');
      return { messages: (r.messages || []).map((m) => ({ id: m.id, threadId: m.threadId })), next: r.nextPageToken || null };
    },
    /** get(id) -> headers only (metadata); get(id, { full: true }) -> the whole message, needs readonly. */
    async get(messageId, { full = false } = {}) {
      const u = new URL(`${API}/messages/${id(messageId)}`);
      format(u, full);
      return shape(await getJson(u.href, 'read message'), full);
    },
    /** thread(id) -> { id, messages: [as get()] }, headers only; thread(id, { full: true }) needs readonly. */
    async thread(threadId, { full = false } = {}) {
      const u = new URL(`${API}/threads/${id(threadId)}`);
      format(u, full);
      const t = await getJson(u.href, 'read thread');
      return { id: t.id, messages: (t.messages || []).map((m) => shape(m, full)) };
    },
    /** send({ to, cc, subject, text }) -> { id, threadId }. Needs send. Plain text only. */
    async send({ to, cc, subject, text }) {
      need(...SEND);
      const r = await post('/messages/send', { raw: b64url(message({ to, cc, subject, text })) }, 'send message');
      return { id: r.id, threadId: r.threadId };
    },
    /** reply(original from get(), text, { cc }): to its Reply-To or From, same thread, In-Reply-To and References set. Needs send. */
    async reply(original, text, { cc } = {}) {
      need(...SEND);
      const { to, subject, extra, threadId } = replyParts(original);
      const r = await post('/messages/send', { raw: b64url(message({ to, cc, subject, text, extra })), threadId }, 'send reply');
      return { id: r.id, threadId: r.threadId };
    },
    /** replyAll(original, text): to its Reply-To or From; Cc its To and Cc, without the signed-in address, once each; at most 50 in all. */
    async replyAll(original, text) {
      need(...SEND);
      const { h, to, subject, extra, threadId } = replyParts(original);
      const [main] = addressList(splitList(to, 'Reply-To or From').slice(0, 1), 'To');
      const others = addressList([...splitList(h.to, 'To'), ...splitList(h.cc, 'Cc')].slice(0, 51), 'Cc');
      const me = String(session.email ? session.email() : '').toLowerCase();
      const seen = new Set([addressKey(main), me]);
      const cc = others.filter((a) => { const k = addressKey(a); if (seen.has(k)) return false; seen.add(k); return true; });
      const r = await post('/messages/send', { raw: b64url(message({ to: main, cc, subject, text, extra })), threadId }, 'send reply to all');
      return { id: r.id, threadId: r.threadId };
    },
    /** modifyLabels(messageId, { add, remove }): label ids, e.g. remove UNREAD (read), add STARRED, remove INBOX (archive). Needs modify. */
    async modifyLabels(messageId, change) { need('modify'); const body = changes(change); return post(`/messages/${id(messageId)}/modify`, body, 'change labels'); },
    /** modifyThread(threadId, { add, remove }): the same for every message in a thread. Needs modify. */
    async modifyThread(threadId, change) { need('modify'); const body = changes(change); return post(`/threads/${id(threadId)}/modify`, body, 'change thread labels'); },
    /** trash(id) and untrash(id): to and from the bin (Gmail empties it after 30 days). No permanent delete. Needs modify. */
    async trash(messageId) { need('modify'); return post(`/messages/${id(messageId)}/trash`, {}, 'move to bin'); },
    async untrash(messageId) { need('modify'); return post(`/messages/${id(messageId)}/untrash`, {}, 'restore from bin'); },
    /** createLabel(name) -> { id, name }. Plain name, 1 to 225 characters, no line breaks. Needs modify. */
    async createLabel(name) {
      need('modify');
      const n = String(name ?? '');
      if (!n.trim() || n.length > 225 || /[\x00-\x1f\x7f]/.test(n)) throw new GoogleApiError(0, 'a label name is 1 to 225 characters on one line');
      const r = await post('/labels', { name: n, labelListVisibility: 'labelShow', messageListVisibility: 'show' }, 'create label');
      return { id: r.id, name: r.name };
    },
    /** createDraft({ to, cc, subject, text }) -> { id, messageId, threadId }. Plain text, the same rules as send. Needs modify. */
    async createDraft(d) { need('modify'); const r = await post('/drafts', { message: draftRaw(d) }, 'create draft'); return { id: r.id, messageId: r.message?.id, threadId: r.message?.threadId }; },
    /** updateDraft(draftId, { to, cc, subject, text }): replaces the draft. Needs modify. */
    async updateDraft(draftId, d) { need('modify'); const i = id(draftId); const r = await post(`/drafts/${i}`, { id: i, message: draftRaw(d) }, 'update draft', 'PUT'); return { id: r.id, messageId: r.message?.id, threadId: r.message?.threadId }; },
    /** listDrafts({ max, page }) -> { drafts: [{ id, messageId, threadId }], next }. Needs modify. */
    async listDrafts({ max = 25, page } = {}) {
      need('modify');
      if (!Number.isInteger(max) || max < 1 || max > 500) throw new GoogleApiError(0, 'max must be 1 to 500');
      const u = new URL(`${API}/drafts`);
      u.searchParams.set('maxResults', String(max));
      if (page) u.searchParams.set('pageToken', noBreak(page, 'the page token'));
      const r = await getJson(u.href, 'list drafts');
      return { drafts: (r.drafts || []).map((d) => ({ id: d.id, messageId: d.message?.id, threadId: d.message?.threadId })), next: r.nextPageToken || null };
    },
    /** getDraft(draftId) -> { id, message } with message as get(id, { full: true }); its text via messageText(). Needs modify. */
    async getDraft(draftId) {
      need('modify');
      const u = new URL(`${API}/drafts/${id(draftId)}`);
      u.searchParams.set('format', 'full');
      const d = await getJson(u.href, 'read draft');
      return { id: d.id, message: shape(d.message || {}, true) };
    },
    /** sendDraft(draftId) -> { id, threadId }. Needs modify. */
    async sendDraft(draftId) { need('modify'); const r = await post('/drafts/send', { id: id(draftId) }, 'send draft'); return { id: r.id, threadId: r.threadId }; },
  };
}
