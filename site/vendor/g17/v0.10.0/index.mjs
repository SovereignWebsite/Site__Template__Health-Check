// index.mjs: the Google no-backend PoC library (sign-in, user key store in app data, Sheets as database).
export const VERSION = 'v0.10.0';
export { GoogleApiError } from './errors.mjs';
export { createSession, loadGis, GIS_URL, SCOPES, SIGN_IN_SCOPES, TOKEN_HOSTS, USERINFO_URL } from './token.mjs';
export { newUserKey, openUserKey, columnKey, encryptCell, decryptCell, isEncryptedCell, generateRecoveryPhrase, PBKDF2_ITERATIONS, PBKDF2_MIN, PBKDF2_MAX } from './keystore.mjs';
export { createAppData, KEY_FILE } from './appdata.mjs';
export { createSheets } from './sheets.mjs';
export { createGmail, messageText, GMAIL_SCOPES, GMAIL_HOSTS } from './gmail.mjs';
export { createIdentity, GOOGLE_CERTS_URL, ID_ISSUERS } from './identity.mjs';
