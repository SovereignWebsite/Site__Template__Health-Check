// This site's own settings, applied by site/js/api.mjs on top of whatever is already configured (review HC69-2).
// The template's: show the agent access demo in the rehearsal and examples (a fictional agent, in memory only; agent
// access itself stays off on the live visit). A site built from the template replaces this file with its own settings
// (or an empty object); site/js/api.mjs stays the same.
export const siteSettings = Object.freeze({ agentAccessDemo: true });
