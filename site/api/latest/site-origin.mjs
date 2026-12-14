// The site's origin from its config (config.origin), checked once: https, a host name only, with no slash, path or
// port. A trailing slash would otherwise switch Google mode off silently and give "//doctor/" links (review N2).
// With no argument, the configuration in force now (site-config.mjs getConfig(), so configure() reaches it).
import { getConfig, checkOrigin } from './site-config.mjs';
export function siteOrigin(config = getConfig()) {
  return checkOrigin(config?.origin);
}
