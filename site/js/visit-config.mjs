import { getConfig, siteOrigin } from './api.mjs';

// Read once, when the page code loads: after api.mjs, where a site calls configure().
const config = getConfig();

export const liveOrigin = siteOrigin(config);
export const driveClientId = config.clientId;

// config.sharing false: no report sharing on this site (no Sharing tab, no share buttons, no doctor link).
export const shareOn = config.sharing !== false;

// Google mode on a live site with people's own data (Dinis, 13 Dec 2026 ~18:46Z, cl-1.health.conductor's decisions.md
// 3dc1c55): config.visitLabel names each saved check (kept short and free of health content: the label column is clear
// text in the sheet), and config.labelRule null lifts the synthetic-only rule on save, with config.responseLabel null
// on read. The template keeps both defaults; the rehearsal always saves "Synthetic test visit".
export const SYNTHETIC_LABEL = 'Synthetic test visit';
// A blank, missing or over-long label (over 120 characters, the save check's limit) falls back to the synthetic one.
export const pickVisitLabel = v => typeof v === 'string' && v.trim() && v.length <= 120 ? v : SYNTHETIC_LABEL;
export const visitLabel = pickVisitLabel(config.visitLabel);
export const liveStoreOptions = config.labelRule === undefined ? {} : { labelRule: config.labelRule };
// realData: the site takes people's own data (config.labelRule null), so it does not ask for fictional answers.
export const realData = config.labelRule === null;
