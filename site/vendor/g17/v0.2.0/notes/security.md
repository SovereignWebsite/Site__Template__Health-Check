# v0.2.0: security notes

## What it protects
- **The access token** stays in the module's memory: never in localStorage, sessionStorage, IndexedDB, a cookie, a URL or a log (a test greps for them). It is sent only over https to the configured hosts (by default www.googleapis.com and sheets.googleapis.com), with no port or user info in the address, with no referrer and no credentials. A page reload signs the user out.
- **Scopes**: only those on the session's allow-list can be asked for (by default openid, email, profile, drive.appdata and drive.file); sign-in asks for identity only; anything else only through grant(), from a user action. `include_granted_scopes` is off. A token that grants more or less than was asked is refused and revoked at Google; a session held for the same account ends with it.
- **Domain** (optional): only accounts of the configured Google Workspace domain are let in; the account is checked with the new token before it is held, and any other account's token is revoked.
- **The user's private key** is made in WebCrypto and leaves memory only wrapped with AES-GCM (associated data names the wrapping kind). The key in use is non-extractable. The app data file holds the public key in clear and the wrapped private key, nothing else.
- **Confidential columns** are encrypted in the browser with AES-GCM under a key derived from the user's key pair (ECDH with its own public key, then HKDF); spreadsheet id, column name and a random row id are bound in as additional data, so a cell copied to another sheet, column or row fails to decrypt.
- **Sheets input is RAW**: text that looks like a formula is stored as text, never evaluated.
- **Stored key blobs are checked before use**: a PBKDF2 cost outside 600,000 to 2,000,000, or a key derivation this version does not write, is refused (AD-1).
- **Drive queries** take only file names matching `[A-Za-z0-9._-]{1,100}`, so a name cannot change the query.

## What it does not protect
- Anything running in the same page (a hostile script, a browser extension) can use the token and the open key while the page is open. The page's Content-Security-Policy is the defence there: `default-src 'none'`, Google's script only from accounts.google.com, connect-src only to the two API hosts.
- Google can read the clear columns and the metadata of every sheet and app data file; it cannot read the encrypted columns or the private key without the passkey or the phrase.
- The recovery phrase is 160 random bits; anyone who has it can open the key. Losing both the passkey and the phrase loses the key and every encrypted cell.
- v0.1.0 and v0.1.1 attested by cl-1.security.semgrep; v0.2.0 not yet. Not yet run against Google.
