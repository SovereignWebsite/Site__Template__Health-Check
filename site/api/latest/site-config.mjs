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
  origin: [(v) => typeof v === 'string' && ORIGIN.test(v), 'must be https:// and a host name, with no slash, path or port'],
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
  // agentAccess (v0.5): giving an AI agent the data key (agent-grants.mjs, drive-store.mjs grantAgent). Off unless true:
  // the store refuses grantAgent and revokeGrant (code 'agent_access_off'), grants() reads nothing, no grants file is
  // made, and api.mjs never loads agent-grants.mjs or qr.mjs. Default false (./config.js).
  agentAccess: [bool, 'must be true or false'],
  // agentAccessDemo (v0.6): show the agent access flow in the rehearsal and examples, with a fictional agent and in this
  // tab's memory only (cl-1.health.conductor, 14 Dec: a demo should not show a feature the live site does not offer, so
  // the rehearsal follows agentAccess unless a site turns this on). It never turns agent access on for Drive.
  agentAccessDemo: [bool, 'must be true or false'],
};
export const CONFIG_KEYS = Object.freeze(Object.keys(CHECKS));

const plain = (o) => o !== null && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype;

// A RegExp is an object a caller could change after the freeze: keep a copy instead (review HC51-4).
const copy = (v) => (v instanceof RegExp ? new RegExp(v.source, v.flags) : v);

function build(overrides) {
  if (overrides === undefined) overrides = {};
  if (!plain(overrides)) throw new TypeError('configure() takes one plain object of overrides');
  for (const [key, value] of Object.entries(overrides)) {
    // Object.hasOwn: "constructor", "toString" or a JSON "__proto__" key is an unknown key, not a crash (HC51-3).
    if (!Object.hasOwn(CHECKS, key)) throw new TypeError(`configure(): unknown key "${key}" (known: ${CONFIG_KEYS.join(', ')})`);
    // An explicit undefined would replace the default and fail only later (HC51-1): leave the key out instead.
    if (value === undefined) throw new TypeError(`configure(): ${key} is undefined; leave it out to keep the default`);
  }
  const merged = { ...defaults, ...overrides };
  for (const [key, value] of Object.entries(merged)) {
    const check = CHECKS[key];
    if (!check) throw new TypeError(`configure(): unknown key "${key}" in the defaults`);
    if (!check[0](value)) throw new TypeError(`configure(): ${key} ${check[1]}`);
    merged[key] = copy(value);
  }
  return Object.freeze(merged);
}

let current = build();
let locked = false;
// The keys the last successful configure() call was given explicitly (v0.6, review HC70-1). Starts empty: no call.
let given = Object.freeze([]);

// Set the site's configuration: the defaults in ./config.js with these overrides. Throws (and keeps the last good
// configuration) on anything it cannot accept. Returns the frozen result. { lock: true } refuses any later call, so
// no other script on the page can change it afterwards (review HC51-4); the template's tests call it unlocked.
export function configure(overrides, { lock = false } = {}) {
  if (locked) throw new Error('configure(): the configuration is locked for this page');
  current = build(overrides);
  given = Object.freeze(Object.keys(overrides ?? {}));
  if (lock) locked = true;
  return current;
}

// The keys the configuration in force was explicitly given by the last successful configure() call, as a frozen array
// (v0.6, review HC70-1); empty before any call, or after configure() with no overrides. Page glue that adds its own
// settings uses it to leave alone every key the site has already set, locked or not.
export const configuredKeys = () => given;

// Whether configure(..., { lock: true }) has been called on this page (v0.6). Page glue that adds its own settings
// checks this first, so it never throws on a page another script has already locked (review HC69-2).
export const configLocked = () => locked;

// The configuration in force now (frozen). Read it at call time, not at import. The label rules come as fresh
// copies, so a caller changing the RegExp it was given (compile()) changes nothing here (review residual on HC51-4).
export function getConfig() {
  if (!(current.labelRule instanceof RegExp) && !(current.responseLabel instanceof RegExp)) return current;
  return Object.freeze({ ...current, labelRule: copy(current.labelRule), responseLabel: copy(current.responseLabel) });
}
