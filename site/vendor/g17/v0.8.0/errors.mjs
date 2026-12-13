// errors.mjs: one error type for the library. status is the HTTP status, or 0 for a local refusal.
// reason (v0.8.0, AD8-1), on sign-in errors only: a fixed word a page can branch on instead of matching message text:
//   'popup_blocked' (the browser did not open Google's window: Safari outside a tap), 'popup_closed' (the person closed
//   it), 'gis_missing' (Google Identity Services not loaded), 'cancelled' (access_denied), 'unknown' (any other GIS error).
export class GoogleApiError extends Error {
  constructor(status, message, detail, reason) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
    if (detail !== undefined) this.detail = detail;
    if (reason !== undefined) this.reason = reason;
  }
}

/** Throw a GoogleApiError for a non-2xx response, keeping Google's message. */
export async function check(res, what) {
  if (res.ok) return res;
  let detail;
  try { detail = await res.json(); } catch { detail = undefined; }
  const msg = detail?.error?.message || res.statusText || 'request failed';
  throw new GoogleApiError(res.status, `${what}: ${msg}`, detail);
}
