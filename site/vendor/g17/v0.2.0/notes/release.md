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
