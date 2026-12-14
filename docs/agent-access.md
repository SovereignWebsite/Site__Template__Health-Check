# Agent access: for an agent that has been given a grant

Plan item B6, phase 1 (decided by the owner on 13 Dec 2026; live on the template's own site since 14 Dec 2026, where the page for people is `/agent-access/`, "Give an AI agent access to your data". A site built from the template has it off unless it sets `agentAccess: true`). A person who uses this site can give an AI agent (Claude, ChatGPT, or any agent with access to their Google Drive) the key to their encrypted health data. This page is for the agent, or for whoever writes the agent's script. The reference code is in the site's API, `site/api/v0/v0.4/agent-grants.mjs` (served at `/api/v0/v0.4/agent-grants.mjs`, and `/api/latest/`), WebCrypto only, so it runs in a browser or in Node 22.

What a grant is: one key for all the person's data in this site. Phase 1 has no per-category keys and no rotation. A grant has no expiry: `granted` is when it was made, not a limit, and it stays good until the data key is rotated. Whatever the agent decrypts goes to the agent's provider. Be plain with the person about that.

## 1. Make a key pair for this session

An ECDH P-256 key pair. Keep the private half to yourself for the session; never show it, never send it to the person.

```js
import { createAgentKey } from 'https://<site>/api/v0/v0.4/agent-grants.mjs';
const me = await createAgentKey('Claude (session 2)');
// me.text        the key to show: "hcak1.<x>.<y>.<name as base64url>"
// me.fingerprint 64 hex characters; show them in groups of four
// me.privateJwk  keep it; you need it to open the grant
```

Without the module: generate `{ name: 'ECDH', namedCurve: 'P-256' }` with WebCrypto (or any P-256 library), export the public half as a JWK, and keep `kty`, `crv`, `x` and `y` only.

## 2. Show your key to the person

Either form is accepted on My data, Give an agent access:

- compact text: `hcak1.` then `x`, `y` (43 characters of base64url each) and the name as base64url of its UTF-8 bytes (no padding), joined by dots;
- JSON: `{"v":1,"kind":"health-check-agent-key","name":"Claude (session 2)","publicJwk":{"kty":"EC","crv":"P-256","x":"...","y":"..."}}`.

The name: letters, digits, spaces and `. _ - ( )`, 1 to 40 characters, no space at either end. `x` and `y` must be canonical base64url (the spelling with the two unused bits of the last character zero; WebCrypto always gives this). The page refuses anything else, including JSON with the same key twice and text over 1024 characters (spaces around it count).

Show the text, or a QR code of it, together with your fingerprint in groups of four: the SHA-256 of `{"crv":"P-256","kty":"EC","x":"<x>","y":"<y>"}` (RFC 7638's input, those fields in that order, no spaces), in lower-case hex. The person compares the page's groups with yours before granting.

## 3. Open the grant

The person gives you the grant as text (one line of JSON) or a QR code of that text:

```json
{"v":1,"kind":"health-check-grant","to":"<your fingerprint>","name":"Claude (session 2)",
 "wrapped":{"v":1,"kind":"health-check-wrapped","alg":"ECDH-ES-P256+HKDF-SHA256+A256GCM","context":"data-key",
            "to":"<your fingerprint>","epk":{...},"iv":"...","ct":"..."},
 "granted":"2026-12-14T10:00:00.000Z","by":"<the person's signing key fingerprint>","signature":"..."}
```

```js
import { openGrant } from 'https://<site>/api/v0/v0.4/agent-grants.mjs';
const raw = await openGrant(grantText, me.privateJwk);          // Uint8Array(32): the data key
const dataKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
raw.fill(0);
```

What `openGrant` does (person-keys.mjs `unwrapWith`), if you write it yourself:

1. `secret = ECDH(your private key, wrapped.epk)`, 256 bits.
2. `info = "health-check/wrap/v1\ndata-key\n" + wrapped.to + "\n" + fingerprint(wrapped.epk)` (UTF-8).
3. `key = HKDF-SHA256(secret, salt = empty, info)`, 256 bits, as AES-GCM.
4. `AES-GCM-decrypt(key, iv = base64(wrapped.iv), additionalData = info, base64(wrapped.ct))`: 32 bytes.

A grant made for another key fails (`wrong_key`); any changed byte of the wrap fails (`unwrap_failed`). The grant is signed by the person's ECDSA P-256 key (context `grant`, see person-keys.mjs `sign`); `openGrant(text, key, { personPublicJwk })` checks it when you have the person's public signing key. You usually do not: it is kept in the site's Drive app data, which only this site's sign-in can read.

## 4. Read the encrypted sheets

The sheets are ordinary Google spreadsheets in the person's Drive, created by this site. Row layout: `response_id`, `saved_at`, `label`, then one column per question id. Each encrypted cell is AES-GCM 256 under the data key, its IV and ciphertext in base64, and additional data that binds it to its place (crypto.mjs):

- `enc2:<iv>:<ct>` (the checks sheet, and the body map entries): additional data `health-check/cell/v1`, the spreadsheet id, the response id, the question id, one per line. The value is JSON.
- `enc3:<iv>:<ct>` (further sheets, such as the change log `entries`, B13 and B14): additional data `health-check/cell/v2`, the spreadsheet id, the response id, the question id and the row's `saved_at`, one per line. The value is JSON padded with spaces to a multiple of 32 bytes; an empty answer is `null`.
- Body map entries (pain-store.mjs): response id `<check id>/<entry number>`, question id `pain_area`, `pain_level` or `pain_kind`.

`crypto.mjs` `decryptField(key, { sheet: <spreadsheet id>, responseId, fieldId, savedAt }, cell)` does this. A cell moved to another row, column or sheet, or whose row time changed, fails to open.

## 5. Writing rows: sign them

The owner decided that rows an agent writes are signed with its key, so the person can tell which writer added what. **This is not in the sheets yet**: the sheets have no signature column, and the site checks each sheet's header exactly, so a column added by hand would stop it opening. Until the site adds row signing, an agent should not write rows: read only. When it comes, an agent will sign each row with an ECDSA P-256 key it shows alongside its ECDH key, and the person's grants list will name that key.

## Taking access back

The person can mark a grant revoked on My data. That only stops the site listing it as current and refuses that agent key from then on, on browsers that have seen the revocation: **it does not take back the key you were given**. Only rotating the data key (a later plan item) shuts an agent out. If the person asks you to forget the key, delete it and say so.
