// The site's configuration, injected (since v0.2). ./config.js holds the template's defaults; a site that uses this
// API calls configure({ ... }) once, before it uses anything, with only what differs (its origin, clientId, titles,
// productName, storePrefix ...). Every module reads getConfig() when it is called, never a value captured at import,
// so a site sets its own values without editing a version folder. No call: the defaults, as before.
//
//   import { configure } from './site-config.mjs';
//   configure({ origin: 'https://example.health.site', productName: 'Example check' });
//
// Each override is checked here, so a typo or a wrong type fails at once, with the key named, instead of later in a
// Google call or a broken link. An unknown key is refused too. The result is frozen. configure() may be called again
// (the tests do): each call starts again from the defaults, never from the last call.
import { config as defaults } from './config.js';

// https, a host name only: no slash, path or port (site-origin.mjs uses this check).
const ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
export function checkOrigin(origin) {
  if (typeof origin !== 'string' || !ORIGIN.test(origin)) throw new Error('config.origin must be https:// and a host name, with no slash, path or port');
  return origin;
}
const text = (max) => (v) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const bool = (v) => typeof v === 'boolean';
const rule = (v) => v === null || (v instanceof RegExp && !v.global && !v.sticky);
const CHECKS = {
  mode: [(v) => v === 'demo' || v === 'google', 'must be "demo" or "google"'],
  origin: [(v) => ORIGIN.test(v), 'must be https:// and a host name, with no slash, path or port'],
  clientId: [(v) => v === '' || (typeof v === 'string' && /^[0-9]{6,20}-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(v)), 'must be a Google OAuth web client ID (or empty)'],
  clientProject: [(v) => typeof v === 'string' && /^[0-9]{6,20}$/.test(v), 'must be a Google Cloud project number, as a string'],
  spreadsheetTitle: [text(100), 'must be a short line of text'],
  painTitle: [text(100), 'must be a short line of text'],
  productName: [text(60), 'must be a short line of text'],
  visitLabel: [text(120), 'must be a short line of text (at most 120 characters)'],
  storePrefix: [(v) => typeof v === 'string' && v.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && !/(?:^|-)(?:data|pains)$/.test(v),
    'must be lower case letters, digits and single hyphens, at most 40, not ending in data or pains'],
  responseLabel: [rule, 'must be null or a regular expression without the g or y flag'],
  labelRule: [rule, 'must be null or a regular expression without the g or y flag'],
  staySignedIn: [bool, 'must be true or false'],
  sharing: [bool, 'must be true or false'],
};
export const CONFIG_KEYS = Object.freeze(Object.keys(CHECKS));

const plain = (o) => o !== null && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype;

function build(overrides) {
  if (overrides === undefined) overrides = {};
  if (!plain(overrides)) throw new TypeError('configure() takes one plain object of overrides');
  const merged = { ...defaults, ...overrides };
  for (const [key, value] of Object.entries(merged)) {
    const check = CHECKS[key];
    if (!check) throw new TypeError(`configure(): unknown key "${key}" (known: ${CONFIG_KEYS.join(', ')})`);
    if (value !== undefined && !check[0](value)) throw new TypeError(`configure(): ${key} ${check[1]}`);
  }
  return Object.freeze(merged);
}

let current = build();

// Set the site's configuration: the defaults in ./config.js with these overrides. Throws (and keeps the last good
// configuration) on anything it cannot accept. Returns the frozen result.
export function configure(overrides) {
  current = build(overrides);
  return current;
}

// The configuration in force now (frozen). Read it at call time, not at import.
export function getConfig() {
  return current;
}
