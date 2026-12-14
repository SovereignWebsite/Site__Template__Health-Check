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
  // Stay signed in (Dinis, 13 Dec 2026: sign in once; a refresh must not need a tap; 14 Dec 2026: "Keep it in local
  // storage, I think"). true: the Google visit keeps the sign-in in this browser's local storage, sealed with a key
  // made in this browser that never leaves it (G17 persist 'device', since v0.10.0), for at most the token's hour, even after
  // the browser is closed: anyone using the same browser profile in that hour is signed in. End session removes it.
  // false (or left out): the token stays in page memory only and every reload asks for a tap. The check page, the
  // rehearsal and the example never keep it. Say which in the site's privacy page.
  staySignedIn: true,
  // Agent access (v0.5; cl-1.health.conductor, 14 Dec 2026): whether a person may give an AI agent the key to their data
  // (agent-grants.mjs). false (the default): the drive store refuses to grant or revoke (code 'agent_access_off'),
  // grants() reads and writes nothing, the grants file is never made, and the pages never load agent-grants.mjs or
  // qr.mjs. Handing the data key to an AI provider waits for the owner's decision after a security review. The
  // rehearsal turns it on for itself, in memory only, with a fictional agent.
  agentAccess: false,
  // The rehearsal and examples follow agentAccess unless agentAccessDemo is true (a fictional agent, in memory only).
  // Default false, so a site that pins this version without naming the key shows no demo (review HC69-1); the
  // template's own site turns it on in its page glue (site/js/api.mjs).
  agentAccessDemo: false,
});
