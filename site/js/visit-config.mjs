import { config } from './config.js';
import { siteOrigin } from './site-origin.mjs';

export const liveOrigin = siteOrigin(config);
export const driveClientId = config.clientId;

// config.sharing false: no report sharing on this site (no Sharing tab, no share buttons, no doctor link).
export const shareOn = config.sharing !== false;
