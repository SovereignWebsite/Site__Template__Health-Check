// The one place this site's page code reaches the API (docs/api-guide.md). Every page module imports from here,
// never from ../api/ itself, so a site that copies the pages changes only this file: replace '../api/latest/' with an
// exact version such as '../api/v0/v0.2/' (or another site's https://.../api/v0/v0.2/) on every line below.
//
// A site's own configuration goes here too, once, before any page code runs: this module's body runs after the API's
// modules and before every page module that imports it. The template uses the defaults (../api/latest/config.js),
// so it calls nothing. A site that reuses the pages adds, for example:
//   configure({ origin: 'https://example.health.site', productName: 'Example check', storePrefix: 'example' }, { lock: true });
// (site-config.mjs lists every key and refuses a bad value or an unknown key).
// This site's own settings live in ./site-settings.mjs (the template's: agent access). They fill in only the keys
// no earlier configure() call set (configuredKeys(), v0.6): a site that configured itself first keeps its own values,
// even unlocked (review HC70-1); and if that site locked its configuration, they are not applied at all, so nothing
// throws (review HC69-2).
import * as siteConfig from '../api/latest/site-config.mjs';
import { siteSettings } from './site-settings.mjs';

// Add settings to a site-config module's configuration in force, for the keys it was not explicitly given. Returns
// the keys it added (none when locked). The tests run it against their own instance of site-config.mjs.
export function addSiteSettings(settings, cfg = siteConfig) {
  if (cfg.configLocked()) return [];
  const given = cfg.configuredKeys();
  const added = Object.keys(settings).filter((k) => !given.includes(k));
  if (!added.length) return [];
  const now = cfg.getConfig();
  cfg.configure({ ...Object.fromEntries(given.map((k) => [k, now[k]])), ...Object.fromEntries(added.map((k) => [k, settings[k]])) });
  return added;
}
addSiteSettings(siteSettings);
export * from '../api/latest/site-config.mjs';
export * from '../api/latest/site-origin.mjs';
export * from '../api/latest/body-score.mjs';
export * from '../api/latest/crypto.mjs';
export * from '../api/latest/device.mjs';
export * from '../api/latest/device-key.mjs';
export * from '../api/latest/doctor-link.mjs';
export * from '../api/latest/drive-error.mjs';
export * from '../api/latest/entry-log.mjs';
export * from '../api/latest/gis.mjs';
export * from '../api/latest/import-csv.mjs';
export * from '../api/latest/measures.mjs';
export * from '../api/latest/person-keys.mjs';
export * from '../api/latest/question-overrides.mjs';
export * from '../api/latest/questionnaire.mjs';
export * from '../api/latest/rehearsal.mjs';
export * from '../api/latest/results.mjs';
export * from '../api/latest/resume-within.mjs';
export * from '../api/latest/sheet-format.mjs';
export * from '../api/latest/synthetic.mjs';
export * from '../api/latest/verify-release.mjs';

// The API's data files, as URLs (the build versions them like the modules).
export const QUESTIONS_URL = new URL('../api/latest/data/questions.json', import.meta.url).href;
export const BODY_MAP_URL = new URL('../api/latest/data/body-map.json', import.meta.url).href;
export const MEASURES_URL = new URL('../api/latest/data/measures.json', import.meta.url).href;

// The Google tier: store.mjs, drive-store.mjs and the G17 library they import. Loaded on demand, never by a static
// import here: the visit checks G17's manifest and every file's hash (verifyRelease) before anything imports G17,
// and the many pages that use only the light modules above (the meter on every article) never fetch it. The build
// (tools/stamp-assets.mjs) preloads each one, without running it, on the pages whose code imports its loader.
export const loadStore = () => import(/* preload if imported */ '../api/latest/store.mjs');
export const loadDriveStore = () => import(/* preload if imported */ '../api/latest/drive-store.mjs');
export const loadG17 = () => import(/* preload if imported */ '../api/latest/g17/v0.11.0/index.mjs');

// Agent access (agent-grants.mjs and its QR encoder, qr.mjs): never imported statically, and never preloaded (no
// preload marker), so a page loads them only when it calls these: the visit does so only when config.agentAccess is
// true, or in the rehearsal's own in-memory flow. A site with agent access off never fetches either file.
export const loadAgentGrants = () => import('../api/latest/agent-grants.mjs');
export const loadQr = () => import('../api/latest/qr.mjs');
