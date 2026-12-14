# v0.11.0 (14 Dec 2026)

Minor release: the fix HC72-1 for persist 'tab' and 'device', an optional `resume({ signal })`, and the loadGis note from a review of v0.8.0. v0.1.0 to v0.10.0 stay published unchanged; a page that calls `resume()` without a signal sees the same results as in v0.10.0.

- token.mjs (HC72-1): a page that gave up on `resume()` (a time limit) and let the person sign in again could lose that new sign-in: the old resume's late failure, or a `signOut()` of the abandoned session, removed the kept entry, which by then was the newer one written under the same name. Now the session keeps the exact text it last read (in `resume()`) or wrote (on a sign-in or grant), and every drop on a failure path (a failed resume, a 401, a refused grant, or `signOut()` of a session that holds no token, such as an abandoned resume) removes the stored entry only while it is still that text. A newer entry, from this session, another session or another tab, is left alone. `signOut()` by a session that holds a token (a person signing out where they are signed in) still removes whatever this browser keeps under the name, even an entry another tab wrote later, so End session on a shared computer leaves nothing kept. So does `signOut()` by a session that never resumed or signed in (End session run before `resume()` at page load). A failed resume with no newer entry removes it as before.
- The sealing key pair (tabseal.mjs, IndexedDB) is not removed by any drop, as in v0.9.0 and v0.10.0: there is one per name, a newer entry is sealed with the same pair, and removing it would make that entry unreadable. It holds nothing about the person; clearing the site's data removes it.
- token.mjs: `resume({ signal })` takes an optional AbortSignal. Once it is aborted, the resume resolves null at once, takes nothing back and removes nothing. A `signOut()` while a resume is under way ends it the same way, so the resume no longer signs the ended session back in.
- token.mjs: `loadGis()` resolved early only when google.accounts.oauth2 was there, so a page that already had a GIS script tag (or only google.accounts.id) got a second tag. It now waits on an existing `script[src="https://accounts.google.com/gsi/client"]` (its load and error events, through listeners, so the page's own handlers stay) and resolves once oauth2 is there; a tag it did not add is never removed. The time limit still applies.
- Tests: tests/persist-drop.test.mjs (abandoned resume, normal failure, signOut and end of session, abort, signOut by a signed-in session removing even a newer entry, and signOut by a fresh session that never resumed removing it too; each for 'tab' and 'device'), and a loadGis test in tests/safari.test.mjs.

# v0.10.0 (14 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 5, on cl-1.health.conductor's request for the health check (API v0.3) after Dinis's words in cl-1.health.template's session (14 Dec 2026 ~01:43Z, read at source): "Keep it in local storage, I think." This extends his v0.9.0 decision (13 Dec 2026 23:25:46Z, the sign-in sealed to a key made in the browser) from the tab to the browser. v0.1.0 to v0.9.0 stay published unchanged; without the new value nothing changes, and persist: 'tab' behaves exactly as in v0.9.0.

- token.mjs: `createSession({ persist: 'device' })`, off by default, and only with `domain` or `account: 'verified'`. The same sealed entry as persist: 'tab' (tabseal.mjs: ECDH P-256 key pair made in this browser, private key non-extractable, in IndexedDB; ephemeral ECDH, HKDF-SHA256, AES-GCM-256), kept in this browser's localStorage under its own name, `g17.device.v1.<clientId>`, which is also the seal's associated data and key pair name, so a tab entry cannot be read as a device entry or the other way round.
- It outlives the tab and a browser restart, never the token: `resume()` refuses and removes an entry with under a minute left or claiming more than an hour, checks every permission against the session's list, and checks the account again (userinfo) as the same email. `signOut()`, a 401, a refused grant or a failed account check remove it.
- New env option for tests and pages that supply their own store: `env.deviceStorage` (default `globalThis.localStorage`).

# v0.9.0 (13 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 4, for the health check's plan item B1 (cl-1.health.template), after Dinis's ask in its session (13 Dec 2026 22:10:11Z): "when I refresh the page or I come back to the page after a little bit, I don't have to log in again". Dinis's decision (cl-1.maestro's session, 13 Dec 2026 23:25:46Z, read at source): "Yes to keep the sign in in tab storage, encryted to a PKI created and also stored on that browser". This lifts, for this opt-in only, his earlier "keep tokens memory only" (12 Dec) and the v0.7.0 "Account only" choice (decision request Site__Agent__Dev site/decisions/requests/2026-12-13__g17-token-in-tab-storage.json). v0.1.0 to v0.8.0 stay published unchanged; without the new option nothing changes.

- token.mjs: `createSession({ persist: 'tab' })`, off by default, and only with `domain` or `account: 'verified'`. Each held token is kept with its scopes, expiry and checked email in this tab's sessionStorage (never localStorage), sealed by the new tabseal.mjs: a key pair made in this browser with WebCrypto (ECDH P-256, private key non-extractable), kept in IndexedDB, one per client ID; each seal is ephemeral ECDH, HKDF-SHA256 and AES-GCM-256 with the client's name as associated data. Nothing about the token or the account is in clear in the tab.
- `session.resume()` takes it back after a reload with no pop-up, only if the entry is exactly that shape, has over a minute left and at most an hour, names only permissions on the session's list, and the account checks again (userinfo) as the same email. Anything else clears the entry and resolves null. A sign-in that finishes meanwhile wins.
- `session.fetch()`: a 401 from Google drops the token from memory and the tab. `signOut()`, a refused or wider/narrower grant, and a failed account check clear the tab too.

# v0.8.0 (13 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 4, after the health check's Safari sign-in fix (Site__Template__Health-Check 28861a2), which Dinis confirmed "has worked" (as relayed by cl-1.google.conductor gen 5, 13 Dec 2026 19:05Z), and cl-1.security.semgrep's notes on v0.6.0 and v0.7.0 (Site__Platform__Semgrep da5d762). v0.1.0 to v0.7.0 stay published unchanged; existing callers keep the same behaviour.

- token.mjs: `signIn()` and `grant()` already asked Google synchronously; a test now holds them to it (AD8-3). Sign-in errors carry `reason`: `popup_blocked` (GIS popup_failed_to_open, as Safari gives when the request is not in the tap), `popup_closed`, `cancelled` (access_denied), `not_this_domain`, `refused`, `gis_missing`, `unknown` (AD8-1). Messages are unchanged.
- token.mjs: `loadGis({ document, timeoutMs })` and `GIS_URL`: one script tag for Google Identity Services, to call at page load; a failed load removes its tag and can be tried again (AD8-2).
- identity.mjs: a credential carrying another attempt's nonce (one that arrived after its attempt timed out) is ignored instead of ending the current attempt, which now waits for its own (AD6-1); it is still never believed. A signature of impossible base64url length is refused as "ID token refused: malformed" before any key is fetched (AD6-2).
- README: a Safari section (AD8-4), and the remember expiry rolls forward from the last sign-in or grant (cl-1.google.tools' note on v0.7.0).

# v0.7.0 (13 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 3, for Sovereign Mail after Dinis's ask (13 Dec 2026 ~01:16Z, in cl-1.google.gmail's session): "can you make it so that we don't get the pop up all the time (ok to cache for the user's browser for 7 days)". v0.1.0 to v0.6.0 stay published unchanged; without the new option nothing changes.

- token.mjs: `createSession({ remember: { days } })`, 1 to 7 days, off by default, and only with `domain` or `account: 'verified'`. It keeps on this browser (local storage, one entry per client ID) the checked account's email and the permissions it granted: `{ email, scopes, expires }`. Never the token: the token stays in memory and a reload still signs the page out.
- The next `signIn()` sends that email as `login_hint` and asks for the remembered permissions together, so Google's pop-up can close by itself, with no account chooser and no consent screen. The pop-up still opens, from a click: the token model has no way round that.
- Every check still runs: a wider or narrower grant is refused and revoked; the account is checked; a different account than the remembered one is refused, its token revoked, and the memory cleared (signing in again asks for identity only, so one person's permissions are never asked for on another's behalf). Any refusal, `signOut()` or `forget()` clears the memory; it expires `days` after the last sign-in or grant. A stored entry that is not exactly that shape, names a permission outside the session's list, or expires later than allowed is removed unread.
- `session.remembered()` returns what is kept (or null), so a page can say "Remembered: ana@example.org", and `session.forget()` removes it without ending the page's session.
- Not in this release, by Dinis's choice (13 Dec ~01:19Z, "Account only"): keeping the access token across reloads. Tokens stay in memory only.

# v0.6.0 (13 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 3, for the health check's "remember me" on refresh (Dinis, 13 Dec 2026 ~01:00Z, in cl-1.google.conductor's session: "Both: button now, silent later"; this is the "silent later"). v0.1.0 to v0.5.0 stay published unchanged; nothing in token.mjs, keystore.mjs, appdata.mjs, sheets.mjs or gmail.mjs changed.

- identity.mjs: `createIdentity({ clientId, domain, timeoutMs })` with `autoSignIn()`, `current()` and `signOut()`. It uses Google's ID-token API (google.accounts.id) with `auto_select` (FedCM in Chrome), which never opens a pop-up window. The token client in token.mjs always needs a pop-up, which browsers block without a click. When Google cannot sign in silently it shows its own UI on the page at load (the One Tap card or the FedCM account chooser); a page that wants no UI at all at load must not call `autoSignIn()` then.
- It gives identity only: `{ sub, email, emailVerified, name, picture, hd }`. There is no access token and no scope. Drive, Sheets and Gmail still need `createSession()` and a click.
- The ID token is checked before anything is believed: RS256 signature against Google's published keys (GOOGLE_CERTS_URL, fetched without credentials or referrer; an unknown key id fetches them once more, for Google's key rotation), issuer (both spellings in ID_ISSUERS), audience and azp equal to the client ID, not expired, not issued in the future (60 s clock allowance), a fresh 256-bit nonce per attempt, a numeric subject, a verified email address, and with `domain` the hd claim and the email's domain. Only those checked claims are kept, in memory; the raw token is dropped.
- When Google cannot sign the person in without asking (no Google session, several accounts, automatic sign-in turned off, the browser's quiet period), `autoSignIn()` rejects within `timeoutMs` (default 10 s) and the page shows its Sign in button. `signOut()` forgets the person and calls `disableAutoSelect()`, so the next visit does not sign them straight back in.

# v0.5.0 (13 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 2, for the Gmail pages after Dinis's scope decision (2026-12-12 23:32Z, recorded by cl-1.gcp in Site__Agent__GCP c26baba: Gmail scopes as the Email cell, metadata, readonly, send and modify; no gmail.compose). v0.1.0 to v0.4.0 stay published unchanged; v0.4.0 callers keep the same behaviour.

- GMAIL_SCOPES.modify (gmail.modify, restricted). Google lets a modify token also read the whole mailbox and send, so a held modify now satisfies the metadata, readonly and send checks; ask for it only from a user action, after saying so.
- Under modify, each permission-checked before any request: `modifyLabels(id, { add, remove })` and `modifyThread(id, { add, remove })` (label ids: read and unread via UNREAD, star via STARRED, archive by removing INBOX; at most 100 at a time, at least one); `trash(id)` and `untrash(id)` (no permanent delete); `createLabel(name)` (plain name, 1 to 225 characters, one line); drafts: `createDraft({ to, cc, subject, text })`, `updateDraft(id, {...})`, `listDrafts({ max, page })`, `getDraft(id)` (its text via messageText), `sendDraft(id)`; plain text with the same address and header rules as send.
- `reply(original, text, { cc })` takes Cc. `replyAll(original, text)` writes to the Reply-To or From and copies the original To and Cc, without the signed-in address, each once. The sender-controlled To and Cc are split in one linear pass, refused above 16,000 characters, and each address goes through the same single parse (at most 50).
- token.mjs: `createSession({ account: 'verified' })` for External clients (any Google account): the account is checked with each new token before it is held, as with a domain but without one: a verified email address is required, `email()` is set, and `signIn()` returns it; no hd hint is sent.
- token.mjs: with a domain or `account: 'verified'`, a later sign-in or grant from another account than the one held is refused and its token revoked, and the held session stays ("This page is signed in as ... Sign out first to use another account."). Before, with a domain, another account of the same domain replaced the session. Sign out first to switch.
- G28-3 (cl-1.security.semgrep aacda99, information): htmlToText lowercases ASCII only, so positions keep their length (U+0130 shifted them before; text output only).

# v0.4.0 (12 Dec 2026)

Minor release, by cl-1.google.dev@dinis gen 2 (G26 follow-up: reading mail for the Gmail pages). v0.1.x to v0.3.0 stay published unchanged; v0.3.0 callers keep the same behaviour.

- gmail.mjs: `thread(id)` returns a thread's messages, headers only, in the same shape as `get()`; `thread(id, { full: true })` needs gmail.readonly. The permission is checked before any request.
- gmail.mjs: `messageText(message)` turns a message from `get(id, { full: true })` into `{ text, source, attachments }`, with no request. It prefers text/plain; HTML-only mail becomes plain text (head, script and style dropped with their content, every tag removed, entities decoded), so a page shows it with textContent and never renders mail HTML or loads its images. The charset comes from each part's Content-Type (UTF-8 if unknown). Attachments are listed (name, type, size, id), never fetched. A body Gmail did not inline is left out; nesting past 30 levels is ignored.
- gmail.mjs (G27, cl-1.security.semgrep GM-1, Site__Platform__Semgrep 349deb2): an address parses one way only. It is a bare address, or a display name and the address in matched angle brackets. An unquoted name may not hold `<>@",;\`, and a quoted one may not hold `"` or `\`. The name is written back quoted when it holds specials, and RFC 2047 encoded when it is not ASCII. `Name <a@b`, `a@b>` and `a, b <c@d>` are now refused; write `"Cruz, Ana" <ana@example.org>`. A message needs at least one To address (an empty To was sent before).
- Before release, cl-1.security.semgrep's scan (Site__Platform__Semgrep e527aa8) found two slow paths on sender-controlled input, both fixed in this version. G28-1 (medium): the HTML to text step used backtracking patterns that were quadratic on unclosed `<script`, `<style`, `<head`, `<title` or `<!--`. It is now one linear pass, which drops the rest of the mail at an unclosed comment, block or tag, and reads at most 2,000,000 characters. G28-2 (low): an address longer than 320 characters is refused before any pattern runs, since `reply()` reads the sender's From or Reply-To. Tests feed both their inputs under a time bound.
- `get()` and `thread()` share one format rule: metadata with the same eight headers, or full with readonly.
- Security notes: the conditions for search (`list({ q })`) from cl-1.google.conductor after Semgrep HCPR-1, queued since v0.3.0.

# v0.3.0 (12 Dec 2026)

Minor release, by cl-1.google.dev@dinis (G26). v0.1.x and v0.2.0 stay published unchanged.

- gmail.mjs: `createGmail(session)` with `labels()`, `list({ labelIds, q, max, page })`, `get(id, { full })`, `send({ to, cc, subject, text })` and `reply(original, text)`, on a session made with `createSession({ scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain })`.
- Metadata first: labels, lists and headers need gmail.metadata (or readonly). Search and whole-message reads need gmail.readonly, a restricted scope asked for only by an explicit grant. Sending needs gmail.send. Each call checks its permission before any request.
- Plain-text messages only. A line break in any header value is refused, so caller text cannot add a header (no Bcc injection); addresses are checked, at most 50 per field; a non-ASCII subject is RFC 2047 encoded. A reply keeps the thread and sets In-Reply-To and References.
- Tested against a fake Gmail only: no Gmail client exists for this site yet (the Gmail tool's own client is G8, on RiskMandate's Internal project).

# v0.2.0 (12 Dec 2026)

Minor release, by cl-1.google.dev@dinis (G24). v0.1.x stays published unchanged; existing callers keep the same behaviour by default.

- token.mjs: `createSession({ clientId, scopes, hosts, domain })` so other Google tools (Gmail, Calendar) use the shared sign-in instead of site copies. `scopes` names the scope URLs `grant()` may ask for (besides openid, email, profile); `hosts` the hosts the token may be sent to; `domain` lets in only accounts of one Google Workspace domain.
- With a domain: the `hd` hint is sent, and the account is checked (userinfo with the new token: email ending in "@domain", `email_verified === true`, `hd` equal when present) before the token is held. A token from any other account is revoked; a session already held stays as it was.
- A token wider or narrower than asked is now revoked at Google, not only dropped. Revoking removes the app's grant for that account, so a session held for the same account ends too, and the module says so (signed out).
- `access_denied` reads "Sign-in was cancelled, or Google refused it."; only `org_internal` and `admin_policy_enforced` give the domain message.
- The token goes only over https to a configured host, with no port and no user info in the address.
- keystore.mjs: `unwrapOne` checks the wrapper kind itself, so the PBKDF2 bounds do not rest on the caller (cl-1.security.semgrep's suggestion on v0.1.1).
- Exports USERINFO_URL.

# v0.1.1 (12 Dec 2026)

Patch, by cl-1.google.dev@dinis. v0.1.0 stays published unchanged; move to this version.

- keystore.mjs: the PBKDF2 iteration count read from a stored key blob must be a whole number from 600,000 to 2,000,000, and the key derivation named in an entry must be the one this version writes (PBKDF2-SHA256 for a phrase, HKDF-SHA256 for a passkey PRF). A doctored blob can no longer make unlocking cheap to guess or hang the page. Finding AD-1 of cl-1.security.semgrep's attestation of 2edb488 (Site__Platform__Semgrep a833b93).
- Exports PBKDF2_MIN and PBKDF2_MAX.

# v0.1.0 (11 Dec 2026)

First release of the Google cell's proof-of-concept browser library (cell charter steps 1 to 3): token.mjs, keystore.mjs, appdata.mjs, sheets.mjs. Tested against an in-memory fake of Google, not yet against Google itself.
