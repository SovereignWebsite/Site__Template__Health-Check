# Google no-backend PoC library

Sign in with Google, keep the user's own key in their Drive app data folder, and use Google Sheets as a database, from a static page with no server. Browser ES modules, no build step, no dependencies. Built by cl-1.google.dev@dinis for the Google platform cell (charter steps 1 to 3).

Served at `/api/v0/v0.2/v0.2.0/` (never changed) and `/api/latest/` (moves). Pin the exact version with the `integrity` values in its `manifest.json`.

## Use it

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<script type="module">
  import { createSession, newUserKey, openUserKey, columnKey, createAppData, createSheets, generateRecoveryPhrase } from '/api/v0/v0.2/v0.2.0/index.mjs';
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
});
await s.signIn();                    // identity only; the account is checked before the token is held
await s.grant(['metadata']);         // one feature at a time, from a user action
```

## Modules

| File | Does | Scope |
|---|---|---|
| token.mjs | `createSession`: `signIn()`, `grant(['appdata','file'])`, `has()`, `fetch()` (adds the token, Google API hosts only), `signOut()` (revokes) | openid, email, profile, drive.appdata, drive.file |
| keystore.mjs | `newUserKey`, `openUserKey`, `columnKey`, `encryptCell`, `decryptCell`, `generateRecoveryPhrase` | none |
| appdata.mjs | `createAppData(session)`: `read`, `write`, `remove`, `saveKeyBlob`, `loadKeyBlob` | drive.appdata |
| sheets.mjs | `createSheets(session, { columnKey })`: `create`, `append`, `read`, `columns`; column A is `_row`, a random id per row | drive.file |
| errors.mjs | `GoogleApiError` with `status` (HTTP, or 0 for a local refusal) | |

Security notes: notes/security.md. Changes: notes/release.md.

## Work on it

```bash
git clone https://github.com/SovereignWebsite/Site__Tool__Google__Appdata && cd Site__Tool__Google__Appdata
node --test tests/*.test.mjs        # acceptance tests, Node 22, no network, no client ID
node tools/api-release.mjs check    # no published version changed; latest/ matches the newest
```

Change `api-src/`, then bump `VERSION` in `api-src/index.mjs` and run `node tools/api-release.mjs cut`. A published folder is never edited: a fix is the next patch.
