// The site's origin from its config (config.origin), checked once: https, a host name only, with no slash, path or
// port. A trailing slash would otherwise switch Google mode off silently and give "//doctor/" links (review N2).
export function siteOrigin(config) {
  const origin = config?.origin;
  if (typeof origin !== 'string' || !/^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(origin)) {
    throw new Error('config.origin must be https:// and a host name, with no slash, path or port');
  }
  return origin;
}
