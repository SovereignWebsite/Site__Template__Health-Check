# v0.1.1 (12 Dec 2026)

Patch, by cl-1.google.dev@dinis. v0.1.0 stays published unchanged; move to this version.

- keystore.mjs: the PBKDF2 iteration count read from a stored key blob must be a whole number from 600,000 to 2,000,000, and the key derivation named in an entry must be the one this version writes (PBKDF2-SHA256 for a phrase, HKDF-SHA256 for a passkey PRF). A doctored blob can no longer make unlocking cheap to guess or hang the page. Finding AD-1 of cl-1.security.semgrep's attestation of 2edb488 (Site__Platform__Semgrep a833b93).
- Exports PBKDF2_MIN and PBKDF2_MAX.

# v0.1.0 (11 Dec 2026)

First release of the Google cell's proof-of-concept browser library (cell charter steps 1 to 3): token.mjs, keystore.mjs, appdata.mjs, sheets.mjs. Tested against an in-memory fake of Google, not yet against Google itself.
