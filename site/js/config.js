// Site configuration. No secrets belong here: an OAuth client ID is public by design (it names the app to Google and
// grants nothing by itself). This one is the site's own Web client in the sovereign-web-platform Google Cloud project,
// for the origin https://health-check.template.sovereignweb.site; Google's consent screen shows "Sovereign Web Platform".
// mode "demo" (the default): everything runs in this page's memory, with no Google calls.
// mode "google": the person's own Google account (a spreadsheet in their Drive, their wrapped key in the hidden app
// data folder). The check page starts in demo mode and lets the person choose Google mode.
export const config = Object.freeze({
  mode: 'demo',
  clientId: '374618197906-2s8j54sf9ggcdmodhl1mdlvk0o3a6b8r.apps.googleusercontent.com',
  spreadsheetTitle: 'Health check responses',
});
