// This site's own settings, applied by site/js/api.mjs on top of whatever is already configured (review HC69-2).
// The template's:
// - agentAccess: true. Agent access is live on this template's own site (Dinis Cruz, 14 Dec 2026: "yes agent access
//   should go live and we need to document it"). My data shows Give an agent access on the live visit; /agent-access/
//   explains it. The shared default (the API's config.js) stays false, so a site built from the template has it off
//   until it opts in here.
// - agentAccessDemo: true. The rehearsal and examples show the flow with a fictional agent, in memory only.
// A site built from the template replaces this file with its own settings (or an empty object); site/js/api.mjs stays
// the same.
export const siteSettings = Object.freeze({ agentAccess: true, agentAccessDemo: true });
