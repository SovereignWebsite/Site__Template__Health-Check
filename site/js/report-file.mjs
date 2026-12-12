// The only readable Drive copy is a separately reviewed test report.
// GoogleStore supplies its guarded, account-checked session to these operations.
const HOST = 'https://www.googleapis.com';
const FILES = HOST + '/drive/v3/files';
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(value);

export class DriveStoreError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'DriveStoreError';
    this.code = code;
    this.status = status;
  }
}
const fail = (code, message) => { throw new DriveStoreError(code, message); };
const invalidRecord = () => fail('invalid_record', 'The saved Health Check data is incomplete or has changed. Check Drive before trying again.');
const asJSON = async res => {
  if (!res.ok) throw new DriveStoreError('request', 'Google could not complete the request.', res.status);
  return res.json();
};

export async function shareSnapshot(session, { recipient, text }) {
  if (typeof recipient !== 'string' || recipient.length > 254 ||
      !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(recipient)) {
    fail('recipient', 'Enter one Google account email address.');
  }
  if (typeof text !== 'string' || text.length > 64000 || !/\b(synthetic|fictional)\b/i.test(text) ||
      /(?:[A-Z0-9]{4}[- ]){7}[A-Z0-9]{4}|[A-Z0-9]{32}/i.test(text)) {
    fail('preview', 'Review the fictional report. Do not include a recovery phrase.');
  }
  // A fresh readable text file in My Drive. Its content is the exact preview.
  // No spreadsheet ID, key material, recipient or additional answers are added.
  const boundary = 'hc-' + crypto.randomUUID();
  const metadata = { name: 'Synthetic Health Check ' + new Date().toISOString().slice(0, 10) + '.txt', mimeType: 'text/plain' };
  const body = [
    '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
    '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', '', text, '--' + boundary + '--', '',
  ].join('\r\n');
  const file = await asJSON(await session.fetch(HOST + '/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
  }));
  if (!validId(file.id) || !file.webViewLink?.startsWith('https://drive.google.com/file/d/' + file.id + '/')) invalidRecord();
  try {
    const grant = await asJSON(await session.fetch(FILES + '/' + file.id + '/permissions?sendNotificationEmail=false&fields=id,type,role', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: recipient }),
    }));
    if (!validId(grant.id) || grant.type !== 'user' || grant.role !== 'reader') invalidRecord();
    return { fileId: file.id, webViewLink: file.webViewLink, permissionId: grant.id };
  } catch (err) {
    const problem = new DriveStoreError('share_failed', 'The report exists but access is unconfirmed. Check its permissions in Drive before retrying.', err.status);
    problem.webViewLink = file.webViewLink;
    throw problem;
  }
}

export async function revokeShare(session, { fileId, permissionId }) {
  if (!validId(fileId) || !validId(permissionId)) fail('unknown_share', 'Manage earlier shares in Drive.');
  const res = await session.fetch(FILES + '/' + fileId + '/permissions/' + permissionId, { method: 'DELETE' });
  if (!res.ok) throw new DriveStoreError('revoke_failed', 'Could not confirm removal. Check the report in Drive.', res.status);
}
