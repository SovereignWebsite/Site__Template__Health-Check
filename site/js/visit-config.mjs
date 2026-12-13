import { config } from './config.js';
import { siteOrigin } from './site-origin.mjs';

export const liveOrigin = siteOrigin(config);
export const driveClientId = config.clientId;
