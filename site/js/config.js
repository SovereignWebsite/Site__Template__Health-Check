// Site configuration. No secrets belong here: an OAuth client ID is public by design (it names the app to Google and
// grants nothing by itself). This one is the site's own Web client in the sovereign-web-platform Google Cloud project,
// for the origin https://health-check.template.sovereignweb.site; Google's consent screen shows "Sovereign Web Platform".
// mode "demo" (the default): everything runs in this page's memory, with no Google calls.
// mode "google": the person's own Google account (a spreadsheet in their Drive, their key in the hidden app
// data folder). The check page starts in demo mode and lets the person choose Google mode.
// origin: where the site is served; Google mode runs only there, and the doctor link points at its /doctor/.
// A site that reuses this code (cl-1.health.conductor's sites) sets its own origin, clientId, titles and storePrefix
// (store.mjs: its app data file names; default health-check).
export const config = Object.freeze({
  mode: 'demo',
  origin: 'https://health-check.template.sovereignweb.site',
  clientId: '374618197906-2s8j54sf9ggcdmodhl1mdlvk0o3a6b8r.apps.googleusercontent.com',
  spreadsheetTitle: 'Health check responses',
  // The product's name in UI strings, sheet notes and the report heading (a site reusing this code sets its own).
  productName: 'Health check',
});
