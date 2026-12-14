// The visit's Google errors, in their own module so a site without sharing need not load report-file.mjs.
export class DriveStoreError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'DriveStoreError';
    this.code = code;
    this.status = status;
  }
}
