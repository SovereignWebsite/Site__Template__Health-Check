// Site configuration. No secrets belong here: an OAuth client id is public by design, but this template has none.
// mode "demo": everything runs in this page's memory, with no Google calls.
// mode "google": needs the site's own OAuth client id (from the owner's Google Cloud project) in clientId.
export const config = Object.freeze({
  mode: 'demo',
  clientId: '',
  spreadsheetTitle: 'Health check responses',
});
