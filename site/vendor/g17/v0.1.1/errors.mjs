// errors.mjs: one error type for the library. status is the HTTP status, or 0 for a local refusal.
export class GoogleApiError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
    if (detail !== undefined) this.detail = detail;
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
