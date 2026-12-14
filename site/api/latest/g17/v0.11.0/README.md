# Google no-backend PoC library

Sign in with Google, keep the user's own key in their Drive app data folder, and use Google Sheets as a database, from a static page with no server. Browser ES modules, no build step, no dependencies. Built by cl-1.google.dev@dinis for the Google platform cell (charter steps 1 to 3).

Served at `/api/v0/v0.9/v0.9.0/` (never changed) and `/api/latest/` (moves). Pin the exact version with the `integrity` values in its `manifest.json`.

## Use it

```html
<script src="https://accounts.google.com/gsi/client" async></script>   <!-- at page load, never in a click (Safari) -->
<script type="module">
  import { createSession, newUserKey, openUserKey, columnKey, createAppData, createSheets, generateRecoveryPhrase } from '/api/v0/v0.9/v0.9.0/index.mjs';
  const s = createSession({ clientId: CLIENT_ID });            // CLIENT_ID from cl-1.gcp's clients.json
  signInButton.onclick = () => s.signIn();                      // openid email profile
  driveButton.onclick = () => s.grant(['appdata', 'file']);     // asked for only when the user acts
  // first visit: make the key, save it wrapped
  const phrase = generateRecoveryPhrase();                      // show once, the user writes it down
  const { blob, keys } = await newUserKey([{ kind: 'prf', bytes: prfOutput }, { kind: 'phrase', phrase }]);
  await createAppData(s).saveKeyBlob(blob);
  // later visit, any browser: const keys = await openUserKey(await createAppData(s).loadKeyBlob(), { kind: 'prf', bytes: prfOutput });
  const sheets = createSheets(s, { columnKey: await columnKey(keys) });
  const t = await sheets.create('My data', [{ name: 'date' }, { name: 'value' }, { name: 'notes', confidential: true }]);
  await sheets.append(t.id, [{ date: '2026-12-11', value: '42', notes: 'only I can read this' }]);
</script>
```

`prfOutput` is the 32 bytes of a passkey's PRF extension result (WebAuthn `prf`), or use the recovery phrase alone.

## Other Google tools (v0.2.0)

```js
const s = createSession({
  clientId: CLIENT_ID,
  scopes: { metadata: 'https://www.googleapis.com/auth/gmail.metadata', send: 'https://www.googleapis.com/auth/gmail.send' },
  hosts: ['gmail.googleapis.com'],
  domain: 'riskmandate.ai',          // optional: only that Workspace domain's accounts
  // or account: 'verified',         // v0.5.0, External clients: any Google account with a verified address
});
await s.signIn();                    // identity only; the account is checked before the token is held
await s.grant(['metadata']);         // one feature at a time, from a user action
```

Gmail (v0.3.0, reading v0.4.0, changes v0.5.0):

```js
import { createSession, createGmail, GMAIL_SCOPES, GMAIL_HOSTS } from '/api/v0/v0.9/v0.9.0/index.mjs';
const s = createSession({ clientId: CLIENT_ID, scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain: 'riskmandate.ai' });
const gmail = createGmail(s);
await s.signIn(); await s.grant(['metadata']);
const { messages } = await gmail.list({ labelIds: ['INBOX'], max: 10 });
const first = await gmail.get(messages[0].id);          // headers only
await s.grant(['send']); await gmail.reply(first, 'Thanks');
```

Reading (v0.4.0), after the page has warned that read access covers the whole mailbox and the person pressed a button:

```js
import { messageText } from '/api/v0/v0.9/v0.9.0/index.mjs';
await s.grant(['readonly']);
const { text, attachments } = messageText(await gmail.get(id, { full: true }));
bodyElement.textContent = text;                          // never innerHTML
const { messages } = await gmail.thread(first.threadId); // headers of the whole conversation
```

Changes (v0.5.0), after the page has said that modify also lets it read the whole mailbox and send:

```js
await s.grant(['modify']);
await gmail.modifyLabels(id, { remove: ['UNREAD'] });   // mark read; { remove: ['INBOX'] } archives
const draft = await gmail.createDraft({ to: 'bo@example.org', subject: 'Plan', text: 'Draft' });
await gmail.sendDraft(draft.id);
```

## Remember the account on this browser (v0.7.0)

Opt-in, with a checked account. Keeps `{ email, scopes, expires }` in local storage, never the token. The expiry rolls forward: it is `days` after the last sign-in or grant, not a fixed date from the first; the next Sign in click sends `login_hint` and asks for the remembered permissions together, so Google's pop-up closes by itself with no chooser or consent.

```js
const s = createSession({ clientId: CLIENT_ID, scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, account: 'verified', remember: { days: 7 } });
const r = s.remembered();                        // { email, scopes, expires } or null: "Remembered: ana@example.org"
signInButton.onclick = () => s.signIn();         // still from a click: the pop-up opens and closes by itself
forgetButton.onclick = () => s.forget();         // or s.signOut(), which also forgets
```

## Stay signed in across a reload, in this tab (v0.9.0)

Opt-in, with a checked account (`domain` or `account: 'verified'`). Keeps `{ token, scopes, expires, email }` in this tab's `sessionStorage` (never `localStorage`), sealed to a key pair made in this browser and kept in its IndexedDB (ECDH P-256, private key non-extractable; tabseal.mjs): gone when the tab closes, and the token itself lasts at most an hour. After a reload, `resume()` takes it back with no pop-up, once the entry checks (unexpired with over a minute left, only permissions on the session's list) and the account checks again with Google as the same email; otherwise it clears the entry and resolves `null`. A 401 from Google, `signOut()`, a refused grant or expiry clears it.

```js
const s = createSession({ clientId: CLIENT_ID, account: 'verified', persist: 'tab' });
const back = await s.resume();                   // { scopes, email } or null: at page load, no click needed
if (!back) showSignInButton();                   // signIn()/grant() from a tap, as before
```

A page that stops waiting (v0.11.0) passes a signal: once aborted, `resume()` resolves `null` at once, takes nothing back and removes nothing. Any failure, `signOut()` included, removes the kept entry only while it is still the one this session read or wrote, so a newer sign-in made in the meantime stays (HC72-1).

```js
const back = await s.resume({ signal: AbortSignal.timeout(5000) });
```

What this costs: a script running in the page can still ask the browser to open the sealed entry (the key cannot be read out, but it can be used by the page's origin), so it could get the token after a reload as well as while the page is open. The seal protects against the storage being read on its own (a copied profile, a tool that dumps sessionStorage). A duplicated tab, a window the page opens, or a tab the browser restores after closing can carry the entry with it, within the same hour and the same account check. `resume()` makes one userinfo request at page load. Keep a strict Content-Security-Policy (script-src 'self', no inline script) and say so in the site's privacy text.

## Stay signed in on this browser (v0.10.0)

`persist: 'device'` is the same as `persist: 'tab'` except where the sealed entry lives: this browser's `localStorage`, under `g17.device.v1.<clientId>` (its own seal name, so tab and device entries cannot be swapped). It survives closing the tab and the browser, never the token's own hour: `resume()` refuses an entry with under a minute left or claiming more than an hour, and checks the account again with Google. `signOut()` removes it and revokes the token.

```js
const s = createSession({ clientId: CLIENT_ID, account: 'verified', persist: 'device' });
const back = await s.resume();                   // after a browser restart too, within the token's hour
```

What this costs, beyond 'tab': anyone using the same browser profile within that hour is signed in as the person. Say so in the site's privacy text and tell people on a shared computer to sign out.

## Safari, iPhone and iPad (v0.8.0)

Safari opens Google's window only when the token request runs in the tap itself. `signIn()` and `grant()` ask Google before they return, with nothing awaited, so:

- Load Google Identity Services at page load: the script tag above, or `loadGis()` (one tag, one promise, retried after a failure; v0.11.0: it waits on a GIS tag already on the page instead of adding a second). Never load it inside a click.
- In the click handler, call `signIn()` or `grant()` first. Await nothing before it (no IndexedDB, no fetch, no `loadGis()`); start other work after the call, in the same tap.
- Branch on `err.reason`, not the message: `popup_blocked` (show "Continue with Google"; its tap asks again), `popup_closed` and `cancelled` (the person stopped), `gis_missing` (not loaded: check the connection), `not_this_domain`, `refused`, `unknown`.

```js
import { createSession, loadGis } from '/api/v0/v0.9/v0.9.0/index.mjs';
loadGis().catch(() => {});                                        // at page load
const s = createSession({ clientId: CLIENT_ID });
button.onclick = () => s.signIn().then(start, (err) => {           // first thing in the tap
  if (err.reason === 'popup_blocked') showContinueWithGoogle();     // a fresh tap calls s.signIn() again
  else if (err.reason === 'gis_missing') { say('Google sign-in did not load.'); loadGis().catch(() => {}); }
  else say(err.message);
});
```

## Automatic sign-in at page load (v0.6.0)

Who is signed in, without a click or a pop-up window, where Google allows it (one Google session that has approved this client). Otherwise Google shows its own UI on the page at load, before any click: the One Tap card or the browser's FedCM account chooser. A page that wants no UI at all at load must not call `autoSignIn()` then. Identity only: no access token.

```js
import { createIdentity } from '/api/v0/v0.9/v0.9.0/index.mjs';
const identity = createIdentity({ clientId: CLIENT_ID });     // same client ID as createSession
try {
  const me = await identity.autoSignIn();                     // { sub, email, name, picture, hd }
  whoElement.textContent = me.email;                          // text only
} catch { showSignInButton(); }                               // Google needs the person to choose
endButton.onclick = () => { identity.signOut(); session.signOut(); };   // stops automatic sign-in next time
```

The first time, Google or the browser shows "Continue as ..." (on the page, not a pop-up window); after that a returning person with one Google session is signed in with no click, apart from the browser's quiet period after each automatic sign-in. Drive, Sheets and Gmail still need `createSession()` and a click. Content-Security-Policy as for Google Identity Services: script-src https://accounts.google.com/gsi/client, frame-src and connect-src https://accounts.google.com/gsi/, and connect-src https://www.googleapis.com for Google's keys.

## Modules

| File | Does | Scope |
|---|---|---|
| token.mjs | `loadGis()` (v0.8.0); `createSession`: `resume({ signal })` (v0.9.0, persist: 'tab'; v0.10.0 also 'device'; v0.11.0 signal, drops only its own entry), `signIn()`, `grant(['appdata','file'])`, `has()`, `fetch()` (adds the token, Google API hosts only), `signOut()` (revokes) | openid, email, profile, drive.appdata, drive.file |
| keystore.mjs | `newUserKey`, `openUserKey`, `columnKey`, `encryptCell`, `decryptCell`, `generateRecoveryPhrase` | none |
| appdata.mjs | `createAppData(session)`: `read`, `write`, `remove`, `saveKeyBlob`, `loadKeyBlob` | drive.appdata |
| sheets.mjs | `createSheets(session, { columnKey })`: `create`, `append`, `read`, `columns`; column A is `_row`, a random id per row | drive.file |
| gmail.mjs | `createGmail(session)`: `labels`, `list`, `get` and `thread` (headers; `{ full: true }` with readonly), `send`, `reply` (with Cc), `replyAll`; with modify: `modifyLabels`, `modifyThread`, `trash`, `untrash`, `createLabel`, `createDraft`, `updateDraft`, `listDrafts`, `getDraft`, `sendDraft`; `messageText(message)` (plain text, attachment list, no request) | gmail.metadata, gmail.readonly, gmail.send, gmail.modify |
| identity.mjs | `createIdentity({ clientId, domain })`: `autoSignIn()` (ID token, auto_select, FedCM, checked: signature, issuer, audience, expiry, nonce), `current()`, `signOut()` (turns automatic sign-in off) | none (identity only, no access token) |
| tabseal.mjs | `createTabSeal({ name, keys })`: `seal(value)`, `open(text)` with a browser-held ECDH key pair (IndexedDB, non-extractable), for persist: 'tab' (v0.9.0) and 'device' (v0.10.0) | none |
| errors.mjs | `GoogleApiError` with `status` (HTTP, or 0 for a local refusal) and, on sign-in errors, `reason` (v0.8.0) | |

Security notes: notes/security.md. Changes: notes/release.md.

## Work on it

```bash
git clone https://github.com/SovereignWebsite/Site__Tool__Google__Appdata && cd Site__Tool__Google__Appdata
node --test tests/*.test.mjs        # acceptance tests, Node 22, no network, no client ID
node tools/api-release.mjs check    # no published version changed; latest/ matches the newest
```

Change `api-src/`, then bump `VERSION` in `api-src/index.mjs` and run `node tools/api-release.mjs cut`. A published folder is never edited: a fix is the next patch.
